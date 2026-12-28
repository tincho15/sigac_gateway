jest.mock("../../src/config/prisma", () => ({ prisma: true }));
jest.mock("../../src/repositories/expediente.repository");

const prisma = require("../../src/config/prisma");
const expedienteRepository = require("../../src/repositories/expediente.repository");
const {
  findMissing,
  camposInconsistentes,
  resolveExpedientes,
  analizarExpedientes,
  listExpedientes,
} = require("../../src/services/expediente.service");
const { ExpedienteInconsistenteError } = require("../../src/errors/expediente.errors");

const tx = { tx: true };
const juzgado = { numero: "1", nombre: "Civil 1 T" };

const datos = (valores) => ({ iue: null, ficha: null, nro_archivo: null, id_juzgado: 1, ...valores });
const registrado = (id_expediente, valores = {}) => ({
  id_expediente,
  iue: null,
  ficha: null,
  nro_archivo: null,
  id_juzgado: 1,
  juzgado,
  ...valores,
});

describe("listExpedientes", () => {
  test("devuelve la pagina con el total y solo los campos expuestos", async () => {
    const expediente = {
      id_expediente: 9,
      iue: "2-1/2024",
      ficha: null,
      nro_archivo: "1/2024",
      juzgado: { id_juzgado: 1, ...juzgado },
    };
    expedienteRepository.findAll.mockResolvedValue({
      expedientes: [{ ...expediente, otro: "x" }],
      total: 21,
    });
    const params = { page: 2, limit: 10, filtros: { iue: "2-1" } };

    await expect(listExpedientes(params)).resolves.toEqual({
      total: 21,
      page: 2,
      limit: 10,
      totalPages: 3,
      expedientes: [expediente],
    });
    expect(expedienteRepository.findAll).toHaveBeenCalledWith(prisma, params);
  });
});

