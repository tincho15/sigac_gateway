const { createPrismaMock } = require("../helpers/prisma.mock");
const historialRepository = require("../../src/repositories/historial.repository");

describe("historial.repository", () => {
  test("createHistorial guarda el registro en la transaccion recibida", async () => {
    const tx = createPrismaMock();
    tx.historialSolicitud.create.mockResolvedValue({ id_historial: 7 });
    const registro = {
      id_solicitud: 1,
      id_usuario: 2,
      accion: "Creación",
      detalle: "Solicitud creada en estado Pendiente con 1 expediente",
    };

    await expect(historialRepository.createHistorial(tx, registro)).resolves.toEqual({
      id_historial: 7,
    });
    expect(tx.historialSolicitud.create).toHaveBeenCalledWith({
      data: registro,
      select: { id_historial: true },
    });
  });

  test("createHistorialExpediente guarda el registro en la transaccion recibida", async () => {
    const tx = createPrismaMock();
    const registro = { id_expediente: 5, id_usuario: 2, accion: "Modificación", detalle: "x" };

    await historialRepository.createHistorialExpediente(tx, registro);

    expect(tx.historialExpediente.create).toHaveBeenCalledWith({
      data: registro,
      select: { id_historial: true },
    });
  });
});
