// Listado de expedientes: prueba juntos la ruta y el controller, con pedidos HTTP
// reales. La autenticacion y el servicio se mockean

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