describe("expediente.service", () => {
  beforeEach(() => {
    expedienteRepository.findJuzgadoIds.mockImplementation(async (_tx, ids) => ids);
    expedienteRepository.findExpedientesByIues.mockResolvedValue([]);
    expedienteRepository.findExpedientesConNroArchivo.mockResolvedValue([]);
  });

  test("findMissing devuelve los pedidos que no se encontraron, sin repetir", () => {
    expect(findMissing([1, 2, 2, 3], [1])).toEqual([2, 3]);
  });

  test("camposInconsistentes ignora los espacios junto a la barra", () => {
    const existente = registrado(1, { nro_archivo: "5 / 1999" });

    expect(camposInconsistentes(existente, datos({ nro_archivo: "5/1999" }))).toEqual([]);
    expect(camposInconsistentes(existente, datos({ nro_archivo: "6/1999" }))).toEqual([
      "nro_archivo",
    ]);
  });

  describe("resolveExpedientes", () => {
    test("explica la diferencia de ficha con el expediente registrado", async () => {
      expedienteRepository.findExpedientesByIues.mockResolvedValue([
        registrado(10, { iue: "2-1/2024", ficha: "F-1" }),
      ]);

      await expect(
        resolveExpedientes(tx, [{ datos: datos({ iue: "2-1/2024", ficha: "F-2" }) }])
      ).rejects.toThrow(
        new ExpedienteInconsistenteError(
          'expedientes[0]: el expediente con IUE 2-1/2024 ya está registrado con la ficha "F-1", no "F-2". ' +
            "Verifique el IUE y la ficha."
        )
      );
    });

    describe("con id_juzgado", () => {
      test("rechaza los referenciados por id que son de otro juzgado", async () => {
        expedienteRepository.findExpedientesByIds.mockResolvedValue([
          registrado(1, { id_juzgado: 2 }),
          registrado(2),
        ]);

        await expect(
          resolveExpedientes(tx, [{ id_expediente: 1 }, { id_expediente: 2 }], { id_juzgado: 1 })
        ).rejects.toThrow(new ExpedienteInconsistenteError("Expedientes de otro juzgado: 1"));
      });

      test("acepta los referenciados por id del mismo juzgado", async () => {
        expedienteRepository.findExpedientesByIds.mockResolvedValue([registrado(1)]);

        await expect(
          resolveExpedientes(tx, [{ id_expediente: 1, observaciones: "obs" }], { id_juzgado: 1 })
        ).resolves.toEqual([{ id_expediente: 1, observaciones: "obs" }]);
      });
    });

    test("porNroArchivo reutiliza los registrados en el juzgado con el mismo numero de archivo", async () => {
      expedienteRepository.findExpedientesConNroArchivo.mockResolvedValue([
        registrado(20, { nro_archivo: "001/1997" }),
        registrado(21, { nro_archivo: "5/2000", ficha: "F-1" }),
        registrado(22, { nro_archivo: "5/2000", ficha: "F-2" }),
      ]);
      expedienteRepository.createExpediente
        .mockResolvedValueOnce({ id_expediente: 100 })
        .mockResolvedValueOnce({ id_expediente: 101 });

      const result = await resolveExpedientes(
        tx,
        [
          // Mismo numero escrito de otra forma y sin ficha: es el registrado
          { datos: datos({ nro_archivo: "1 / 1997" }) },
          // Varios con ese numero: decide la ficha
          { datos: datos({ nro_archivo: "5/2000", ficha: "f-2" }) },
          // Ninguno tiene esa ficha: es nuevo
          { datos: datos({ nro_archivo: "5/2000", ficha: "F-9" }) },
          // Con un IUE que no esta registrado: es otro expediente
          { datos: datos({ iue: "2-1/2024", nro_archivo: "1/1997" }) },
        ],
        { id_juzgado: 1, porNroArchivo: true }
      );

      expect(expedienteRepository.findExpedientesConNroArchivo).toHaveBeenCalledWith(tx, 1);
      expect(expedienteRepository.createExpediente).toHaveBeenCalledTimes(2);
      expect(result.map((item) => item.id_expediente)).toEqual([20, 22, 100, 101]);
    });
  });

  describe("analizarExpedientes", () => {
    test("sin juzgado no compara el juzgado ni busca por numero de archivo", async () => {
      expedienteRepository.findExpedientesByIues.mockResolvedValue([
        registrado(10, { iue: "2-1/2024", id_juzgado: 5 }),
      ]);

      const result = await analizarExpedientes(tx, [
        datos({ iue: "2-1/2024", id_juzgado: null }),
        datos({ nro_archivo: "1/2020", id_juzgado: null }),
      ]);

      expect(expedienteRepository.findExpedientesByIues).toHaveBeenCalledWith(tx, ["2-1/2024"]);
      expect(expedienteRepository.findExpedientesConNroArchivo).not.toHaveBeenCalled();
      expect(result).toEqual([
        { id_expediente: 10, inconsistencias: null, posibles: [] },
        { id_expediente: null, inconsistencias: null, posibles: [] },
      ]);
    });

    test("sin IUE no consulta por IUE", async () => {
      await analizarExpedientes(tx, [datos({ nro_archivo: "1/2020" })]);

      expect(expedienteRepository.findExpedientesByIues).not.toHaveBeenCalled();
    });

    test("con juzgado informa inconsistencias, coincidencias y posibles duplicados", async () => {
      expedienteRepository.findExpedientesByIues.mockResolvedValue([
        registrado(10, { iue: "2-1/2024", nro_archivo: "1/2020" }),
      ]);
      expedienteRepository.findExpedientesConNroArchivo.mockResolvedValue([
        registrado(21, { nro_archivo: "5/2000" }),
        registrado(23, { nro_archivo: "5/2000", iue: "2-3/2024" }),
        registrado(24, { nro_archivo: "7/2000" }),
      ]);

      const result = await analizarExpedientes(
        tx,
        [
          datos({ iue: "2-1/2024", nro_archivo: "2/2020" }),
          datos({ iue: "2-9/2024", nro_archivo: "5/2000" }),
          datos({ nro_archivo: "5/2000" }),
          datos({ nro_archivo: "7/2000" }),
        ],
        { id_juzgado: 1 }
      );

      expect(expedienteRepository.findExpedientesConNroArchivo).toHaveBeenCalledWith(tx, 1);
      expect(result).toEqual([
        {
          id_expediente: 10,
          inconsistencias:
            'el expediente con IUE 2-1/2024 ya está registrado con el número de archivo "1/2020", no "2/2020". ' +
            "Verifique el IUE y el número de archivo.",
          posibles: [],
        },
        // Un IUE distinto es otro expediente: solo puede ser el que no tiene IUE
        { id_expediente: null, inconsistencias: null, posibles: [21] },
        // Varios con el mismo numero y sin ficha que los distinga: decide el usuario
        { id_expediente: null, inconsistencias: null, posibles: [21, 23] },
        { id_expediente: 24, inconsistencias: null, posibles: [] },
      ]);
    });
  });
});
