// Subida de archivos para leer sus datos: prueba juntos la ruta, el middleware de subida
// y el controller, con pedidos HTTP reales. La autenticacion y los servicios se mockean

let mockRol;

jest.mock("../../src/middlewares/auth.middleware", () => ({
  authenticate: (req, _res, next) => {
    req.user = { id_usuario: 3, rol: { nombre: mockRol } };
    next();
  },
}));
jest.mock("../../src/services/solicitud.service");
jest.mock("../../src/services/solicitud-extraccion.service");
jest.mock("../../src/services/transferencia.service");

const express = require("express");
const solicitudExtraccionService = require("../../src/services/solicitud-extraccion.service");
const transferenciaService = require("../../src/services/transferencia.service");
const { JuzgadoNotFoundError } = require("../../src/errors/expediente.errors");
const {
  ExtractorNoDisponibleError,
  ExtractorTimeoutError,
  ExtractorRespuestaInvalidaError,
  ArchivoNoProcesableError,
} = require("../../src/errors/transferencia.errors");
const { ROLES } = require("../../src/utils/constants");

const odf = (tipo) =>
  Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.alloc(26),
    Buffer.from(`mimetypeapplication/vnd.oasis.opendocument.${tipo}`),
  ]);
const PDF = Buffer.from("%PDF-1.7");
const ODT = odf("text");
const ODS = odf("spreadsheet");
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]);
const MAS_DE_10_MB = Buffer.alloc(10 * 1024 * 1024 + 1);

describe("extraccion de datos de archivos", () => {
  let server;

  beforeAll((done) => {
    const app = express();
    app.use("/solicitudes", require("../../src/routes/solicitud.routes"));
    app.use("/transferencias", require("../../src/routes/transferencia.routes"));
    server = app.listen(0, done);
  });

  beforeEach(() => {
    mockRol = ROLES.ADMINISTRADOR;
  });

  afterAll((done) => {
    server.close(done);
    server.closeAllConnections();
  });

  async function subir(recurso, campo, archivos, campos = {}) {
    const form = new FormData();
    for (const [nombre, valor] of Object.entries(campos)) {
      form.append(nombre, valor);
    }
    archivos.forEach((contenido, i) => form.append(campo, new Blob([contenido]), `archivo${i}`));
    const url = `http://127.0.0.1:${server.address().port}/${recurso}/extraccion`;
    const response = await fetch(url, { method: "POST", body: form });
    return { status: response.status, body: await response.json() };
  }

  describe("POST /solicitudes/extraccion", () => {
    const extraer = solicitudExtraccionService.extraerSolicitud;
    const subirSolicitud = (archivos, campos) =>
      subir("solicitudes", "archivos", archivos, campos);

    test.each([
      ["un PDF", [PDF], ["application/pdf"]],
      ["un ODT", [ODT], ["application/vnd.oasis.opendocument.text"]],
      ["varias fotos", [JPG, PNG], ["image/jpeg", "image/png"]],
    ])("acepta %s y reconoce el tipo por su contenido", async (_caso, archivos, tipos) => {
      extraer.mockResolvedValue({ metodo: "x" });

      const { status, body } = await subirSolicitud(archivos, { id_juzgado: "5" });

      expect(status).toBe(200);
      expect(body).toEqual({ metodo: "x" });
      expect(extraer).toHaveBeenCalledWith({
        archivos: archivos.map((buffer, i) => ({
          buffer,
          nombre: `archivo${i}`,
          tipo: tipos[i],
        })),
        id_juzgado: 5,
      });
    });

    test.each([
      ["sin archivos", [], 400, /Debe enviarse un PDF, un ODT o las fotos/],
      ["mas de 10 fotos", Array(11).fill(JPG), 400, /hasta 10 archivos/],
      ["varios que no son todos fotos", [PDF, JPG], 400, /si todos son fotos/],
      ["un archivo de mas de 10 MB", [MAS_DE_10_MB], 413, /hasta 10 MB/],
      ["un ODS", [ODS], 415, /PDF, un ODT o fotos/],
      ["un ZIP cualquiera", [ZIP], 415, /PDF, un ODT o fotos/],
      ["texto", [Buffer.from("hola")], 415, /PDF, un ODT o fotos/],
    ])("rechaza %s", async (_caso, archivos, esperado, mensaje) => {
      const { status, body } = await subirSolicitud(archivos);

      expect(status).toBe(esperado);
      expect(body.message).toMatch(mensaje);
      expect(extraer).not.toHaveBeenCalled();
    });

    test("solo la puede usar un administrador", async () => {
      mockRol = ROLES.FUNCIONARIO;

      expect((await subirSolicitud([PDF])).status).toBe(403);
      expect(extraer).not.toHaveBeenCalled();
    });

    test("rechaza un id_juzgado invalido", async () => {
      const { status, body } = await subirSolicitud([PDF], { id_juzgado: "x" });

      expect(status).toBe(400);
      expect(body.errors).toHaveLength(1);
      expect(extraer).not.toHaveBeenCalled();
    });

    test.each([
      [400, new JuzgadoNotFoundError([9])],
      [422, new ArchivoNoProcesableError("ilegible")],
      [502, new ExtractorRespuestaInvalidaError()],
      [503, new ExtractorNoDisponibleError()],
      [504, new ExtractorTimeoutError()],
    ])("responde %i segun el error de extraccion", async (esperado, error) => {
      extraer.mockRejectedValue(error);

      const { status, body } = await subirSolicitud([PDF]);

      expect(status).toBe(esperado);
      expect(body).toEqual({ status: "error", message: error.message });
    });

    test("un error inesperado responde 500 sin mostrar ni registrar el detalle", async () => {
      const log = jest.spyOn(console, "error").mockImplementation(() => {});
      extraer.mockRejectedValue(new Error("dato privado"));

      const { status, body } = await subirSolicitud([PDF]);

      expect(status).toBe(500);
      expect(body.message).toBe("No se pudo procesar el archivo");
      expect(JSON.stringify(log.mock.calls)).not.toContain("dato privado");
    });
  });

  describe("POST /transferencias/extraccion", () => {
    const extraer = transferenciaService.extraerTransferencia;
    const subirRelacionado = (archivo) => subir("transferencias", "archivo", [archivo]);

    test.each([
      ["PDF", PDF, "application/pdf"],
      ["ODS", ODS, "application/vnd.oasis.opendocument.spreadsheet"],
    ])("acepta un %s", async (_caso, archivo, tipo) => {
      extraer.mockResolvedValue({ metodo: "x" });

      expect((await subirRelacionado(archivo)).status).toBe(200);
      expect(extraer.mock.calls[0][0]).toMatchObject({ tipo });
    });

    test.each([
      ["ODT", ODT],
      ["JPG", JPG],
    ])("sigue rechazando un %s", async (_caso, archivo) => {
      expect((await subirRelacionado(archivo)).status).toBe(415);
      expect(extraer).not.toHaveBeenCalled();
    });

    test("informa el error del extractor", async () => {
      extraer.mockRejectedValue(new ExtractorTimeoutError());

      expect((await subirRelacionado(PDF)).status).toBe(504);
    });
  });
});
