jest.mock("../../src/repositories/transferencia.repository");
jest.mock("../../src/repositories/expediente.repository");
jest.mock("../../src/services/pdf-extractor.client");

const transferenciaRepository = require("../../src/repositories/transferencia.repository");
const expedienteRepository = require("../../src/repositories/expediente.repository");
const pdfExtractor = require("../../src/services/pdf-extractor.client");
const transferenciaService = require("../../src/services/transferencia.service");
const { JuzgadoNotFoundError } = require("../../src/errors/expediente.errors");
const { TransferenciaNotFoundError } = require("../../src/errors/transferencia.errors");

const tx = { tx: true };

const JUZGADOS = [
  { id_juzgado: 1, numero: "1", nombre: "Civil 1 T" },
  { id_juzgado: 2, numero: "2", nombre: "Civil 2 T" },
  { id_juzgado: 3, numero: "3", nombre: "Familia 1 T" },
];

const campo = (valor, confianza = 0.95) => ({ valor, confianza });
const VACIO = { valor: null, confianza: null };

const expedienteExtraido = (iue, nro_archivo, valores = {}) => ({
  iue: iue === null ? VACIO : campo(iue),
  ficha: VACIO,
  nro_archivo: nro_archivo === null ? VACIO : campo(nro_archivo),
  observaciones: VACIO,
  ...valores,
});

const extraido = (valores = {}) => ({
  metodo: "texto",
  juzgado: campo("Civil 1 T"),
  departamento: campo("MONTEVIDEO"),
  fecha: campo("2026-01-10"),
  usuario_receptor: campo("Ana"),
  observaciones: VACIO,
  expedientes: [expedienteExtraido("2-1/2024", "1/2020")],
  ...valores,
});

const archivo = { buffer: Buffer.from("pdf"), nombre: "t.pdf", tipo: "application/pdf" };

