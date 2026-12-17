jest.mock("../../src/repositories/solicitud.repository");
jest.mock("../../src/repositories/expediente.repository");
jest.mock("../../src/services/pdf-extractor.client");

const solicitudRepository = require("../../src/repositories/solicitud.repository");
const expedienteRepository = require("../../src/repositories/expediente.repository");
const pdfExtractor = require("../../src/services/pdf-extractor.client");
const { extraerSolicitud } = require("../../src/services/solicitud-extraccion.service");
const { validateSolicitud } = require("../../src/validators/solicitud.validator");
const { JuzgadoNotFoundError } = require("../../src/errors/expediente.errors");

const tx = { tx: true };

const JUZGADOS = [
  { id_juzgado: 1, numero: "52", nombre: "Jdo.Ldo. Familia 6 T" },
  { id_juzgado: 2, numero: "20", nombre: "Jdo.Ldo. Civil 1 T" },
  { id_juzgado: 3, numero: "382", nombre: "Jdo.Ldo. Dolores 1°T (CGP)" },
];
const TIPOS = { Archivo: 1, Desarchivo: 2, "Desarchivo interno": 3 };

const campo = (valor, confianza = 1) => ({ valor, confianza });
const VACIO = { valor: null, confianza: null };

const item = (valores = {}) => ({
  iue: VACIO,
  ficha: VACIO,
  nro_archivo: VACIO,
  juzgado: VACIO,
  observaciones: VACIO,
  ...valores,
});

const extraido = (valores = {}) => ({
  metodo: "odt",
  documento: "desarchivo",
  juzgado: campo("Jdo.Ldo. Familia 6 T"),
  departamento: VACIO,
  fecha: campo("2025-04-09"),
  observaciones: campo("Oficio OFJ-0052-000999/2025"),
  expedientes: [item({ iue: campo("2-1234/2005"), nro_archivo: campo("199/2005") })],
  advertencias: [],
  ...valores,
});

const registrado = (valores) => ({
  id_expediente: 70,
  iue: null,
  ficha: null,
  nro_archivo: null,
  id_juzgado: 1,
  juzgado: { numero: "52", nombre: "Jdo.Ldo. Familia 6 T" },
  ...valores,
});

