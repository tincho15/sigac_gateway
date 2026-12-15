const pdfExtractor = require("../../src/services/pdf-extractor.client");
const {
  ExtractorNoDisponibleError,
  ExtractorTimeoutError,
  ExtractorRespuestaInvalidaError,
  ArchivoNoProcesableError,
} = require("../../src/errors/transferencia.errors");

const campo = (valor, confianza = 0.9) => ({ valor, confianza });
const VACIO = { valor: null, confianza: null };

const respuestaValida = () => ({
  metodo: "texto",
  juzgado: campo(" Civil 1 T "),
  departamento: campo("MONTEVIDEO"),
  fecha: campo("2026-11-30"),
  usuario_receptor: campo(""),
  expedientes: [
    { iue: campo("2-1/2024"), ficha: null, nro_archivo: campo("1/2020", 0.5) },
  ],
});

const archivo = { buffer: Buffer.from("pdf"), nombre: "t.pdf", tipo: "application/pdf" };

describe("pdf-extractor.client", () => {
  describe("parseRespuesta", () => {
    test("normaliza los campos: recorta, vacios y ausentes quedan en null", () => {
      expect(pdfExtractor.parseRespuesta(respuestaValida())).toEqual({
        metodo: "texto",
        juzgado: campo("Civil 1 T"),
        departamento: campo("MONTEVIDEO"),
        fecha: campo("2026-11-30"),
        usuario_receptor: { valor: null, confianza: 0.9 },
        observaciones: VACIO,
        expedientes: [
          {
            iue: campo("2-1/2024"),
            ficha: VACIO,
            nro_archivo: campo("1/2020", 0.5),
            observaciones: VACIO,
          },
        ],
      });
    });

    test("sin metodo de texto queda en null", () => {
      expect(pdfExtractor.parseRespuesta({ metodo: 1, expedientes: [] }).metodo).toBeNull();
    });

    test("un campo sin confianza queda con confianza null", () => {
      const result = pdfExtractor.parseRespuesta({
        expedientes: [],
        fecha: { valor: "2026-01-01" },
      });
      expect(result.fecha).toEqual({ valor: "2026-01-01", confianza: null });
    });

    test.each([
      ["no es un objeto", null],
      ["no tiene lista de expedientes", { expedientes: "x" }],
      ["un expediente no es un objeto", { expedientes: ["x"] }],
      ["un campo no es un objeto", { expedientes: [], juzgado: "Civil" }],
      ["un valor no es texto", { expedientes: [], juzgado: { valor: 1, confianza: 1 } }],
      ["la confianza no es numero", { expedientes: [], juzgado: { valor: "x", confianza: "1" } }],
      ["la confianza es mayor a 1", { expedientes: [], juzgado: { valor: "x", confianza: 2 } }],
      ["la confianza es negativa", { expedientes: [], juzgado: { valor: "x", confianza: -1 } }],
    ])("rechaza la respuesta si %s", (_, body) => {
      expect(() => pdfExtractor.parseRespuesta(body)).toThrow(ExtractorRespuestaInvalidaError);
    });
  });

  describe("extraerTransferencia", () => {
    const env = process.env;

    beforeEach(() => {
      process.env = {
        ...env,
        PDF_EXTRACTOR_URL: "http://extractor:8000",
        EXTRACTOR_TOKEN: "secreto",
      };
      delete process.env.PDF_EXTRACTOR_MOCK;
      delete process.env.PDF_EXTRACTOR_TIMEOUT_MS;
      global.fetch = jest.fn();
      jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      process.env = env;
      delete global.fetch;
    });

    const responde = (status, body) =>
      global.fetch.mockResolvedValue({
        status,
        ok: status >= 200 && status < 300,
        json: body instanceof Error ? () => Promise.reject(body) : async () => body,
      });

    test("con PDF_EXTRACTOR_MOCK devuelve la respuesta fija sin llamar al extractor", async () => {
      process.env.PDF_EXTRACTOR_MOCK = "true";

      const result = await pdfExtractor.extraerTransferencia(archivo);

      expect(global.fetch).not.toHaveBeenCalled();
      expect(result.metodo).toBe("ocr");
      expect(result.expedientes).toHaveLength(3);
    });

    test("sin URL configurada el extractor no esta disponible", async () => {
      delete process.env.PDF_EXTRACTOR_URL;

      await expect(pdfExtractor.extraerTransferencia(archivo)).rejects.toThrow(
        ExtractorNoDisponibleError
      );
    });

    test("envia el archivo con el token y devuelve la respuesta validada", async () => {
      responde(200, respuestaValida());

      const result = await pdfExtractor.extraerTransferencia(archivo);

      const [url, opciones] = global.fetch.mock.calls[0];
      expect(String(url)).toBe("http://extractor:8000/extracciones/transferencia");
      expect(opciones.method).toBe("POST");
      expect(opciones.headers).toEqual({ "X-Internal-Token": "secreto" });
      expect(opciones.body.get("archivo").name).toBe("t.pdf");
      expect(result.juzgado).toEqual(campo("Civil 1 T"));
    });

    test("sin token ni nombre de archivo usa valores por defecto", async () => {
      delete process.env.EXTRACTOR_TOKEN;
      process.env.PDF_EXTRACTOR_TIMEOUT_MS = "1000";
      responde(200, { expedientes: [] });

      await pdfExtractor.extraerTransferencia({ ...archivo, nombre: "" });

      const [, opciones] = global.fetch.mock.calls[0];
      expect(opciones.headers).toEqual({ "X-Internal-Token": "" });
      expect(opciones.body.get("archivo").name).toBe("transferencia");
    });

    test("si tarda demasiado es un timeout", async () => {
      global.fetch.mockRejectedValue(Object.assign(new Error("t"), { name: "TimeoutError" }));

      await expect(pdfExtractor.extraerTransferencia(archivo)).rejects.toThrow(
        ExtractorTimeoutError
      );
    });

    test.each([new TypeError("fetch failed"), null])(
      "si no se puede conectar (%p) el extractor no esta disponible",
      async (error) => {
        global.fetch.mockRejectedValue(error);

        await expect(pdfExtractor.extraerTransferencia(archivo)).rejects.toThrow(
          ExtractorNoDisponibleError
        );
      }
    );

    describe("extraerSolicitud", () => {
      const foto = { buffer: Buffer.from("f"), nombre: "f.jpg", tipo: "image/jpeg" };
      const solicitud = {
        metodo: "ocr",
        documento: "reintegro",
        juzgado: campo("Civil 1 T"),
        expedientes: [{ iue: campo("2-1/2024"), juzgado: campo("Civil 2 T") }],
        advertencias: ["hoja 2: ilegible"],
      };

      test("envia todas las fotos y devuelve la respuesta validada", async () => {
        responde(200, solicitud);

        const result = await pdfExtractor.extraerSolicitud([foto, { ...foto, nombre: "" }]);

        const [url, opciones] = global.fetch.mock.calls[0];
        expect(String(url)).toBe("http://extractor:8000/extracciones/solicitud");
        expect(opciones.body.getAll("archivos").map((f) => f.name)).toEqual([
          "f.jpg",
          "solicitud",
        ]);
        expect(result).toEqual({
          metodo: "ocr",
          documento: "reintegro",
          juzgado: campo("Civil 1 T"),
          departamento: VACIO,
          fecha: VACIO,
          observaciones: VACIO,
          expedientes: [
            {
              iue: campo("2-1/2024"),
              ficha: VACIO,
              nro_archivo: VACIO,
              observaciones: VACIO,
              juzgado: campo("Civil 2 T"),
            },
          ],
          advertencias: ["hoja 2: ilegible"],
        });
      });

      test("el tiempo maximo crece con la cantidad de fotos", async () => {
        process.env.PDF_EXTRACTOR_TIMEOUT_MS = "1000";
        const timeout = jest.spyOn(AbortSignal, "timeout");
        responde(200, solicitud);

        await pdfExtractor.extraerSolicitud([foto]);
        await pdfExtractor.extraerSolicitud(Array(10).fill(foto));

        expect(timeout.mock.calls).toEqual([[1000], [4000]]);
      });

      test("sin documento ni advertencias usa null y una lista vacia", async () => {
        responde(200, { expedientes: [] });

        await expect(pdfExtractor.extraerSolicitud([foto])).resolves.toMatchObject({
          documento: null,
          advertencias: [],
        });
      });

      test.each([["x"], [[1]]])("rechaza advertencias invalidas: %p", async (advertencias) => {
        responde(200, { expedientes: [], advertencias });

        await expect(pdfExtractor.extraerSolicitud([foto])).rejects.toThrow(
          ExtractorRespuestaInvalidaError
        );
      });

      test("con PDF_EXTRACTOR_MOCK no llama al extractor", async () => {
        process.env.PDF_EXTRACTOR_MOCK = "true";

        const result = await pdfExtractor.extraerSolicitud([foto]);

        expect(global.fetch).not.toHaveBeenCalled();
        expect(result.documento).toBe("reintegro");
      });
    });

    test("un 422 informa el motivo del extractor", async () => {
      responde(422, { detail: "PDF protegido" });

      await expect(pdfExtractor.extraerTransferencia(archivo)).rejects.toThrow(
        new ArchivoNoProcesableError("No se pudieron extraer datos del archivo: PDF protegido")
      );
    });

    test("un 422 sin motivo usa el mensaje generico", async () => {
      responde(422, new Error("no es JSON"));

      await expect(pdfExtractor.extraerTransferencia(archivo)).rejects.toThrow(
        new ArchivoNoProcesableError()
      );
    });

    test("un 5xx significa que el extractor no esta disponible", async () => {
      responde(503, null);

      await expect(pdfExtractor.extraerTransferencia(archivo)).rejects.toThrow(
        ExtractorNoDisponibleError
      );
    });

    test("otro 4xx es una respuesta invalida", async () => {
      responde(401, { detail: "token" });

      await expect(pdfExtractor.extraerTransferencia(archivo)).rejects.toThrow(
        ExtractorRespuestaInvalidaError
      );
    });
  });
});
