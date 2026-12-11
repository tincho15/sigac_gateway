jest.mock("../../src/config/prisma", () => require("../helpers/prisma.mock").createPrismaMock());

const prisma = require("../../src/config/prisma");
const { createPrismaMock, prismaError } = require("../helpers/prisma.mock");
const solicitudRepository = require("../../src/repositories/solicitud.repository");
const { ExpedienteInconsistenteError } = require("../../src/errors/solicitud.errors");

describe("solicitud.repository", () => {
  let tx;

  beforeEach(() => {
    tx = createPrismaMock();
  });

  describe("buildFiltrosWhere", () => {
    test("sin filtros no restringe nada", () => {
      expect(solicitudRepository.buildFiltrosWhere()).toEqual({});
    });

    test("combina todos los filtros, con los del expediente sobre un mismo expediente", () => {
      const desde = new Date("2026-01-01");
      const hastaExclusivo = new Date("2026-02-01");

      expect(
        solicitudRepository.buildFiltrosWhere({
          id_solicitud: 7,
          estados: [1, 2],
          desde,
          hastaExclusivo,
          id_juzgado: 3,
          iue: "2-1/2024",
          nro_archivo: "1/2020",
        })
      ).toEqual({
        id_solicitud: 7,
        id_estado: { in: [1, 2] },
        fecha_inicio: { gte: desde, lt: hastaExclusivo },
        solicitudesExpedientes: {
          some: {
            expediente: {
              id_juzgado: 3,
              iue: "2-1/2024",
              nro_archivo: { equals: "1/2020", mode: "insensitive" },
            },
          },
        },
      });
    });

    test.each([
      [{ desde: new Date(0) }, { gte: new Date(0) }],
      [{ hastaExclusivo: new Date(0) }, { lt: new Date(0) }],
    ])("un rango con un solo extremo queda abierto del otro lado", (filtros, fecha_inicio) => {
      expect(solicitudRepository.buildFiltrosWhere(filtros)).toEqual({ fecha_inicio });
    });
  });

  describe("findAll", () => {
    beforeEach(() => {
      prisma.solicitud.findMany.mockResolvedValue([{ id_solicitud: 1 }]);
      prisma.solicitud.count.mockResolvedValue(21);
    });

    test("pagina y devuelve el total", async () => {
      const result = await solicitudRepository.findAll({ page: 3, limit: 10, filtros: {} });

      expect(prisma.solicitud.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: {}, skip: 20, take: 10 })
      );
      expect(prisma.solicitud.count).toHaveBeenCalledWith({ where: {} });
      expect(result).toEqual({ solicitudes: [{ id_solicitud: 1 }], total: 21 });
    });

    test("con id_asignado agrega la asignacion vigente a los filtros", async () => {
      await solicitudRepository.findAll({
        id_asignado: 2,
        page: 1,
        limit: 10,
        filtros: { id_solicitud: 7 },
      });

      expect(prisma.solicitud.count).toHaveBeenCalledWith({
        where: {
          id_solicitud: 7,
          asignaciones: { some: { id_asignado: 2, fecha_fin: null } },
        },
      });
    });
  });

  describe("countByEstado", () => {
    beforeEach(() => {
      prisma.estado.findMany.mockResolvedValue([{ id_estado: 1 }]);
      prisma.solicitud.groupBy.mockResolvedValue([]);
    });

    test("cuenta dentro del rango y devuelve el catalogo de estados", async () => {
      const desde = new Date("2026-01-01");
      const hastaExclusivo = new Date("2026-02-01");

      const result = await solicitudRepository.countByEstado({ desde, hastaExclusivo });

      expect(prisma.solicitud.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { fecha_inicio: { gte: desde, lt: hastaExclusivo } } })
      );
      expect(result).toEqual({ estados: [{ id_estado: 1 }], conteos: [] });
    });

    test("sin fechas no limita el rango", async () => {
      await solicitudRepository.countByEstado({ desde: null, hastaExclusivo: null });

      expect(prisma.solicitud.groupBy.mock.calls[0][0].where).toEqual({ fecha_inicio: {} });
    });
  });

  test("runInTransaction ejecuta la funcion en una transaccion", async () => {
    const fn = jest.fn();
    prisma.$transaction.mockResolvedValue("ok");

    await expect(solicitudRepository.runInTransaction(fn)).resolves.toBe("ok");
    expect(prisma.$transaction).toHaveBeenCalledWith(fn);
  });

  describe("consultas dentro de la transaccion", () => {
    test.each([
      ["findTipoById", "tipoSolicitud", "findUnique", [1], { where: { id_tipo: 1 } }],
      ["findEstadoByNombre", "estado", "findUnique", ["Pendiente"], { where: { nombre: "Pendiente" } }],
      ["findEstadoById", "estado", "findUnique", [2], { where: { id_estado: 2 } }],
      [
        "findExpedientesByIds",
        "expediente",
        "findMany",
        [[1, 2]],
        { where: { id_expediente: { in: [1, 2] } } },
      ],
      [
        "findExpedientesByIues",
        "expediente",
        "findMany",
        [["2-1/2024"]],
        { where: { iue: { in: ["2-1/2024"] } } },
      ],
    ])("%s", async (funcion, modelo, metodo, args, esperado) => {
      tx[modelo][metodo].mockResolvedValue("resultado");

      await expect(solicitudRepository[funcion](tx, ...args)).resolves.toBe("resultado");
      expect(tx[modelo][metodo]).toHaveBeenCalledWith(esperado);
    });

    test.each([
      ["findSolicitudParaEdicion", "solicitud", "findUnique", { id_solicitud: 1 }],
      ["findSolicitudById", "solicitud", "findUnique", { id_solicitud: 1 }],
      ["findAsignadoVigente", "asignacion", "findFirst", { id_solicitud: 1, fecha_fin: null }],
    ])("%s", async (funcion, modelo, metodo, where) => {
      tx[modelo][metodo].mockResolvedValue("resultado");

      await expect(solicitudRepository[funcion](tx, 1)).resolves.toBe("resultado");
      expect(tx[modelo][metodo]).toHaveBeenCalledWith(expect.objectContaining({ where }));
    });

    test("findJuzgadoIds devuelve solo los ids encontrados", async () => {
      tx.juzgado.findMany.mockResolvedValue([{ id_juzgado: 1 }, { id_juzgado: 3 }]);

      await expect(solicitudRepository.findJuzgadoIds(tx, [1, 2, 3])).resolves.toEqual([1, 3]);
      expect(tx.juzgado.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_juzgado: { in: [1, 2, 3] } } })
      );
    });

    test("findExpedientesParaEdicion incluye el juzgado de la ubicacion", async () => {
      await solicitudRepository.findExpedientesParaEdicion(tx, [5]);

      expect(tx.expediente.findMany).toHaveBeenCalledWith({
        where: { id_expediente: { in: [5] } },
        include: { ubicacion: { select: { id_juzgado: true } } },
      });
    });
  });

  describe("createExpediente", () => {
    test("registra el expediente", async () => {
      tx.expediente.create.mockResolvedValue({ id_expediente: 1 });

      await expect(solicitudRepository.createExpediente(tx, { iue: "2-1/2024" })).resolves.toEqual({
        id_expediente: 1,
      });
      expect(tx.expediente.create).toHaveBeenCalledWith({ data: { iue: "2-1/2024" } });
    });

    test("un IUE registrado en simultaneo es una inconsistencia", async () => {
      tx.expediente.create.mockRejectedValue(prismaError("P2002"));

      await expect(
        solicitudRepository.createExpediente(tx, { iue: "2-1/2024" })
      ).rejects.toThrow(ExpedienteInconsistenteError);
    });

    test("propaga otros errores", async () => {
      tx.expediente.create.mockRejectedValue(new Error("db"));

      await expect(solicitudRepository.createExpediente(tx, {})).rejects.toThrow("db");
    });
  });

  describe("updateExpediente", () => {
    test("actualiza los datos del expediente", async () => {
      await solicitudRepository.updateExpediente(tx, 5, { ficha: "F-1" });

      expect(tx.expediente.update).toHaveBeenCalledWith({
        where: { id_expediente: 5 },
        data: { ficha: "F-1" },
      });
    });

    test("un IUE de otro expediente es una inconsistencia", async () => {
      tx.expediente.update.mockRejectedValue(prismaError("P2002"));

      await expect(
        solicitudRepository.updateExpediente(tx, 5, { iue: "2-1/2024" })
      ).rejects.toThrow("El IUE 2-1/2024 ya pertenece a otro expediente");
    });

    test("propaga otros errores", async () => {
      tx.expediente.update.mockRejectedValue(new Error("db"));

      await expect(solicitudRepository.updateExpediente(tx, 5, {})).rejects.toThrow("db");
    });
  });

  test("updateSolicitud actualiza los datos indicados", async () => {
    await solicitudRepository.updateSolicitud(tx, 1, { origen: "x" });

    expect(tx.solicitud.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id_solicitud: 1 }, data: { origen: "x" } })
    );
  });

  test("replaceExpedientes desvincula los que no estan y actualiza o vincula el resto", async () => {
    await solicitudRepository.replaceExpedientes(tx, 1, [
      { id_expediente: 5, observaciones: "obs" },
      { id_expediente: 6, observaciones: null },
    ]);

    expect(tx.solicitudExpediente.deleteMany).toHaveBeenCalledWith({
      where: { id_solicitud: 1, id_expediente: { notIn: [5, 6] } },
    });
    expect(tx.solicitudExpediente.upsert).toHaveBeenCalledTimes(2);
    expect(tx.solicitudExpediente.upsert).toHaveBeenCalledWith({
      where: { id_solicitud_id_expediente: { id_solicitud: 1, id_expediente: 5 } },
      update: { observaciones: "obs" },
      create: { id_solicitud: 1, id_expediente: 5, observaciones: "obs" },
    });
  });

  test("updateEstado guarda el estado y fecha_fin", async () => {
    const fecha_fin = new Date();

    await solicitudRepository.updateEstado(tx, 1, { id_estado: 3, fecha_fin });

    expect(tx.solicitud.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id_solicitud: 1 }, data: { id_estado: 3, fecha_fin } })
    );
  });

  test("createSolicitud crea la solicitud con el vinculo a cada expediente", async () => {
    tx.solicitud.create.mockResolvedValue({ id_solicitud: 9 });

    await expect(
      solicitudRepository.createSolicitud(tx, {
        origen: "Juzgado",
        id_tipo: 1,
        expedientes: [{ id_expediente: 5, observaciones: null, extra: "no va" }],
      })
    ).resolves.toEqual({ id_solicitud: 9 });

    expect(tx.solicitud.create.mock.calls[0][0].data).toEqual({
      origen: "Juzgado",
      id_tipo: 1,
      solicitudesExpedientes: { create: [{ id_expediente: 5, observaciones: null }] },
    });
  });

  test.each(["findDetalleById", "findParaTestigos"])(
    "%s busca la solicitud por id sin exponer contraseñas",
    async (funcion) => {
      prisma.solicitud.findUnique.mockResolvedValue({ id_solicitud: 1 });

      await expect(solicitudRepository[funcion](1)).resolves.toEqual({ id_solicitud: 1 });

      const [args] = prisma.solicitud.findUnique.mock.calls[0];
      expect(args.where).toEqual({ id_solicitud: 1 });
      expect(JSON.stringify(args.select)).not.toMatch(/password|totp/);
    }
  );

  describe("findUbicacionesPorJuzgadoYAnio", () => {
    test("sin pares no consulta la base", async () => {
      await expect(solicitudRepository.findUbicacionesPorJuzgadoYAnio([])).resolves.toEqual([]);
      expect(prisma.ubicacion.findMany).not.toHaveBeenCalled();
    });

    test("busca las ubicaciones de cada juzgado y año", async () => {
      prisma.ubicacion.findMany.mockResolvedValue([{ id_ubicacion: 1 }]);

      await expect(
        solicitudRepository.findUbicacionesPorJuzgadoYAnio([{ id_juzgado: 1, anio: 2016 }])
      ).resolves.toEqual([{ id_ubicacion: 1 }]);
      expect(prisma.ubicacion.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { OR: [{ id_juzgado: 1, anio: 2016 }] } })
      );
    });
  });
});
