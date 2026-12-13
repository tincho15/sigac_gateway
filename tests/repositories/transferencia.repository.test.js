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
});
