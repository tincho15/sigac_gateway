const prisma = require("../config/prisma");
const { ExpedienteInconsistenteError } = require("../errors/solicitud.errors");

// Campos que se exponen en el listado. La asignación vigente es la que no tiene fecha_fin.
const LIST_SELECT = {
  id_solicitud: true,
  fecha_inicio: true,
  fecha_fin: true,
  origen: true,
  tipo: { select: { id_tipo: true, nombre: true } },
  estado: { select: { id_estado: true, nombre: true } },
  asignaciones: {
    where: { fecha_fin: null },
    orderBy: { fecha_asignacion: "desc" },
    take: 1,
    select: {
      asignado: { select: { id_usuario: true, nombre: true } },
    },
  },
  _count: { select: { solicitudesExpedientes: true } },
};

// Condiciones de Prisma para los filtros del listado (ver validateListSolicitudes).
// Los filtros del expediente se aplican a un mismo expediente de la solicitud.
function buildFiltrosWhere(filtros = {}) {
  const where = {};

  if (filtros.id_solicitud) {
    where.id_solicitud = filtros.id_solicitud;
  }
  if (filtros.estados) {
    where.id_estado = { in: filtros.estados };
  }
  if (filtros.desde || filtros.hastaExclusivo) {
    where.fecha_inicio = {
      ...(filtros.desde && { gte: filtros.desde }),
      ...(filtros.hastaExclusivo && { lt: filtros.hastaExclusivo }),
    };
  }

  const expediente = {};
  if (filtros.id_juzgado) {
    expediente.id_juzgado = filtros.id_juzgado;
  }
  if (filtros.iue) {
    expediente.iue = filtros.iue;
  }
  if (filtros.nro_archivo) {
    expediente.nro_archivo = { equals: filtros.nro_archivo, mode: "insensitive" };
  }
  if (Object.keys(expediente).length > 0) {
    where.solicitudesExpedientes = { some: { expediente } };
  }

  return where;
}

// Sin id_asignado devuelve todas las solicitudes. Con id_asignado, solo las que
// tienen una asignación vigente a ese usuario. Los filtros se suman a esa condición.
async function findAll({ id_asignado, page, limit, filtros } = {}) {
  const where = buildFiltrosWhere(filtros);
  if (id_asignado !== undefined) {
    where.asignaciones = { some: { id_asignado, fecha_fin: null } };
  }

  const skip = (page - 1) * limit;

  const [solicitudes, total] = await Promise.all([
    prisma.solicitud.findMany({
      where,
      select: LIST_SELECT,
      orderBy: [{ fecha_inicio: "desc" }, { id_solicitud: "desc" }],
      skip,
      take: limit,
    }),
    prisma.solicitud.count({ where }),
  ]);

  return { solicitudes, total };
}

// Cantidad de solicitudes por estado, segun su fecha de creacion (fecha_inicio)
// dentro de [desde, hastaExclusivo). Un extremo null deja el rango abierto de ese lado.
// Devuelve tambien el catalogo de estados para poder informar los que no tienen solicitudes.
async function countByEstado({ desde, hastaExclusivo }) {
  const fecha_inicio = {};
  if (desde) {
    fecha_inicio.gte = desde;
  }
  if (hastaExclusivo) {
    fecha_inicio.lt = hastaExclusivo;
  }

  const [estados, conteos] = await Promise.all([
    prisma.estado.findMany({
      select: { id_estado: true, nombre: true },
      orderBy: { id_estado: "asc" },
    }),
    prisma.solicitud.groupBy({
      by: ["id_estado"],
      where: { fecha_inicio },
      _count: { _all: true },
    }),
  ]);

  return { estados, conteos };
}

const UNIQUE_CONSTRAINT_VIOLATION = "P2002";

// Todas las funciones (salvo runInTransaction) reciben el cliente de la
// transacción en curso (tx) para que la solicitud se registre completa o no se registre.

const solicitudInclude = {
  tipo: { select: { id_tipo: true, nombre: true } },
  estado: { select: { id_estado: true, nombre: true } },
  solicitudesExpedientes: {
    orderBy: { id_expediente: "asc" },
    include: { expediente: true },
  },
  _count: { select: { asignaciones: true } },
};

async function runInTransaction(fn) {
  return prisma.$transaction(fn);
}

async function findTipoById(tx, id_tipo) {
  return tx.tipoSolicitud.findUnique({ where: { id_tipo } });
}

async function findEstadoByNombre(tx, nombre) {
  return tx.estado.findUnique({ where: { nombre } });
}

