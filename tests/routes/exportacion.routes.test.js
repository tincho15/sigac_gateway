// Descarga del CSV de una transferencia: prueba juntos la ruta, los permisos y el
// controller con pedidos HTTP reales. La autenticacion y el servicio se mockean

let mockRol;

jest.mock("../../src/middlewares/auth.middleware", () => ({
  authenticate: (req, _res, next) => {
    req.user = { id_usuario: 3, rol: { nombre: mockRol } };
    next();
  },
}));
jest.mock("../../src/services/transferencia.service");

const express = require("express");
const transferenciaService = require("../../src/services/transferencia.service");
const { TransferenciaNotFoundError } = require("../../src/errors/transferencia.errors");
const { ROLES } = require("../../src/utils/constants");

describe("GET /transferencias/:id/exportacion", () => {
  let server;

  beforeAll((done) => {
    const app = express();
    app.use("/transferencias", require("../../src/routes/transferencia.routes"));
    server = app.listen(0, done);
  });

  beforeEach(() => {
    mockRol = ROLES.FUNCIONARIO;
  });

  afterAll((done) => {
    server.close(done);
    server.closeAllConnections();
  });

  const exportar = (id) =>
    fetch(`http://127.0.0.1:${server.address().port}/transferencias/${id}/exportacion`);

  test("descarga el CSV", async () => {
    transferenciaService.exportarTransferencia.mockResolvedValue({
      nombre: "transferencia-4.csv",
      contenido: "\uFEFFIUE\r\n2-1/2020\r\n",
    });

    const response = await exportar(4);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="transferencia-4.csv"'
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    // Se comparan los bytes: response.text() descarta el BOM al decodificar
    expect(Buffer.from(await response.arrayBuffer())).toEqual(
      Buffer.from("\uFEFFIUE\r\n2-1/2020\r\n", "utf8")
    );
    expect(transferenciaService.exportarTransferencia).toHaveBeenCalledWith(4);
  });

  test("responde 400 si el id no es valido", async () => {
    const response = await exportar("abc");

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      status: "error",
      errors: ["id debe ser un entero positivo"],
    });
    expect(transferenciaService.exportarTransferencia).not.toHaveBeenCalled();
  });

  test("responde 404 si la transferencia no existe", async () => {
    transferenciaService.exportarTransferencia.mockRejectedValue(new TransferenciaNotFoundError());

    const response = await exportar(9);

    expect(response.status).toBe(404);
    expect((await response.json()).message).toBe("La transferencia indicada no existe");
  });

  test("responde 500 con el mensaje del CU-16 si falla", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    transferenciaService.exportarTransferencia.mockRejectedValue(new Error("db"));

    const response = await exportar(4);

    expect(response.status).toBe(500);
    expect((await response.json()).message).toBe("Error al exportar archivo, intente nuevamente");
    expect(consoleError).toHaveBeenCalledWith("Transferencia export failed:", "Error");
  });

  test("informa un error que no es Error sin mostrar su contenido", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    transferenciaService.exportarTransferencia.mockRejectedValue("x");

    const response = await exportar(4);

    expect(response.status).toBe(500);
    expect(consoleError).toHaveBeenCalledWith("Transferencia export failed:", "Unknown error");
  });

  test("solo la pueden exportar el administrador y el funcionario", async () => {
    mockRol = "Otro";

    const response = await exportar(4);

    expect(response.status).toBe(403);
    expect(transferenciaService.exportarTransferencia).not.toHaveBeenCalled();
  });
});
