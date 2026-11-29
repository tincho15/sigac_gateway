const prisma = require("../config/prisma");
const { ExpedienteInconsistenteError } = require("../errors/solicitud.errors");

// Campos que se exponen en el listado. La asignación vigente es la que no tiene fecha_fin.
const LIST_SELECT = {
  id_solicitud: true,
  fecha: true,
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

// Sin id_asignado devuelve todas las solicitudes. Con id_asignado, solo las que
// tienen una asignación vigente a ese usuario.
async function findAll({ id_asignado, page, limit } = {}) {
  const where = id_asignado === undefined
    ? {}
    : { asignaciones: { some: { id_asignado, fecha_fin: null } } };

  const skip = (page - 1) * limit;

  const [solicitudes, total] = await Promise.all([
    prisma.solicitud.findMany({
      where,
      select: LIST_SELECT,
      orderBy: [{ fecha: "desc" }, { id_solicitud: "desc" }],
      skip,
      take: limit,
    }),
    prisma.solicitud.count({ where }),
  ]);

  return { solicitudes, total };
}

const UNIQUE_CONSTRAINT_VIOLATION = "P2002";

// Todas las funciones (salvo runInTransaction) reciben el cliente de la
// transacción en curso (tx) para que la solicitud se registre completa o no se registre.

const solicitudInclude = {
  tipo: { select: { id_tipo: true, nombre: true } },
  estado: { select: { id_estado: true, nombre: true } },
  solicitudesExpedientes: {
    orderBy: { id_expediente: "asc" },
    include: {
      expediente: true,
      estado: { select: { id_estado: true, nombre: true } },
    },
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

async function findSolicitudById(tx, id_solicitud) {
  return tx.solicitud.findUnique({
    where: { id_solicitud },
    select: { id_solicitud: true },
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

async function updateEstado(tx, id_solicitud, id_estado) {
  return tx.solicitud.update({
    where: { id_solicitud },
    data: { id_estado },
    select: {
      id_solicitud: true,
      estado: { select: { id_estado: true, nombre: true } },
    },
  });
}

// Los expedientes de la solicitud siguen el estado de la solicitud.
// fecha_fin es la fecha de cierre (estados finales) o null si no está cerrada.
async function updateExpedientesEstado(tx, id_solicitud, id_estado, fecha_fin) {
  return tx.solicitudExpediente.updateMany({
    where: { id_solicitud },
    data: { id_estado, fecha_fin },
  });
}

// Crea la solicitud junto con su vínculo a cada expediente (solicitud_expediente).
async function createSolicitud(tx, { expedientes, id_estado, ...solicitud }) {
  return tx.solicitud.create({
    data: {
      ...solicitud,
      id_estado,
      solicitudesExpedientes: {
        create: expedientes.map(({ id_expediente, observaciones }) => ({
          id_expediente,
          observaciones,
          id_estado,
        })),
      },
    },
    include: solicitudInclude,
  });
}

module.exports = {
  findAll,
  runInTransaction,
  findTipoById,
  findEstadoByNombre,
  findJuzgadoIds,
  findExpedientesByIds,
  findExpedientesByIues,
  createExpediente,
  createSolicitud,
  findSolicitudById,
  findEstadoById,
  findAsignadoVigente,
  updateEstado,
  updateExpedientesEstado,
};