async function findJuzgadoIds(tx, ids) {
  const juzgados = await tx.juzgado.findMany({
    where: { id_juzgado: { in: ids } },
    select: { id_juzgado: true },
  });
  return juzgados.map((juzgado) => juzgado.id_juzgado);
}

async function findExpedientesByIds(tx, ids) {
  return tx.expediente.findMany({ where: { id_expediente: { in: ids } } });
}

async function findExpedientesByIues(tx, iues) {
  return tx.expediente.findMany({ where: { iue: { in: iues } } });
}

async function createExpediente(tx, datos) {
  try {
    return await tx.expediente.create({ data: datos });
  } catch (error) {
    // Otra operación registró el mismo IUE entre la consulta y la inserción.
    if (error.code === UNIQUE_CONSTRAINT_VIOLATION) {
      throw new ExpedienteInconsistenteError(
        `El expediente con IUE ${datos.iue} se registró en simultáneo por otra operación; reintente`
      );
    }
    throw error;
  }
}

// Datos para decidir si el usuario puede editar la solicitud (estado actual y
// asignacion vigente, sin fecha_fin) y para saber que cambio (historial)
async function findSolicitudParaEdicion(tx, id_solicitud) {
  return tx.solicitud.findUnique({
    where: { id_solicitud },
    select: {
      id_solicitud: true,
      id_tipo: true,
      origen: true,
      observaciones: true,
      estado: { select: { nombre: true } },
      asignaciones: {
        where: { fecha_fin: null },
        select: { id_asignado: true },
      },
      // Para saber si cambiaron los expedientes vinculados (historial)
      solicitudesExpedientes: { select: { id_expediente: true, observaciones: true } },
    },
  });
}

// Incluye el juzgado de la ubicacion para no dejar el expediente ubicado en otro juzgado
async function findExpedientesParaEdicion(tx, ids) {
  return tx.expediente.findMany({
    where: { id_expediente: { in: ids } },
    include: { ubicacion: { select: { id_juzgado: true } } },
  });
}

async function updateExpediente(tx, id_expediente, datos) {
  try {
    return await tx.expediente.update({ where: { id_expediente }, data: datos });
  } catch (error) {
    // Otra operación registró el mismo IUE entre la consulta y la actualización.
    if (error.code === UNIQUE_CONSTRAINT_VIOLATION) {
      throw new ExpedienteInconsistenteError(
        `El IUE ${datos.iue} ya pertenece a otro expediente`
      );
    }
    throw error;
  }
}

async function updateSolicitud(tx, id_solicitud, datos) {
  return tx.solicitud.update({
    where: { id_solicitud },
    data: datos,
    select: { id_solicitud: true },
  });
}

// Deja vinculados a la solicitud exactamente los expedientes indicados: desvincula
// los que no estan, actualiza las observaciones de los que siguen y vincula los nuevos.
async function replaceExpedientes(tx, id_solicitud, expedientes) {
  await tx.solicitudExpediente.deleteMany({
    where: {
      id_solicitud,
      id_expediente: { notIn: expedientes.map((item) => item.id_expediente) },
    },
  });

  for (const { id_expediente, observaciones } of expedientes) {
    await tx.solicitudExpediente.upsert({
      where: { id_solicitud_id_expediente: { id_solicitud, id_expediente } },
      update: { observaciones },
      create: { id_solicitud, id_expediente, observaciones },
    });
  }
}

// Incluye el estado actual, para registrar el cambio en el historial
async function findSolicitudById(tx, id_solicitud) {
  return tx.solicitud.findUnique({
    where: { id_solicitud },
    select: { id_solicitud: true, estado: { select: { id_estado: true, nombre: true } } },
  });
}

async function findEstadoById(tx, id_estado) {
  return tx.estado.findUnique({ where: { id_estado } });
}

// La asignación vigente es la que no tiene fecha_fin
async function findAsignadoVigente(tx, id_solicitud) {
  return tx.asignacion.findFirst({
    where: { id_solicitud, fecha_fin: null },
    orderBy: { fecha_asignacion: "desc" },
    select: { id_asignado: true },
  });
}

// El estado y fecha_fin pertenecen a la solicitud (no a cada expediente)
async function updateEstado(tx, id_solicitud, { id_estado, fecha_fin }) {
  return tx.solicitud.update({
    where: { id_solicitud },
    data: { id_estado, fecha_fin },
    select: {
      id_solicitud: true,
      fecha_fin: true,
      estado: { select: { id_estado: true, nombre: true } },
    },
  });
}

