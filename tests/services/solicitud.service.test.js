jest.mock("../../src/repositories/solicitud.repository");
jest.mock("../../src/repositories/expediente.repository");
jest.mock("../../src/repositories/historial.repository");

const solicitudRepository = require("../../src/repositories/solicitud.repository");
const expedienteRepository = require("../../src/repositories/expediente.repository");
const historialRepository = require("../../src/repositories/historial.repository");
const solicitudService = require("../../src/services/solicitud.service");
const {
  TipoSolicitudNotFoundError,
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
  EstadoNotFoundError,
  SolicitudNotFoundError,
  SolicitudNoAsignadaError,
  SolicitudCerradaError,
  ExpedienteInvalidoError,
  EstadoInvalidoError,
  SolicitudAccessDeniedError,
  SolicitudNoEnProcesoError,
} = require("../../src/errors/solicitud.errors");

const tx = { tx: true };
const admin = { id_usuario: 1, nombre: "Admin", rol: { nombre: "Administrador" } };
const funcionario = { id_usuario: 2, nombre: "Func", rol: { nombre: "Funcionario" } };

describe("solicitud.service", () => {
  beforeEach(() => {
    solicitudRepository.runInTransaction.mockImplementation((fn) => fn(tx));
  });

  describe("listSolicitudes", () => {
    const fila = {
      id_solicitud: 1,
      fecha_inicio: new Date("2026-01-01"),
      fecha_fin: null,
      origen: "Juzgado",
      tipo: { id_tipo: 1 },
      estado: { id_estado: 1 },
      asignaciones: [],
      _count: { solicitudesExpedientes: 3 },
    };

    test("el administrador ve todas y se paginan con los valores por defecto", async () => {
      solicitudRepository.findAll.mockResolvedValue({ solicitudes: [fila], total: 21 });

      const result = await solicitudService.listSolicitudes(admin);

      expect(solicitudRepository.findAll).toHaveBeenCalledWith({ page: 1, limit: 10, filtros: {} });
      expect(result).toEqual({
        total: 21,
        page: 1,
        limit: 10,
        totalPages: 3,
        solicitudes: [
          {
            id_solicitud: 1,
            fecha_inicio: fila.fecha_inicio,
            fecha_fin: null,
            origen: "Juzgado",
            tipo: { id_tipo: 1 },
            estado: { id_estado: 1 },
            cantidad_expedientes: 3,
            asignado: null,
          },
        ],
      });
    });

    test("otro rol ve solo las que tiene asignadas, con los filtros indicados", async () => {
      solicitudRepository.findAll.mockResolvedValue({ solicitudes: [], total: 0 });
      const filtros = { id_estado: 2 };

      const result = await solicitudService.listSolicitudes(funcionario, 2, 5, filtros);

      expect(solicitudRepository.findAll).toHaveBeenCalledWith({
        id_asignado: 2,
        page: 2,
        limit: 5,
        filtros,
      });
      expect(result.totalPages).toBe(0);
    });
  });

  describe("createSolicitud", () => {
    const data = {
      id_tipo: 1,
      origen: "Juzgado",
      observaciones: null,
      expedientes: [{ id_expediente: 5, observaciones: null }],
    };

    test("falla si el tipo no existe", async () => {
      solicitudRepository.findTipoById.mockResolvedValue(null);

      await expect(solicitudService.createSolicitud(data, 1)).rejects.toThrow(
        TipoSolicitudNotFoundError
      );
      expect(solicitudRepository.createSolicitud).not.toHaveBeenCalled();
    });

    test("falla si no esta precargado el estado Pendiente", async () => {
      solicitudRepository.findTipoById.mockResolvedValue({ id_tipo: 1 });
      solicitudRepository.findEstadoByNombre.mockResolvedValue(null);

      await expect(solicitudService.createSolicitud(data, 1)).rejects.toThrow(
        new EstadoNotFoundError("Pendiente")
      );
    });

    test("registra la solicitud Pendiente con los expedientes resueltos", async () => {
      solicitudRepository.findTipoById.mockResolvedValue({ id_tipo: 1 });
      solicitudRepository.findEstadoByNombre.mockResolvedValue({ id_estado: 4 });
      expedienteRepository.findExpedientesByIds.mockResolvedValue([{ id_expediente: 5 }]);
      solicitudRepository.createSolicitud.mockResolvedValue({ id_solicitud: 9 });

      const result = await solicitudService.createSolicitud(data, 3);

      expect(solicitudRepository.findTipoById).toHaveBeenCalledWith(tx, 1);
      expect(solicitudRepository.findEstadoByNombre).toHaveBeenCalledWith(tx, "Pendiente");
      expect(expedienteRepository.findExpedientesByIds).toHaveBeenCalledWith(tx, [5]);
      expect(solicitudRepository.createSolicitud).toHaveBeenCalledWith(tx, {
        origen: "Juzgado",
        observaciones: null,
        id_usuario: 3,
        id_tipo: 1,
        id_estado: 4,
        expedientes: [{ id_expediente: 5, observaciones: null }],
      });
      expect(result).toEqual({ id_solicitud: 9 });
    });

    test("guarda el documento del que se leyeron los datos", async () => {
      solicitudRepository.findTipoById.mockResolvedValue({ id_tipo: 1 });
      solicitudRepository.findEstadoByNombre.mockResolvedValue({ id_estado: 4 });
      expedienteRepository.findExpedientesByIds.mockResolvedValue([{ id_expediente: 5 }]);
      solicitudRepository.createSolicitud.mockResolvedValue({ id_solicitud: 9 });
      const documento = { tipo_documento: "Oficio" };

      await solicitudService.createSolicitud({ ...data, documento }, 3);

      expect(solicitudRepository.createSolicitud.mock.calls[0][1].documento).toBe(documento);
    });

    test("registra la creacion en el historial con el usuario que la creo", async () => {
      solicitudRepository.findTipoById.mockResolvedValue({ id_tipo: 1 });
      solicitudRepository.findEstadoByNombre.mockResolvedValue({ id_estado: 4, nombre: "Pendiente" });
      expedienteRepository.findExpedientesByIds.mockResolvedValue([{ id_expediente: 5 }]);
      solicitudRepository.createSolicitud.mockResolvedValue({ id_solicitud: 9 });

      await solicitudService.createSolicitud(data, 3);

      expect(historialRepository.createHistorial).toHaveBeenCalledWith(tx, {
        id_solicitud: 9,
        id_usuario: 3,
        accion: "Creación",
        detalle: "Solicitud creada en estado Pendiente con 1 expediente",
      });
    });

    test("no registra la creacion si falla", async () => {
      solicitudRepository.findTipoById.mockResolvedValue(null);

      await expect(solicitudService.createSolicitud(data, 1)).rejects.toThrow(
        TipoSolicitudNotFoundError
      );
      expect(historialRepository.createHistorial).not.toHaveBeenCalled();
    });
  });

  describe("createSolicitud: resolucion de expedientes", () => {
    const conDatos = (datos, observaciones = null) => ({
      datos: { iue: null, ficha: null, nro_archivo: null, id_juzgado: 1, ...datos },
      observaciones,
    });
    const registrado = (id_expediente, datos = {}) => ({
      id_expediente,
      iue: null,
      ficha: null,
      nro_archivo: null,
      id_juzgado: 1,
      ...datos,
    });
    const crear = (expedientes) =>
      solicitudService.createSolicitud({ id_tipo: 1, origen: "x", expedientes }, 1);

    beforeEach(() => {
      solicitudRepository.findTipoById.mockResolvedValue({ id_tipo: 1 });
      solicitudRepository.findEstadoByNombre.mockResolvedValue({ id_estado: 1 });
      expedienteRepository.findJuzgadoIds.mockImplementation(async (_tx, ids) => ids);
      expedienteRepository.findExpedientesByIues.mockResolvedValue([]);
      expedienteRepository.createExpediente.mockResolvedValue({ id_expediente: 100 });
      solicitudRepository.createSolicitud.mockResolvedValue({ id_solicitud: 9 });
    });

    const expedientesCreados = () =>
      solicitudRepository.createSolicitud.mock.calls[0][1].expedientes;

    test("falla si un expediente referenciado por id no existe", async () => {
      expedienteRepository.findExpedientesByIds.mockResolvedValue([registrado(1)]);

      await expect(
        crear([{ id_expediente: 1 }, { id_expediente: 2 }])
      ).rejects.toThrow(new ExpedienteNotFoundError([2]));
      expect(expedienteRepository.findExpedientesByIds).toHaveBeenCalledWith(tx, [1, 2]);
      expect(solicitudRepository.createSolicitud).not.toHaveBeenCalled();
    });

    test("falla si el juzgado de un expediente no existe", async () => {
      expedienteRepository.findJuzgadoIds.mockResolvedValue([1]);

      await expect(
        crear([
          conDatos({ iue: "2-1/2024" }),
          conDatos({ iue: "2-2/2024", id_juzgado: 7 }),
          conDatos({ iue: "2-3/2024", id_juzgado: 7 }),
        ])
      ).rejects.toThrow(new JuzgadoNotFoundError([7]));
      expect(expedienteRepository.findJuzgadoIds).toHaveBeenCalledWith(tx, [1, 7]);
    });

    test("reutiliza el registrado con el mismo IUE si los datos coinciden y registra los nuevos", async () => {
      expedienteRepository.findExpedientesByIues.mockResolvedValue([
        registrado(10, { iue: "2-1/2024", ficha: "F-1" }),
      ]);

      await crear([conDatos({ iue: "2-1/2024", nro_archivo: "1/2020" }, "obs"), conDatos({ ficha: "F-2" })]);

      expect(expedienteRepository.findExpedientesByIues).toHaveBeenCalledWith(tx, ["2-1/2024"]);
      expect(expedienteRepository.createExpediente).toHaveBeenCalledTimes(1);
      expect(expedienteRepository.createExpediente).toHaveBeenCalledWith(
        tx,
        conDatos({ ficha: "F-2" }).datos
      );
      expect(expedientesCreados()).toEqual([
        { id_expediente: 10, observaciones: "obs" },
        { id_expediente: 100, observaciones: null },
      ]);
    });

    test("falla si el expediente con ese IUE esta registrado con otros datos", async () => {
      expedienteRepository.findExpedientesByIues.mockResolvedValue([
        registrado(10, {
          iue: "2-1/2024",
          nro_archivo: "1/2020",
          juzgado: { numero: 1, nombre: "Civil 1" },
        }),
      ]);

      await expect(
        crear([conDatos({ iue: "2-1/2024", nro_archivo: "2/2020", id_juzgado: 3 })])
      ).rejects.toThrow(
        new ExpedienteInconsistenteError(
          'expedientes[0]: el expediente con IUE 2-1/2024 ya está registrado en otro juzgado: Civil 1 (Nº 1); ' +
            'y con el número de archivo "1/2020", no "2/2020". ' +
            "Verifique el IUE, el juzgado elegido y el número de archivo."
        )
      );
    });

    test("falla si el mismo expediente se indica por id y por IUE", async () => {
      expedienteRepository.findExpedientesByIds.mockResolvedValue([registrado(10)]);
      expedienteRepository.findExpedientesByIues.mockResolvedValue([
        registrado(10, { iue: "2-1/2024" }),
      ]);

      await expect(
        crear([{ id_expediente: 10 }, conDatos({ iue: "2-1/2024" })])
      ).rejects.toThrow(
        new ExpedienteInconsistenteError(
          "expedientes[1] y expedientes[0] corresponden al mismo expediente"
        )
      );
    });
  });

  describe("updateEstado", () => {
    beforeEach(() => {
      solicitudRepository.findSolicitudById.mockResolvedValue({
        id_solicitud: 1,
        estado: { id_estado: 1, nombre: "Pendiente" },
      });
      solicitudRepository.updateEstado.mockImplementation(async (_tx, id, data) => ({
        id_solicitud: id,
        ...data,
      }));
    });

    test("falla si la solicitud no existe", async () => {
      solicitudRepository.findSolicitudById.mockResolvedValue(null);

      await expect(
        solicitudService.updateEstado({ id_solicitud: 1, id_estado: 2, user: admin })
      ).rejects.toThrow(SolicitudNotFoundError);
    });

    test.each([
      ["no esta asignada", null],
      ["esta asignada a otro", { id_asignado: 99 }],
    ])("otro rol no puede cambiarla si %s", async (_, asignado) => {
      solicitudRepository.findAsignadoVigente.mockResolvedValue(asignado);

      await expect(
        solicitudService.updateEstado({ id_solicitud: 1, id_estado: 2, user: funcionario })
      ).rejects.toThrow(SolicitudNoAsignadaError);
      expect(solicitudRepository.updateEstado).not.toHaveBeenCalled();
    });

    test("falla si el estado no existe", async () => {
      solicitudRepository.findEstadoById.mockResolvedValue(null);

      await expect(
        solicitudService.updateEstado({ id_solicitud: 1, id_estado: 99, user: admin })
      ).rejects.toThrow(EstadoInvalidoError);
      expect(solicitudRepository.findAsignadoVigente).not.toHaveBeenCalled();
    });

    test("el asignado puede pasarla a un estado abierto, que deja fecha_fin en null", async () => {
      solicitudRepository.findAsignadoVigente.mockResolvedValue({ id_asignado: 2 });
      solicitudRepository.findEstadoById.mockResolvedValue({ id_estado: 2, nombre: "En Proceso" });

      const result = await solicitudService.updateEstado({
        id_solicitud: 1,
        id_estado: 2,
        user: funcionario,
      });

      expect(solicitudRepository.updateEstado).toHaveBeenCalledWith(tx, 1, {
        id_estado: 2,
        fecha_fin: null,
      });
      expect(result).toEqual({ solicitud: { id_solicitud: 1, id_estado: 2, fecha_fin: null } });
    });

    test.each(["Finalizada", "Cancelada"])("pasar a %s registra fecha_fin", async (nombre) => {
      solicitudRepository.findEstadoById.mockResolvedValue({ id_estado: 3, nombre });

      const { solicitud } = await solicitudService.updateEstado({
        id_solicitud: 1,
        id_estado: 3,
        user: admin,
      });

      expect(solicitud.fecha_fin).toBeInstanceOf(Date);
    });

    test("registra el cambio de estado en el historial con el usuario que lo hizo", async () => {
      solicitudRepository.findAsignadoVigente.mockResolvedValue({ id_asignado: 2 });
      solicitudRepository.findEstadoById.mockResolvedValue({ id_estado: 2, nombre: "En Proceso" });

      await solicitudService.updateEstado({ id_solicitud: 1, id_estado: 2, user: funcionario });

      expect(historialRepository.createHistorial).toHaveBeenCalledWith(tx, {
        id_solicitud: 1,
        id_usuario: 2,
        accion: "Cambio de estado",
        detalle: "Pendiente → En Proceso",
      });
    });

    test("pasar al mismo estado no se registra en el historial", async () => {
      solicitudRepository.findEstadoById.mockResolvedValue({ id_estado: 1, nombre: "Pendiente" });

      await solicitudService.updateEstado({ id_solicitud: 1, id_estado: 1, user: admin });

      expect(solicitudRepository.updateEstado).toHaveBeenCalled();
      expect(historialRepository.createHistorial).not.toHaveBeenCalled();
    });

    test("no registra nada en el historial si el estado no existe", async () => {
      solicitudRepository.findEstadoById.mockResolvedValue(null);

      await expect(
        solicitudService.updateEstado({ id_solicitud: 1, id_estado: 99, user: admin })
      ).rejects.toThrow(EstadoInvalidoError);
      expect(historialRepository.createHistorial).not.toHaveBeenCalled();
    });
  });

  describe("getSolicitudDetalle", () => {
    const detalle = {
      id_solicitud: 1,
      asignaciones: [{ asignado: { id_usuario: 2 } }],
    };

    test("falla si la solicitud no existe", async () => {
      solicitudRepository.findDetalleById.mockResolvedValue(null);

      await expect(
        solicitudService.getSolicitudDetalle({ id_solicitud: 1, user: admin })
      ).rejects.toThrow(SolicitudNotFoundError);
    });

    test("el administrador ve cualquier solicitud", async () => {
      solicitudRepository.findDetalleById.mockResolvedValue({ ...detalle, asignaciones: [] });

      await expect(
        solicitudService.getSolicitudDetalle({ id_solicitud: 1, user: admin })
      ).resolves.toEqual({ ...detalle, asignaciones: [] });
      expect(solicitudRepository.findDetalleById).toHaveBeenCalledWith(1);
    });

    test("el asignado la ve", async () => {
      solicitudRepository.findDetalleById.mockResolvedValue(detalle);

      await expect(
        solicitudService.getSolicitudDetalle({ id_solicitud: 1, user: funcionario })
      ).resolves.toBe(detalle);
    });

    test("otro usuario no la ve", async () => {
      solicitudRepository.findDetalleById.mockResolvedValue(detalle);

      await expect(
        solicitudService.getSolicitudDetalle({
          id_solicitud: 1,
          user: { ...funcionario, id_usuario: 3 },
        })
      ).rejects.toThrow(SolicitudAccessDeniedError);
    });
  });

  describe("getMetricasPorEstado", () => {
    test("cuenta por estado, incluyendo los estados sin solicitudes", async () => {
      const desde = new Date("2026-01-01T03:00:00Z");
      solicitudRepository.countByEstado.mockResolvedValue({
        estados: [
          { id_estado: 1, nombre: "Pendiente" },
          { id_estado: 2, nombre: "En Proceso" },
        ],
        conteos: [{ id_estado: 2, _count: { _all: 5 } }],
      });

      const result = await solicitudService.getMetricasPorEstado({
        desde,
        hastaExclusivo: null,
      });

      expect(solicitudRepository.countByEstado).toHaveBeenCalledWith({
        desde,
        hastaExclusivo: null,
      });
      expect(result).toEqual({
        total: 5,
        estados: [
          { id_estado: 1, nombre: "Pendiente", cantidad: 0 },
          { id_estado: 2, nombre: "En Proceso", cantidad: 5 },
        ],
      });
    });
  });

  describe("updateSolicitud", () => {
    const abierta = {
      id_solicitud: 1,
      id_tipo: 1,
      origen: "Juzgado",
      observaciones: null,
      estado: { nombre: "En Proceso" },
      asignaciones: [{ id_asignado: 2 }],
      solicitudesExpedientes: [{ id_expediente: 5, observaciones: "obs" }],
    };
    const expedienteRegistrado = (datos = {}) => ({
      id_expediente: 5,
      iue: "2-1/2024",
      ficha: null,
      nro_archivo: "1/2020",
      id_juzgado: 1,
      juzgado: { id_juzgado: 1, numero: "1", nombre: "Civil 1" },
      ubicacion: null,
      ...datos,
    });

    beforeEach(() => {
      solicitudRepository.findSolicitudParaEdicion.mockResolvedValue(abierta);
      solicitudRepository.findTipoById.mockResolvedValue({ id_tipo: 2 });
      expedienteRepository.findExpedientesParaEdicion.mockResolvedValue([expedienteRegistrado()]);
      solicitudRepository.findDetalleById.mockResolvedValue({ id_solicitud: 1, detalle: true });
      expedienteRepository.updateExpediente.mockImplementation(async (_tx, _id, cambios) =>
        expedienteRegistrado(cambios)
      );
      expedienteRepository.findJuzgadoIds.mockImplementation(async (_tx, ids) => ids);
      expedienteRepository.findExpedientesByIues.mockResolvedValue([]);
      expedienteRepository.findExpedientesByIds.mockImplementation(async (_tx, ids) =>
        ids.map((id_expediente) => ({ id_expediente }))
      );
      expedienteRepository.createExpediente.mockResolvedValue({ id_expediente: 100 });
    });

    const editar = (cambios, user = admin) =>
      solicitudService.updateSolicitud({ id_solicitud: 1, cambios, user });

    test("falla si la solicitud no existe", async () => {
      solicitudRepository.findSolicitudParaEdicion.mockResolvedValue(null);

      await expect(editar({ origen: "x" })).rejects.toThrow(SolicitudNotFoundError);
    });

    test("otro rol no puede editar una solicitud que no tiene asignada", async () => {
      await expect(
        editar({ origen: "x" }, { ...funcionario, id_usuario: 3 })
      ).rejects.toThrow(SolicitudNoAsignadaError);
    });

    test.each(["Finalizada", "Cancelada"])("no se edita una solicitud %s", async (nombre) => {
      solicitudRepository.findSolicitudParaEdicion.mockResolvedValue({
        ...abierta,
        estado: { nombre },
      });

      await expect(editar({ origen: "x" })).rejects.toThrow(SolicitudCerradaError);
    });

    test("falla si el tipo nuevo no existe", async () => {
      solicitudRepository.findTipoById.mockResolvedValue(null);

      await expect(editar({ id_tipo: 99 })).rejects.toThrow(TipoSolicitudNotFoundError);
    });

    test("el asignado actualiza los datos y se devuelve el detalle", async () => {
      const result = await editar({ origen: "Nuevo", id_tipo: 2 }, funcionario);

      expect(solicitudRepository.findTipoById).toHaveBeenCalledWith(tx, 2);
      expect(solicitudRepository.updateSolicitud).toHaveBeenCalledWith(tx, 1, {
        origen: "Nuevo",
        id_tipo: 2,
      });
      expect(solicitudRepository.replaceExpedientes).not.toHaveBeenCalled();
      expect(result).toEqual({ id_solicitud: 1, detalle: true });
    });

    test("sin cambios no actualiza nada", async () => {
      await editar({});

      expect(solicitudRepository.updateSolicitud).not.toHaveBeenCalled();
      expect(solicitudRepository.replaceExpedientes).not.toHaveBeenCalled();
    });

    test("reemplaza los expedientes sin corregir datos si ninguno trae cambios", async () => {
      const expedientes = [
        { id_expediente: 5, observaciones: "obs", cambios: {} },
        { datos: { iue: "2-2/2024", id_juzgado: 1 }, observaciones: null },
      ];

      await editar({ expedientes });

      expect(expedienteRepository.findExpedientesParaEdicion).not.toHaveBeenCalled();
      expect(expedienteRepository.createExpediente).toHaveBeenCalledWith(tx, expedientes[1].datos);
      expect(solicitudRepository.replaceExpedientes).toHaveBeenCalledWith(tx, 1, [
        { id_expediente: 5, observaciones: "obs" },
        { id_expediente: 100, observaciones: null },
      ]);
      expect(solicitudRepository.updateSolicitud).not.toHaveBeenCalled();
    });

    test("corrige los datos de los expedientes y despues los reemplaza", async () => {
      await editar({
        expedientes: [
          { id_expediente: 5, observaciones: null, cambios: { ficha: "F-1", id_juzgado: 1 } },
        ],
      });

      expect(expedienteRepository.findExpedientesParaEdicion).toHaveBeenCalledWith(tx, [5]);
      expect(expedienteRepository.findJuzgadoIds).toHaveBeenCalledWith(tx, [1]);
      expect(expedienteRepository.updateExpediente).toHaveBeenCalledWith(tx, 5, {
        ficha: "F-1",
        id_juzgado: 1,
      });
      expect(solicitudRepository.replaceExpedientes).toHaveBeenCalledWith(tx, 1, [
        { id_expediente: 5, observaciones: null },
      ]);
    });

    test("falla si un expediente a corregir no existe", async () => {
      expedienteRepository.findExpedientesParaEdicion.mockResolvedValue([]);

      await expect(
        editar({ expedientes: [{ id_expediente: 5, cambios: { ficha: "F-1" } }] })
      ).rejects.toThrow(new ExpedienteNotFoundError([5]));
      expect(expedienteRepository.findJuzgadoIds).not.toHaveBeenCalled();
    });

    test("falla si el juzgado nuevo no existe", async () => {
      expedienteRepository.findJuzgadoIds.mockResolvedValue([]);

      await expect(
        editar({ expedientes: [{ id_expediente: 5, cambios: { id_juzgado: 8 } }] })
      ).rejects.toThrow(new JuzgadoNotFoundError([8]));
      expect(expedienteRepository.updateExpediente).not.toHaveBeenCalled();
    });

    test("falla si el expediente queda sin identificadores", async () => {
      await expect(
        editar({ expedientes: [{ id_expediente: 5, cambios: { iue: null, nro_archivo: null } }] })
      ).rejects.toThrow(
        new ExpedienteInvalidoError(
          "expedientes[0] debe conservar al menos uno de: iue, ficha, nro_archivo"
        )
      );
    });

    test("falla si cambia de juzgado un expediente con ubicacion en otro", async () => {
      expedienteRepository.findExpedientesParaEdicion.mockResolvedValue([
        expedienteRegistrado({ ubicacion: { id_juzgado: 1 } }),
      ]);

      await expect(
        editar({ expedientes: [{ id_expediente: 5, cambios: { id_juzgado: 2 } }] })
      ).rejects.toThrow(ExpedienteInconsistenteError);
    });

    test("permite cambiar datos si la ubicacion es del mismo juzgado", async () => {
      expedienteRepository.findExpedientesParaEdicion.mockResolvedValue([
        expedienteRegistrado({ ubicacion: { id_juzgado: 1 } }),
      ]);

      await editar({ expedientes: [{ id_expediente: 5, cambios: { ficha: "F-1" } }] });

      expect(expedienteRepository.updateExpediente).toHaveBeenCalled();
    });

    test("falla si el IUE nuevo pertenece a otro expediente", async () => {
      expedienteRepository.findExpedientesByIues.mockResolvedValue([{ id_expediente: 6 }]);

      await expect(
        editar({ expedientes: [{ id_expediente: 5, cambios: { iue: "2-9/2024" } }] })
      ).rejects.toThrow(
        "expedientes[0]: el IUE 2-9/2024 ya pertenece a otro expediente"
      );
      expect(expedienteRepository.findExpedientesByIues).toHaveBeenCalledWith(tx, ["2-9/2024"]);
    });

    test("acepta un IUE nuevo que no esta registrado", async () => {
      await editar({ expedientes: [{ id_expediente: 5, cambios: { iue: "2-9/2024" } }] });

      expect(expedienteRepository.updateExpediente).toHaveBeenCalledWith(tx, 5, {
        iue: "2-9/2024",
      });
    });

    test("no busca el IUE si no cambia", async () => {
      await editar({ expedientes: [{ id_expediente: 5, cambios: { iue: "2-1/2024" } }] });

      expect(expedienteRepository.findExpedientesByIues).not.toHaveBeenCalled();
      expect(expedienteRepository.updateExpediente).toHaveBeenCalled();
    });

    describe("historial", () => {
      const detalleRegistrado = () => historialRepository.createHistorial.mock.calls[0][1];

      test("registra los campos que cambiaron, con el usuario que edito", async () => {
        await editar({ origen: "Nuevo", id_tipo: 2 }, funcionario);

        expect(historialRepository.createHistorial).toHaveBeenCalledWith(tx, {
          id_solicitud: 1,
          id_usuario: 2,
          accion: "Modificación",
          detalle: "Se modificó: tipo y origen",
        });
      });

      test("un campo enviado con su mismo valor no cuenta como cambio", async () => {
        await editar({ origen: "Juzgado", observaciones: "Nueva" });

        expect(detalleRegistrado().detalle).toBe("Se modificó: observaciones");
      });

      test("guardar con los mismos valores no se registra", async () => {
        await editar({ origen: "Juzgado", id_tipo: 1, observaciones: null });

        expect(historialRepository.createHistorial).not.toHaveBeenCalled();
      });

      test("la misma lista de expedientes, con las mismas observaciones, no se registra", async () => {
        await editar({ expedientes: [{ id_expediente: 5, observaciones: "obs", cambios: {} }] });

        expect(solicitudRepository.replaceExpedientes).toHaveBeenCalled();
        expect(historialRepository.createHistorial).not.toHaveBeenCalled();
      });

      test.each([
        ["cambia la observacion de un expediente", [{ id_expediente: 5, observaciones: "otra" }]],
        [
          "se agrega un expediente",
          [
            { id_expediente: 5, observaciones: "obs" },
            { datos: { iue: "2-2/2024", id_juzgado: 1 }, observaciones: null },
          ],
        ],
        ["se cambia un expediente por otro", [{ id_expediente: 6, observaciones: null }]],
      ])("registra expedientes si %s", async (_, expedientes) => {
        await editar({ expedientes });

        expect(detalleRegistrado().detalle).toBe("Se modificó: expedientes");
      });

      test("registra expedientes si se corrige un dato de un expediente", async () => {
        await editar({
          expedientes: [{ id_expediente: 5, observaciones: "obs", cambios: { ficha: "F-1" } }],
        });

        expect(detalleRegistrado().detalle).toBe("Se modificó: expedientes");
        expect(historialRepository.createHistorialExpediente).toHaveBeenCalledWith(tx, {
          id_expediente: 5,
          id_usuario: 1,
          accion: "Modificación",
          detalle: "ficha: (vacío) → F-1",
        });
      });

      test("corregir un dato con su mismo valor no cuenta como cambio", async () => {
        await editar({
          expedientes: [{ id_expediente: 5, observaciones: "obs", cambios: { iue: "2-1/2024" } }],
        });

        expect(historialRepository.createHistorial).not.toHaveBeenCalled();
        expect(historialRepository.createHistorialExpediente).not.toHaveBeenCalled();
      });

      test("lista todos los campos modificados en un orden fijo", async () => {
        await editar({
          expedientes: [{ id_expediente: 5, observaciones: "otra" }],
          observaciones: "o",
          origen: "x",
          id_tipo: 2,
        });

        expect(detalleRegistrado().detalle).toBe(
          "Se modificó: tipo, origen, observaciones y expedientes"
        );
      });

      test("no registra nada si la edicion falla", async () => {
        solicitudRepository.findTipoById.mockResolvedValue(null);

        await expect(editar({ id_tipo: 99 })).rejects.toThrow(TipoSolicitudNotFoundError);
        expect(historialRepository.createHistorial).not.toHaveBeenCalled();
      });
    });
  });

  describe("generarTestigos", () => {
    const juzgado = { id_juzgado: 1, nombre: "Civil 1" };
    const solicitudEnProceso = {
      id_solicitud: 1,
      estado: { nombre: "En Proceso" },
      asignaciones: [{ id_asignado: 2 }],
      solicitudesExpedientes: [
        { expediente: { id_expediente: 10, nro_archivo: " 1 / 2016 ", juzgado } },
        { expediente: { id_expediente: 11, nro_archivo: "2/2016", juzgado } },
        { expediente: { id_expediente: 12, nro_archivo: "sin formato", juzgado } },
        { expediente: { id_expediente: 13, nro_archivo: null, juzgado } },
        {
          expediente: {
            id_expediente: 14,
            nro_archivo: "3/2017",
            juzgado: { id_juzgado: 2, nombre: "Civil 2" },
          },
        },
      ],
    };

    test("falla si la solicitud no existe", async () => {
      solicitudRepository.findParaTestigos.mockResolvedValue(null);

      await expect(
        solicitudService.generarTestigos({ id_solicitud: 1, user: admin })
      ).rejects.toThrow(SolicitudNotFoundError);
    });

    test("otro rol no puede generarlos si no la tiene asignada", async () => {
      solicitudRepository.findParaTestigos.mockResolvedValue(solicitudEnProceso);

      await expect(
        solicitudService.generarTestigos({
          id_solicitud: 1,
          user: { ...funcionario, id_usuario: 3 },
        })
      ).rejects.toThrow(SolicitudAccessDeniedError);
    });

    test("la solicitud debe estar En Proceso", async () => {
      solicitudRepository.findParaTestigos.mockResolvedValue({
        ...solicitudEnProceso,
        estado: { nombre: "Pendiente" },
      });

      await expect(
        solicitudService.generarTestigos({ id_solicitud: 1, user: admin })
      ).rejects.toThrow(SolicitudNoEnProcesoError);
    });

    test("arma un testigo por expediente con las ubicaciones de su juzgado y año", async () => {
      solicitudRepository.findParaTestigos.mockResolvedValue(solicitudEnProceso);
      const ubicaciones = [
        { id_ubicacion: 1, id_juzgado: 1, anio: 2016 },
        { id_ubicacion: 2, id_juzgado: 1, anio: 2016 },
        { id_ubicacion: 3, id_juzgado: 2, anio: 2017 },
        { id_ubicacion: 4, id_juzgado: 2, anio: 2016 },
      ];
      solicitudRepository.findUbicacionesPorJuzgadoYAnio.mockResolvedValue(ubicaciones);

      const result = await solicitudService.generarTestigos({
        id_solicitud: 1,
        user: funcionario,
      });

      expect(solicitudRepository.findParaTestigos).toHaveBeenCalledWith(1);
      // Un par por juzgado y año, sin repetir
      expect(solicitudRepository.findUbicacionesPorJuzgadoYAnio).toHaveBeenCalledWith([
        { id_juzgado: 1, anio: 2016 },
        { id_juzgado: 2, anio: 2017 },
      ]);
      expect(result.solicitud).toBe(solicitudEnProceso);
      expect(result.generado_por).toEqual({ id_usuario: 2, nombre: "Func" });
      expect(result.fecha_generacion).toBeInstanceOf(Date);
      expect(
        result.expedientes.map(({ id_expediente, anio_archivo, ubicaciones: u }) => ({
          id_expediente,
          anio_archivo,
          ubicaciones: u.map((ubicacion) => ubicacion.id_ubicacion),
        }))
      ).toEqual([
        { id_expediente: 10, anio_archivo: 2016, ubicaciones: [1, 2] },
        { id_expediente: 11, anio_archivo: 2016, ubicaciones: [1, 2] },
        { id_expediente: 12, anio_archivo: null, ubicaciones: [] },
        { id_expediente: 13, anio_archivo: null, ubicaciones: [] },
        { id_expediente: 14, anio_archivo: 2017, ubicaciones: [3] },
      ]);
    });
  });
});
