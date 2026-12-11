jest.mock("../../src/repositories/asignacion.repository");

const asignacionRepository = require("../../src/repositories/asignacion.repository");
const asignacionService = require("../../src/services/asignacion.service");
const {
  SolicitudNotFoundError,
  FuncionarioInvalidoError,
} = require("../../src/errors/asignacion.errors");

const tx = { tx: true };
const datos = { id_solicitud: 10, id_asignado: 2, id_asignador: 1 };

describe("asignacion.service.assignSolicitud", () => {
  beforeEach(() => {
    asignacionRepository.runInTransaction.mockImplementation((fn) => fn(tx));
    asignacionRepository.lockSolicitud.mockResolvedValue(true);
    asignacionRepository.findFuncionarioActivo.mockResolvedValue({ id_usuario: 2 });
    asignacionRepository.findVigente.mockResolvedValue(null);
    asignacionRepository.createAsignacion.mockImplementation(async (_tx, data) => ({
      id_asignacion: 99,
      ...data,
    }));
  });

  test("falla si la solicitud no existe", async () => {
    asignacionRepository.lockSolicitud.mockResolvedValue(false);

    await expect(asignacionService.assignSolicitud(datos)).rejects.toThrow(
      SolicitudNotFoundError
    );
    expect(asignacionRepository.lockSolicitud).toHaveBeenCalledWith(tx, 10);
    expect(asignacionRepository.findFuncionarioActivo).not.toHaveBeenCalled();
  });

  test("falla si el asignado no es un funcionario activo", async () => {
    asignacionRepository.findFuncionarioActivo.mockResolvedValue(null);

    await expect(asignacionService.assignSolicitud(datos)).rejects.toThrow(
      FuncionarioInvalidoError
    );
    expect(asignacionRepository.findFuncionarioActivo).toHaveBeenCalledWith(tx, 2);
    expect(asignacionRepository.createAsignacion).not.toHaveBeenCalled();
  });

  test("no cambia nada si ya esta asignada a ese funcionario", async () => {
    const vigente = { id_asignacion: 5, id_asignado: 2 };
    asignacionRepository.findVigente.mockResolvedValue(vigente);

    const result = await asignacionService.assignSolicitud(datos);

    expect(result).toEqual({ asignacion: vigente, created: false });
    expect(asignacionRepository.closeVigentes).not.toHaveBeenCalled();
    expect(asignacionRepository.createAsignacion).not.toHaveBeenCalled();
  });

  test("crea la asignacion si la solicitud no estaba asignada", async () => {
    const result = await asignacionService.assignSolicitud(datos);

    expect(result.created).toBe(true);
    expect(result.asignacion).toMatchObject({
      id_asignacion: 99,
      id_solicitud: 10,
      id_asignado: 2,
      id_asignador: 1,
      fecha_asignacion: expect.any(Date),
    });
  });

  test("al reasignar cierra la asignacion anterior con la misma fecha que la nueva", async () => {
    asignacionRepository.findVigente.mockResolvedValue({ id_asignacion: 5, id_asignado: 3 });

    const result = await asignacionService.assignSolicitud(datos);

    expect(result.created).toBe(true);
    const [, idSolicitud, fechaCierre] = asignacionRepository.closeVigentes.mock.calls[0];
    expect(idSolicitud).toBe(10);
    expect(fechaCierre).toBe(result.asignacion.fecha_asignacion);
  });
});