// Crea la solicitud junto con su vínculo a cada expediente (solicitud_expediente).
async function createSolicitud(tx, { expedientes, ...solicitud }) {
  return tx.solicitud.create({
    data: {
      ...solicitud,
      solicitudesExpedientes: {
        create: expedientes.map(({ id_expediente, observaciones }) => ({
          id_expediente,
          observaciones,
        })),
      },
    },
    include: solicitudInclude,
  });
}

// Datos publicos de un usuario: nunca se selecciona password ni campos de 2FA
const USUARIO_RESUMEN = {
  select: { id_usuario: true, nombre: true, email: true },
};

const UBICACION_SELECT = {
  id_ubicacion: true,
  localizacion: true,
  anio: true,
  materia: true,
  observaciones: true,
};

async function findDetalleById(id_solicitud) {
  return prisma.solicitud.findUnique({
    where: { id_solicitud },
    select: {
      id_solicitud: true,
      fecha_inicio: true,
      fecha_fin: true,
      origen: true,
      observaciones: true,
      tipo: { select: { id_tipo: true, nombre: true } },
      estado: { select: { id_estado: true, nombre: true } },
      usuario: USUARIO_RESUMEN,
      email: {
        select: {
          id_email: true,
          remitente: true,
          asunto: true,
          fecha_recepcion: true,
        },
      },
      // Solo la asignacion vigente (sin fecha de fin) define quien puede ver la solicitud
      asignaciones: {
        where: { fecha_fin: null },
        orderBy: { fecha_asignacion: "desc" },
        select: {
          id_asignacion: true,
          fecha_asignacion: true,
          asignado: USUARIO_RESUMEN,
          asignador: USUARIO_RESUMEN,
        },
      },
      solicitudesExpedientes: {
        orderBy: { id_expediente: "asc" },
        select: {
          observaciones: true,
          expediente: {
            select: {
              id_expediente: true,
              iue: true,
              ficha: true,
              nro_archivo: true,
              juzgado: {
                select: { id_juzgado: true, numero: true, nombre: true },
              },
              ubicacion: { select: UBICACION_SELECT },
            },
          },
        },
      },
      documentos: {
        orderBy: { fecha_procesamiento: "asc" },
        select: {
          id_documento: true,
          tipo_documento: true,
          datos_extraidos: true,
          confianza_ocr: true,
          fecha_procesamiento: true,
        },
      },
      historiales: {
        orderBy: { fecha: "desc" },
        select: {
          id_historial: true,
          fecha: true,
          accion: true,
          detalle: true,
          usuario: USUARIO_RESUMEN,
        },
      },
    },
  });
}

// Datos para armar los testigos: los de la solicitud, sus expedientes (con juzgado)
// y la asignacion vigente, que define quien puede generarlos
async function findParaTestigos(id_solicitud) {
  return prisma.solicitud.findUnique({
    where: { id_solicitud },
    select: {
      id_solicitud: true,
      fecha_inicio: true,
      origen: true,
      tipo: { select: { id_tipo: true, nombre: true } },
      estado: { select: { nombre: true } },
      asignaciones: {
        where: { fecha_fin: null },
        select: { id_asignado: true },
      },
      solicitudesExpedientes: {
        orderBy: { id_expediente: "asc" },
        select: {
          expediente: {
            select: {
              id_expediente: true,
              iue: true,
              ficha: true,
              nro_archivo: true,
              juzgado: {
                select: { id_juzgado: true, numero: true, nombre: true },
              },
            },
          },
        },
      },
    },
  });
}

// Ubicaciones de cada par { id_juzgado, anio }: las de ese juzgado para ese año.
// Devuelve todas juntas, con id_juzgado para poder agruparlas.
async function findUbicacionesPorJuzgadoYAnio(pares) {
  if (pares.length === 0) {
    return [];
  }

  return prisma.ubicacion.findMany({
    where: {
      OR: pares.map(({ id_juzgado, anio }) => ({ id_juzgado, anio })),
    },
    select: { ...UBICACION_SELECT, id_juzgado: true },
    orderBy: [{ localizacion: "asc" }, { id_ubicacion: "asc" }],
  });
}

module.exports = {
  findAll,
  buildFiltrosWhere,
  countByEstado,
  findDetalleById,
  findParaTestigos,
  findUbicacionesPorJuzgadoYAnio,
  runInTransaction,
  findTipoById,
  findEstadoByNombre,
  findJuzgadoIds,
  findExpedientesByIds,
  findExpedientesByIues,
  createExpediente,
  createSolicitud,
  findSolicitudParaEdicion,
  findExpedientesParaEdicion,
  updateExpediente,
  updateSolicitud,
  replaceExpedientes,
  findSolicitudById,
  findEstadoById,
  findAsignadoVigente,
  updateEstado,
};