describe("transferencia.service", () => {
  beforeEach(() => {
    transferenciaRepository.runInTransaction.mockImplementation((fn) => fn(tx));
    transferenciaRepository.countExpedientesPorTransferencia.mockResolvedValue([]);
    expedienteRepository.findAllJuzgados.mockResolvedValue(JUZGADOS);
    expedienteRepository.findJuzgadoIds.mockImplementation(async (_tx, ids) => ids);
    expedienteRepository.findExpedientesByIues.mockResolvedValue([]);
    expedienteRepository.findExpedientesConNroArchivo.mockResolvedValue([]);
  });

  describe("extraerTransferencia", () => {
    const extraer = (valores, id_juzgado) => {
      pdfExtractor.extraerTransferencia.mockResolvedValue(extraido(valores));
      return transferenciaService.extraerTransferencia({ ...archivo, id_juzgado });
    };

    test("arma el borrador con el juzgado del archivo y avisa de los expedientes nuevos", async () => {
      const result = await extraer();

      expect(pdfExtractor.extraerTransferencia).toHaveBeenCalledWith(archivo);
      expect(expedienteRepository.findExpedientesConNroArchivo).toHaveBeenCalledWith(tx, 1);
      expect(transferenciaRepository.countExpedientesPorTransferencia).not.toHaveBeenCalled();
      expect(result).toEqual({
        metodo: "texto",
        borrador: {
          fecha: "2026-01-10",
          usuario_receptor: "Ana",
          id_juzgado: 1,
          expedientes: [{ iue: "2-1/2024", nro_archivo: "1/2020" }],
        },
        juzgado_extraido: "Civil 1 T",
        departamento_extraido: "MONTEVIDEO",
        juzgados_sugeridos: [],
        confianza: { fecha: 0.95, usuario_receptor: 0.95, juzgado: 0.95 },
        expedientes: [
          {
            id_expediente: null,
            confianza: { iue: 0.95, ficha: null, nro_archivo: 0.95, observaciones: null },
          },
        ],
        errores: [],
        advertencias: [
          "1 de 1 expedientes no figuran como registrados; se registrarán al confirmar",
        ],
      });
    });

    test("con el juzgado elegido por el usuario, reconoce los registrados y avisa si ya se transfirieron", async () => {
      expedienteRepository.findExpedientesByIues.mockResolvedValue([
        { id_expediente: 10, iue: "2-1/2024", ficha: null, nro_archivo: "1/2020", id_juzgado: 2 },
      ]);
      transferenciaRepository.countExpedientesPorTransferencia.mockResolvedValue([
        { id_transferencia: 7, cantidad: 1 },
      ]);

      const result = await extraer(
        {
          // Se leyo mal, pero lo eligio el usuario: no se advierte
          juzgado: campo("Civl 1", 0.3),
          fecha: campo("2026-01-10", 0.5),
          expedientes: [
            expedienteExtraido("2-1/2024", null, { nro_archivo: campo("1/2020", 0.42) }),
          ],
        },
        2
      );

      expect(result.borrador.id_juzgado).toBe(2);
      expect(result.expedientes[0].id_expediente).toBe(10);
      expect(transferenciaRepository.countExpedientesPorTransferencia).toHaveBeenCalledWith(tx, [10]);
      expect(result.errores).toEqual([]);
      expect(result.advertencias).toEqual([
        "fecha: lectura dudosa (confianza 50%), verifíquela",
        "expedientes[0].nro_archivo: lectura dudosa (confianza 42%), verifíquela",
        "1 de 1 expedientes ya figuran en la transferencia 7; verifique que no la esté cargando de nuevo",
      ]);
    });

    test("falla si el juzgado elegido no existe", async () => {
      await expect(extraer({}, 99)).rejects.toThrow(new JuzgadoNotFoundError([99]));
    });

    test("sin juzgado identificado ni receptor explica que completar y sugiere juzgados", async () => {
      const result = await extraer({
        juzgado: campo("Juzgado de Paz", 0.6),
        usuario_receptor: VACIO,
        fecha: VACIO,
        expedientes: [
          expedienteExtraido("2-55I/2022", "1/2020"),
          expedienteExtraido("1-5/2024", null),
          expedienteExtraido("1-6/2024", null),
        ],
      });

      expect(result.borrador).toEqual({
        expedientes: [
          { iue: "2-55I/2022", nro_archivo: "1/2020" },
          { iue: "1-5/2024" },
          { iue: "1-6/2024" },
        ],
      });
      // El IUE invalido no se busca hasta que lo corrijan
      expect(expedienteRepository.findExpedientesByIues).toHaveBeenCalledWith(tx, [
        "1-5/2024",
        "1-6/2024",
      ]);
      expect(expedienteRepository.findExpedientesConNroArchivo).not.toHaveBeenCalled();
      expect(result.errores).toEqual([
        expect.stringContaining("expedientes[0].iue"),
        'id_juzgado: no se pudo identificar el juzgado "Juzgado de Paz"; selecciónelo',
        "usuario_receptor: el archivo no indica quién recibió la transferencia; complételo",
      ]);
      expect(result.advertencias).toEqual([
        "fecha: el archivo no la indica; si no la completa, se registrará la fecha actual",
        "juzgado: lectura dudosa (confianza 60%), verifíquela",
        "2 de 3 expedientes no figuran como registrados; se registrarán al confirmar",
      ]);
      // La sede de los IUE validos sugiere el juzgado 1
      expect(result.juzgados_sugeridos[0]).toEqual(JUZGADOS[0]);
      expect(result.expedientes.map((item) => item.id_expediente)).toEqual([null, null, null]);
    });

    test("sin juzgado en el archivo pide seleccionarlo", async () => {
      const result = await extraer({ juzgado: VACIO });

      expect(result.errores).toEqual(["id_juzgado: el archivo no indica el juzgado; selecciónelo"]);
    });

    test("informa las inconsistencias y los posibles duplicados por numero de archivo", async () => {
      expedienteRepository.findExpedientesByIues.mockResolvedValue([
        {
          id_expediente: 10,
          iue: "2-1/2024",
          ficha: null,
          nro_archivo: "1/2020",
          id_juzgado: 1,
          juzgado: { numero: "1", nombre: "Civil 1 T" },
        },
      ]);
      expedienteRepository.findExpedientesConNroArchivo.mockResolvedValue([
        { id_expediente: 21, iue: null, ficha: null, nro_archivo: "5/2000" },
        { id_expediente: 22, iue: null, ficha: null, nro_archivo: "5/2000" },
      ]);

      const result = await extraer({
        expedientes: [
          expedienteExtraido("2-1/2024", "2/2020"),
          expedienteExtraido(null, "5/2000"),
        ],
      });

      expect(result.errores).toEqual([
        expect.stringMatching(/^expedientes\[0\]: el expediente con IUE 2-1\/2024 ya está registrado/),
      ]);
      expect(result.advertencias).toEqual([
        "expedientes[1]: ya hay otro expediente con el número de archivo 5/2000 en este juzgado (id 21, 22); verifique que no sea el mismo, porque se registrará como nuevo",
        "1 de 2 expedientes no figuran como registrados; se registrarán al confirmar",
      ]);
      expect(transferenciaRepository.countExpedientesPorTransferencia).toHaveBeenCalledWith(tx, [10]);
      expect(result.advertencias).toHaveLength(2);
    });
  });

  describe("createTransferencia", () => {
    const data = {
      fecha: new Date("2026-01-10T03:00:00Z"),
      usuario_receptor: "Ana",
      observaciones: null,
      id_juzgado: 1,
      expedientes: [{ id_expediente: 5, observaciones: null }],
    };

    beforeEach(() => {
      expedienteRepository.findExpedientesByIds.mockResolvedValue([
        { id_expediente: 5, id_juzgado: 1 },
      ]);
      transferenciaRepository.createTransferencia.mockResolvedValue({ id_transferencia: 3 });
    });

    test("falla si el juzgado no existe", async () => {
      expedienteRepository.findJuzgadoIds.mockResolvedValue([]);

      await expect(transferenciaService.createTransferencia(data, 2)).rejects.toThrow(
        new JuzgadoNotFoundError([1])
      );
      expect(transferenciaRepository.createTransferencia).not.toHaveBeenCalled();
    });

    test("registra la transferencia con los expedientes resueltos en su juzgado", async () => {
      const result = await transferenciaService.createTransferencia(data, 2);

      expect(expedienteRepository.findJuzgadoIds).toHaveBeenCalledWith(tx, [1]);
      expect(expedienteRepository.findExpedientesConNroArchivo).toHaveBeenCalledWith(tx, 1);
      expect(transferenciaRepository.createTransferencia).toHaveBeenCalledWith(tx, {
        fecha: data.fecha,
        usuario_receptor: "Ana",
        observaciones: null,
        id_juzgado: 1,
        id_usuario: 2,
        expedientes: [{ id_expediente: 5, observaciones: null }],
      });
      expect(result).toEqual({ id_transferencia: 3 });
    });

    test("sin fecha deja que la asigne la base", async () => {
      await transferenciaService.createTransferencia({ ...data, fecha: null }, 2);

      expect(transferenciaRepository.createTransferencia.mock.calls[0][1]).not.toHaveProperty(
        "fecha"
      );
    });
  });

  describe("listTransferencias", () => {
    test("devuelve la pagina pedida con el total y el formato del listado", async () => {
      const fecha = new Date("2026-11-30T03:00:00Z");
      transferenciaRepository.findAll.mockResolvedValue({
        total: 21,
        transferencias: [
          {
            id_transferencia: 4,
            fecha,
            usuario_receptor: "Ana",
            juzgado: { id_juzgado: 3, numero: "3", nombre: "Familia 1 T" },
            usuario: { id_usuario: 2, nombre: "Admin" },
            _count: { expedientes: 4 },
          },
        ],
      });
      const filtros = { id_juzgado: 3, desde: null, hastaExclusivo: null };

      const result = await transferenciaService.listTransferencias({ page: 2, limit: 10, filtros });

      expect(transferenciaRepository.findAll).toHaveBeenCalledWith({ page: 2, limit: 10, filtros });
      expect(result).toEqual({
        total: 21,
        page: 2,
        limit: 10,
        totalPages: 3,
        transferencias: [
          {
            id_transferencia: 4,
            fecha,
            usuario_receptor: "Ana",
            juzgado: { id_juzgado: 3, numero: "3", nombre: "Familia 1 T" },
            registrada_por: { id_usuario: 2, nombre: "Admin" },
            cantidad_expedientes: 4,
          },
        ],
      });
    });
  });

  describe("exportarTransferencia", () => {
    test("arma el CSV con una fila por expediente", async () => {
      transferenciaRepository.findParaExportacion.mockResolvedValue({
        id_transferencia: 4,
        fecha: new Date("2026-05-11T02:30:00Z"),
        usuario_receptor: "Ana Pérez",
        juzgado: { numero: "52", nombre: "Jdo.Ldo. Familia 6 T" },
        expedientes: [
          { observaciones: "Caja 1", expediente: { iue: "2-1234/2005", ficha: null, nro_archivo: "199/2005" } },
          { observaciones: null, expediente: { iue: null, ficha: "S-23/1992", nro_archivo: "81/1995" } },
        ],
      });

      const result = await transferenciaService.exportarTransferencia(4);

      expect(transferenciaRepository.findParaExportacion).toHaveBeenCalledWith(4);
      expect(result.nombre).toBe("transferencia-4.csv");
      expect(result.contenido.split("\r\n")).toEqual([
        "\uFEFFTransferencia;Fecha;Nº juzgado;Juzgado;Recibió;IUE;Ficha;Nº archivo;Observaciones",
        "4;2026-05-10;52;Jdo.Ldo. Familia 6 T;Ana Pérez;2-1234/2005;;199/2005;Caja 1",
        "4;2026-05-10;52;Jdo.Ldo. Familia 6 T;Ana Pérez;;S-23/1992;81/1995;",
        "",
      ]);
    });

    test("falla si la transferencia no existe", async () => {
      transferenciaRepository.findParaExportacion.mockResolvedValue(null);

      await expect(transferenciaService.exportarTransferencia(9)).rejects.toBeInstanceOf(
        TransferenciaNotFoundError
      );
    });
  });
});
