// Listado y edicion de expedientes: prueba juntos la ruta y el controller, con pedidos
// HTTP reales. La autenticacion y el servicio se mockean

let mockRol;

jest.mock("../../src/middlewares/auth.middleware", () => ({
  authenticate: (req, _res, next) => {
    req.user = { id_usuario: 3, rol: { nombre: mockRol } };
    next();
  },
}));
jest.mock("../../src/services/expediente.service");

const express = require("express");
const expedienteService = require("../../src/services/expediente.service");
const {
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
  ExpedienteInvalidoError,
  ExpedienteAccessDeniedError,
} = require("../../src/errors/expediente.errors");
const { ROLES } = require("../../src/utils/constants");

describe("GET /expedientes", () => {
  let server;

  const listar = (query = "") =>
    fetch(`http://127.0.0.1:${server.address().port}/expedientes${query}`);

  beforeAll((done) => {
    const app = express();
    app.use("/expedientes", require("../../src/routes/expediente.routes"));
    server = app.listen(0, "127.0.0.1", done);
  });

  afterAll((done) => {
    server.close(done);
  });

  test.each([ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO])("lo puede usar el %s", async (rol) => {
    mockRol = rol;
    expedienteService.listExpedientes.mockResolvedValue({ total: 0, expedientes: [] });

    const res = await listar("?iue=2-12%2F2024&id_juzgado=3");

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    await expect(res.json()).resolves.toEqual({ status: "success", total: 0, expedientes: [] });
    expect(expedienteService.listExpedientes).toHaveBeenCalledWith({
      page: 1,
      limit: 10,
      filtros: { iue: "2-12/2024", nro_archivo: null, ficha: null, id_juzgado: 3 },
    });
  });

  test("otro rol recibe 403", async () => {
    mockRol = "Otro";

    expect((await listar()).status).toBe(403);
    expect(expedienteService.listExpedientes).not.toHaveBeenCalled();
  });

  test("un parametro invalido devuelve 400 sin consultar", async () => {
    mockRol = ROLES.ADMINISTRADOR;

    const res = await listar("?id_juzgado=abc");

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      status: "error",
      errors: ["id_juzgado debe ser un entero positivo"],
    });
    expect(expedienteService.listExpedientes).not.toHaveBeenCalled();
  });

  test("si falla la consulta devuelve 500 sin detalles", async () => {
    mockRol = ROLES.ADMINISTRADOR;
    jest.spyOn(console, "error").mockImplementation(() => {});
    expedienteService.listExpedientes.mockRejectedValue(new Error("db"));

    const res = await listar();

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({
      status: "error",
      message: "No se pudieron obtener los expedientes",
    });
  });
});

describe("PATCH /expedientes/:id", () => {
  let server;

  beforeAll((done) => {
    const app = express();
    app.use(express.json());
    app.use("/expedientes", require("../../src/routes/expediente.routes"));
    server = app.listen(0, done);
  });

  beforeEach(() => {
    mockRol = "Funcionario";
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterAll((done) => {
    server.close(done);
    server.closeAllConnections();
  });

  const editar = async (body, id = 5) => {
    const res = await fetch(`http://localhost:${server.address().port}/expedientes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  test("devuelve el expediente actualizado, sin campos internos", async () => {
    const respuesta = {
      id_expediente: 5,
      iue: null,
      ficha: "F-1",
      nro_archivo: null,
      juzgado: { id_juzgado: 1, numero: "1", nombre: "Civil" },
      ubicacion: {
        id_ubicacion: 9,
        localizacion: "SS.7.83",
        anio: 2020,
        materia: null,
        observaciones: null,
      },
    };
    expedienteService.updateExpediente.mockResolvedValue({
      ...respuesta,
      id_juzgado: 1,
      id_ubicacion: 9,
      ubicacion: { ...respuesta.ubicacion, id_juzgado: 1 },
    });

    await expect(editar({ ficha: "F-1" })).resolves.toEqual({ status: 200, body: respuesta });
    expect(expedienteService.updateExpediente).toHaveBeenCalledWith({
      id_expediente: 5,
      cambios: { ficha: "F-1" },
      user: { id_usuario: 3, rol: { nombre: "Funcionario" } },
    });
  });

  test("datos invalidos: 400 sin llamar al servicio", async () => {
    expect((await editar({})).status).toBe(400);
    expect((await editar({ ficha: "F-1" }, "abc")).status).toBe(400);
    expect(expedienteService.updateExpediente).not.toHaveBeenCalled();
  });

  test("otro rol: 403 sin llamar al servicio", async () => {
    mockRol = "Otro";

    expect((await editar({ ficha: "F-1" })).status).toBe(403);
    expect(expedienteService.updateExpediente).not.toHaveBeenCalled();
  });

  test.each([
    [400, new JuzgadoNotFoundError([8]), "No existen los juzgados indicados: 8"],
    [400, new ExpedienteInvalidoError("invalido"), "invalido"],
    [403, new ExpedienteAccessDeniedError(), "No tenés permisos para modificar este expediente"],
    [404, new ExpedienteNotFoundError([5]), "El expediente indicado no existe"],
    [409, new ExpedienteInconsistenteError("inconsistente"), "inconsistente"],
    [
      500,
      new Error("detalle interno"),
      "No se pudieron guardar los cambios. Por favor, intente nuevamente",
    ],
  ])("responde %p ante %p", async (status, error, message) => {
    expedienteService.updateExpediente.mockRejectedValue(error);

    await expect(editar({ ficha: "F-1" })).resolves.toEqual({
      status,
      body: { status: "error", message },
    });
  });
});