describe("solicitud-extraccion.service", () => {
  beforeEach(() => {
    solicitudRepository.runInTransaction.mockImplementation((fn) => fn(tx));
    solicitudRepository.findTipoByNombre.mockImplementation(async (_tx, nombre) => ({
      id_tipo: TIPOS[nombre],
    }));
    expedienteRepository.findAllJuzgados.mockResolvedValue(JUZGADOS);
    expedienteRepository.findExpedientesByIues.mockResolvedValue([]);
    expedienteRepository.findExpedientesConNroArchivo.mockResolvedValue([]);
  });

  const extraer = (valores, id_juzgado) => {
    pdfExtractor.extraerSolicitud.mockResolvedValue(extraido(valores));
    return extraerSolicitud({ archivos: [{ nombre: "a" }], id_juzgado });
  };

  test("arma un borrador que se puede confirmar sin cambios", async () => {
    const result = await extraer();

    expect(pdfExtractor.extraerSolicitud).toHaveBeenCalledWith([{ nombre: "a" }]);
    expect(result.borrador).toEqual({
      id_tipo: 2,
      origen: "Jdo.Ldo. Familia 6 T",
      observaciones: "Oficio OFJ-0052-000999/2025",
      expedientes: [{ iue: "2-1234/2005", nro_archivo: "199/2005", id_juzgado: 1 }],
    });
    expect(result.errores).toEqual([]);
    expect(result.advertencias).toEqual([
      "1 de 1 expedientes no figuran como registrados; se registrarán al confirmar",
    ]);
    expect(result.juzgados).toEqual([
      { texto: "Jdo.Ldo. Familia 6 T", id_juzgado: 1, cantidad_expedientes: 1, sugeridos: [] },
    ]);
    expect(
      validateSolicitud({ ...result.borrador, documento: result.documento }).errors
    ).toEqual([]);
  });

  test.each([
    ["reintegro", 1],
    ["transferencia", 1],
    ["desarchivo", 2],
    ["pedido_sala", 3],
  ])("un documento %s propone el tipo %i", async (documento, id_tipo) => {
    expect((await extraer({ documento })).borrador.id_tipo).toBe(id_tipo);
  });

  test("sin tipo, juzgado ni origen informa un error por cada dato que falta", async () => {
    const result = await extraer({
      documento: null,
      juzgado: VACIO,
      expedientes: [item({ nro_archivo: campo("1/2005") }), item({ ficha: campo("9/1990") })],
    });

    expect(result.errores).toEqual([
      "id_tipo: no se reconoció el tipo de solicitud; selecciónelo",
      "origen: el archivo no indica quién hace la solicitud; complételo",
      "id_juzgado: el archivo no indica el juzgado; selecciónelo",
    ]);
    expect(result.documento.tipo_documento).toBe("Documento sin identificar");
  });

  test("un juzgado que no coincide exactamente se sugiere, no se asigna", async () => {
    const texto = "JUZGADO LETRADO DE DOLORES PRIMER TURNO";
    const result = await extraer({
      documento: "reintegro",
      juzgado: campo(texto, 0.7),
      expedientes: [item({ iue: campo("382-118/2002") })],
    });

    expect(result.borrador.expedientes[0].id_juzgado).toBeUndefined();
    expect(result.borrador.origen).toBe(texto);
    expect(result.juzgados[0].sugeridos[0].id_juzgado).toBe(3);
    expect(result.errores).toEqual([
      `id_juzgado: no se pudo identificar el juzgado "${texto}"; selecciónelo`,
    ]);
    expect(result.advertencias[0]).toMatch(/^juzgado: lectura dudosa/);
  });

  test("usa el juzgado elegido por el usuario", async () => {
    const result = await extraer({ juzgado: campo("ilegible", 0.2) }, 3);

    expect(result.borrador.origen).toBe("Jdo.Ldo. Dolores 1°T (CGP)");
    expect(result.borrador.expedientes[0].id_juzgado).toBe(3);
    expect(result.errores).toEqual([]);
    expect(result.advertencias.join()).not.toMatch(/lectura dudosa/);
  });

  test("falla si el juzgado elegido no existe", async () => {
    await expect(extraer({}, 99)).rejects.toThrow(JuzgadoNotFoundError);
  });

  test("en un pedido a sala cada expediente tiene el juzgado de su fila", async () => {
    expedienteRepository.findExpedientesConNroArchivo.mockImplementation(async (_tx, id) =>
      id === 2 ? [registrado({ nro_archivo: "5/1990", id_juzgado: 2 })] : []
    );
    const result = await extraer({
      metodo: "texto",
      documento: "pedido_sala",
      juzgado: VACIO,
      observaciones: VACIO,
      expedientes: [
        item({ nro_archivo: campo("5/1990"), juzgado: campo("Jdo.Ldo. Familia 6 T") }),
        item({ nro_archivo: campo("5/1990"), juzgado: campo("Jdo.Ldo. Civil 1 T") }),
        item({ nro_archivo: campo("7/1990"), juzgado: campo("Jdo.Ldo. Familia") }),
        item({ nro_archivo: campo("8/1990"), juzgado: campo("Jdo.Ldo. Familia") }),
      ],
    });

    expect(result.borrador.origen).toBe("Pedido a Sala");
    // Solo el segundo esta registrado: el numero de archivo se repite entre juzgados
    expect(result.borrador.expedientes).toEqual([
      { nro_archivo: "5/1990", id_juzgado: 1 },
      { id_expediente: 70 },
      { nro_archivo: "7/1990" },
      { nro_archivo: "8/1990" },
    ]);
    expect(result.errores).toEqual([
      'id_juzgado: no se pudo identificar el juzgado "Jdo.Ldo. Familia"; selecciónelo',
    ]);
    expect(result.juzgados.map((j) => j.cantidad_expedientes)).toEqual([1, 1, 2]);
  });

  test("referencia por id los expedientes ya registrados, con sus observaciones", async () => {
    expedienteRepository.findExpedientesByIues.mockResolvedValue([
      registrado({ iue: "2-1234/2005" }),
    ]);
    const result = await extraer({
      expedientes: [item({ iue: campo("2-1234/2005"), observaciones: campo("FLIA 6") })],
    });

    expect(result.borrador.expedientes).toEqual([{ id_expediente: 70, observaciones: "FLIA 6" }]);
    expect(result.expedientes[0]).toMatchObject({ id_expediente: 70, iue: "2-1234/2005" });
    expect(result.advertencias).toEqual([]);
  });

  test("si los datos contradicen al registrado informa el error y deja lo leido", async () => {
    expedienteRepository.findExpedientesByIues.mockResolvedValue([
      registrado({ iue: "2-1234/2005", nro_archivo: "8/2001" }),
    ]);
    const result = await extraer();

    expect(result.borrador.expedientes[0].iue).toBe("2-1234/2005");
    expect(result.errores).toHaveLength(1);
    expect(result.errores[0]).toMatch(/^expedientes\[0\]: .*ya está registrado/);
  });

  test("un IUE invalido queda como se leyo y no se busca", async () => {
    const result = await extraer({
      expedientes: [item({ iue: campo("429-1991/0"), nro_archivo: campo("156/1992") })],
    });

    expect(expedienteRepository.findExpedientesConNroArchivo).not.toHaveBeenCalled();
    expect(result.borrador.expedientes[0].iue).toBe("429-1991/0");
    expect(result.errores[0]).toMatch(/^expedientes\[0\]\.iue/);
  });

  test("avisa de lecturas dudosas, posibles repetidos y lo que informa el extractor", async () => {
    expedienteRepository.findExpedientesConNroArchivo.mockResolvedValue([
      registrado({ nro_archivo: "199/2005" }),
    ]);
    const result = await extraer({
      metodo: "ocr",
      advertencias: ["hoja 2: ilegible"],
      expedientes: [item({ iue: campo("2-1234/2005", 0.9), nro_archivo: campo("199/2005", 0.5) })],
    });

    expect(result.advertencias).toEqual([
      "hoja 2: ilegible",
      "expedientes[0].nro_archivo: lectura dudosa (confianza 50%), verifíquela",
      expect.stringContaining("ya hay otro expediente con el número de archivo 199/2005"),
      "1 de 1 expedientes no figuran como registrados; se registrarán al confirmar",
    ]);
    expect(result.documento.confianza_ocr).toBe("0.70");
  });

  test("el documento guarda solo lo leido, sin la confianza si no hubo OCR", async () => {
    const { documento } = await extraer();

    expect(Object.keys(documento)).toEqual(["tipo_documento", "datos_extraidos"]);
    expect(documento.tipo_documento).toBe("Solicitud de desarchivo");
    expect(JSON.parse(documento.datos_extraidos)).toEqual({
      metodo: "odt",
      juzgado: "Jdo.Ldo. Familia 6 T",
      fecha: "2025-04-09",
      observaciones: "Oficio OFJ-0052-000999/2025",
      expedientes: [{ iue: "2-1234/2005", nro_archivo: "199/2005" }],
    });
  });

  test("recorta el origen al maximo que admite una solicitud", async () => {
    const result = await extraer({ juzgado: campo(`Juzgado ${"x".repeat(80)}`) });

    expect(result.borrador.origen).toHaveLength(50);
  });
});
