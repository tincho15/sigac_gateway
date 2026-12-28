jest.mock("../../src/config/prisma", () => require("../helpers/prisma.mock").createPrismaMock());

const prisma = require("../../src/config/prisma");
const { createPrismaMock } = require("../helpers/prisma.mock");
const transferenciaRepository = require("../../src/repositories/transferencia.repository");

describe("transferencia.repository", () => {
  let tx;

  beforeEach(() => {
    tx = createPrismaMock();
  });

  test("runInTransaction amplia el tiempo limite de la transaccion", async () => {
    const fn = jest.fn();
    prisma.$transaction.mockResolvedValue("ok");

    await expect(transferenciaRepository.runInTransaction(fn)).resolves.toBe("ok");
    expect(prisma.$transaction).toHaveBeenCalledWith(fn, { maxWait: 10_000, timeout: 120_000 });
  });

  test("createTransferencia la crea vinculada a sus expedientes", async () => {
    tx.transferencia.create.mockResolvedValue({ id_transferencia: 1 });

    const result = await transferenciaRepository.createTransferencia(tx, {
      usuario_receptor: "Ana",
      id_juzgado: 3,
      id_usuario: 2,
      expedientes: [
        { id_expediente: 5, observaciones: null, extra: true },
        { id_expediente: 6, observaciones: "obs" },
      ],
    });

    expect(result).toEqual({ id_transferencia: 1 });
    expect(tx.transferencia.create).toHaveBeenCalledWith({
      data: {
        usuario_receptor: "Ana",
        id_juzgado: 3,
        id_usuario: 2,
        expedientes: {
          create: [
            { id_expediente: 5, observaciones: null },
            { id_expediente: 6, observaciones: "obs" },
          ],
        },
      },
      include: expect.any(Object),
    });
  });

  test("countExpedientesPorTransferencia agrupa y devuelve la cantidad por transferencia", async () => {
    tx.transferenciaExpediente.groupBy.mockResolvedValue([
      { id_transferencia: 4, _count: { id_expediente: 3 } },
      { id_transferencia: 2, _count: { id_expediente: 1 } },
    ]);

    await expect(
      transferenciaRepository.countExpedientesPorTransferencia(tx, [1, 2, 3])
    ).resolves.toEqual([
      { id_transferencia: 4, cantidad: 3 },
      { id_transferencia: 2, cantidad: 1 },
    ]);
    expect(tx.transferenciaExpediente.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ["id_transferencia"],
        where: { id_expediente: { in: [1, 2, 3] } },
      })
    );
  });

  describe("listado", () => {
    test.each([
      [{}, {}],
      [{ id_juzgado: 3 }, { id_juzgado: 3 }],
      [{ desde: new Date(1) }, { fecha: { gte: new Date(1) } }],
      [{ hastaExclusivo: new Date(2) }, { fecha: { lt: new Date(2) } }],
      [
        { id_juzgado: 3, desde: new Date(1), hastaExclusivo: new Date(2) },
        { id_juzgado: 3, fecha: { gte: new Date(1), lt: new Date(2) } },
      ],
    ])("buildFiltrosWhere con %p", (filtros, where) => {
      expect(transferenciaRepository.buildFiltrosWhere(filtros)).toEqual(where);
    });

    test("buildFiltrosWhere sin filtros no filtra", () => {
      expect(transferenciaRepository.buildFiltrosWhere()).toEqual({});
    });

    test("findAll pagina de la mas reciente a la mas antigua y cuenta el total", async () => {
      prisma.transferencia.findMany.mockResolvedValue([{ id_transferencia: 1 }]);
      prisma.transferencia.count.mockResolvedValue(21);

      const result = await transferenciaRepository.findAll({
        page: 3,
        limit: 5,
        filtros: { id_juzgado: 3 },
      });

      expect(result).toEqual({ transferencias: [{ id_transferencia: 1 }], total: 21 });
      expect(prisma.transferencia.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id_juzgado: 3 },
          orderBy: [{ fecha: "desc" }, { id_transferencia: "desc" }],
          skip: 10,
          take: 5,
          select: expect.objectContaining({ _count: { select: { expedientes: true } } }),
        })
      );
      expect(prisma.transferencia.count).toHaveBeenCalledWith({ where: { id_juzgado: 3 } });
    });

    test("findAll sin argumentos usa los filtros vacios", async () => {
      prisma.transferencia.findMany.mockResolvedValue([]);
      prisma.transferencia.count.mockResolvedValue(0);

      await transferenciaRepository.findAll();

      expect(prisma.transferencia.count).toHaveBeenCalledWith({ where: {} });
    });
  });

  describe("exportacion", () => {
    test("findParaExportacion busca la transferencia con sus expedientes en orden", async () => {
      const transferencia = { id_transferencia: 4 };
      prisma.transferencia.findUnique.mockResolvedValue(transferencia);

      await expect(transferenciaRepository.findParaExportacion(4)).resolves.toBe(transferencia);

      const consulta = prisma.transferencia.findUnique.mock.calls[0][0];
      expect(consulta.where).toEqual({ id_transferencia: 4 });
      expect(consulta.select.expedientes.orderBy).toEqual({ id_expediente: "asc" });
      expect(consulta.select.expedientes.select.expediente).toEqual({
        select: { iue: true, ficha: true, nro_archivo: true },
      });
    });
  });
});
