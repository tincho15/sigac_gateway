const { createPrismaMock, prismaError } = require("../helpers/prisma.mock");
const expedienteRepository = require("../../src/repositories/expediente.repository");
const { ExpedienteInconsistenteError } = require("../../src/errors/expediente.errors");

describe("expediente.repository", () => {
  let tx;

  beforeEach(() => {
    tx = createPrismaMock();
  });

  test("findJuzgadoIds devuelve solo los ids encontrados", async () => {
    tx.juzgado.findMany.mockResolvedValue([{ id_juzgado: 1 }, { id_juzgado: 3 }]);

    await expect(expedienteRepository.findJuzgadoIds(tx, [1, 2, 3])).resolves.toEqual([1, 3]);
    expect(tx.juzgado.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id_juzgado: { in: [1, 2, 3] } } })
    );
  });

  test("findAllJuzgados lista el catalogo ordenado por id", async () => {
    tx.juzgado.findMany.mockResolvedValue("resultado");

    await expect(expedienteRepository.findAllJuzgados(tx)).resolves.toBe("resultado");
    expect(tx.juzgado.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { id_juzgado: "asc" } })
    );
  });

  test("findExpedientesByIds busca por id", async () => {
    tx.expediente.findMany.mockResolvedValue("resultado");

    await expect(expedienteRepository.findExpedientesByIds(tx, [1, 2])).resolves.toBe("resultado");
    expect(tx.expediente.findMany).toHaveBeenCalledWith({
      where: { id_expediente: { in: [1, 2] } },
    });
  });

  test("findExpedientesByIues busca por IUE e incluye el juzgado", async () => {
    tx.expediente.findMany.mockResolvedValue("resultado");

    await expect(
      expedienteRepository.findExpedientesByIues(tx, ["2-1/2024"])
    ).resolves.toBe("resultado");
    expect(tx.expediente.findMany).toHaveBeenCalledWith({
      where: { iue: { in: ["2-1/2024"] } },
      include: { juzgado: { select: { numero: true, nombre: true } } },
    });
  });

  test("findExpedientesConNroArchivo busca los del juzgado con numero de archivo", async () => {
    tx.expediente.findMany.mockResolvedValue("resultado");

    await expect(expedienteRepository.findExpedientesConNroArchivo(tx, 4)).resolves.toBe(
      "resultado"
    );
    expect(tx.expediente.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id_juzgado: 4, nro_archivo: { not: null } } })
    );
  });

  describe("findAll", () => {
    test("filtra por juzgado exacto y por texto incluido, pagina y cuenta el total", async () => {
      tx.expediente.findMany.mockResolvedValue([{ id_expediente: 1 }]);
      tx.expediente.count.mockResolvedValue(21);

      const result = await expedienteRepository.findAll(tx, {
        page: 3,
        limit: 5,
        filtros: { iue: "2-12", nro_archivo: "77", ficha: "a", id_juzgado: 4 },
      });

      const where = {
        id_juzgado: 4,
        iue: { contains: "2-12", mode: "insensitive" },
        nro_archivo: { contains: "77", mode: "insensitive" },
        ficha: { contains: "a", mode: "insensitive" },
      };
      expect(result).toEqual({ expedientes: [{ id_expediente: 1 }], total: 21 });
      expect(tx.expediente.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where,
          orderBy: { id_expediente: "desc" },
          skip: 10,
          take: 5,
        })
      );
      expect(tx.expediente.count).toHaveBeenCalledWith({ where });
    });

    test("sin filtros no agrega condiciones", () => {
      expect(expedienteRepository.buildFiltrosWhere()).toEqual({});
      expect(
        expedienteRepository.buildFiltrosWhere({ iue: null, id_juzgado: null })
      ).toEqual({});
    });

    test("escapa los comodines de LIKE", () => {
      expect(expedienteRepository.buildFiltrosWhere({ ficha: "1_%\\" }).ficha.contains).toBe(
        "1\\_\\%\\\\"
      );
    });
  });

  describe("createExpediente", () => {
    test("registra el expediente", async () => {
      tx.expediente.create.mockResolvedValue({ id_expediente: 1 });

      await expect(
        expedienteRepository.createExpediente(tx, { iue: "2-1/2024" })
      ).resolves.toEqual({ id_expediente: 1 });
      expect(tx.expediente.create).toHaveBeenCalledWith({ data: { iue: "2-1/2024" } });
    });

    test("un IUE registrado en simultaneo es una inconsistencia", async () => {
      tx.expediente.create.mockRejectedValue(prismaError("P2002"));

      await expect(
        expedienteRepository.createExpediente(tx, { iue: "2-1/2024" })
      ).rejects.toThrow(ExpedienteInconsistenteError);
    });

    test("propaga otros errores", async () => {
      tx.expediente.create.mockRejectedValue(new Error("db"));

      await expect(expedienteRepository.createExpediente(tx, {})).rejects.toThrow("db");
    });
  });
});
