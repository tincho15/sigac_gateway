jest.mock("../../src/config/prisma", () => require("../helpers/prisma.mock").createPrismaMock());

const prisma = require("../../src/config/prisma");
const { createPrismaMock } = require("../helpers/prisma.mock");
const asignacionRepository = require("../../src/repositories/asignacion.repository");

describe("asignacion.repository", () => {
  let tx;

  beforeEach(() => {
    tx = createPrismaMock();
  });

  test("runInTransaction ejecuta la funcion en una transaccion", async () => {
    const fn = jest.fn();
    prisma.$transaction.mockResolvedValue("ok");

    await expect(asignacionRepository.runInTransaction(fn)).resolves.toBe("ok");
    expect(prisma.$transaction).toHaveBeenCalledWith(fn);
  });

  test.each([
    [[{ id_solicitud: 1 }], true],
    [[], false],
  ])("lockSolicitud con %p devuelve %p", async (filas, esperado) => {
    tx.$queryRaw.mockResolvedValue(filas);

    await expect(asignacionRepository.lockSolicitud(tx, 1)).resolves.toBe(esperado);
  });

  test("findFuncionarioActivo busca un funcionario activo", async () => {
    await asignacionRepository.findFuncionarioActivo(tx, 2);

    expect(tx.usuario.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_usuario: 2, activo: true, rol: { nombre: "Funcionario" } },
      })
    );
  });

  test("findVigente busca la asignacion sin fecha_fin", async () => {
    await asignacionRepository.findVigente(tx, 10);

    expect(tx.asignacion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id_solicitud: 10, fecha_fin: null } })
    );
  });

  test("closeVigentes cierra las vigentes con la fecha indicada", async () => {
    const fecha = new Date();

    await asignacionRepository.closeVigentes(tx, 10, fecha);

    expect(tx.asignacion.updateMany).toHaveBeenCalledWith({
      where: { id_solicitud: 10, fecha_fin: null },
      data: { fecha_fin: fecha },
    });
  });

  test("createAsignacion crea la asignacion", async () => {
    tx.asignacion.create.mockResolvedValue({ id_asignacion: 1 });

    await expect(asignacionRepository.createAsignacion(tx, { id_solicitud: 10 })).resolves.toEqual({
      id_asignacion: 1,
    });
    expect(tx.asignacion.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { id_solicitud: 10 } })
    );
  });
});
