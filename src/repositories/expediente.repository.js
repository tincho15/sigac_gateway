const { ExpedienteInconsistenteError } = require("../errors/expediente.errors");

// Acceso a expedientes y juzgados compartido por solicitudes y transferencias.
// Todas las funciones reciben el cliente de la transaccion en curso (tx), para
// que cada operacion se registre completa o no se registre.

const UNIQUE_CONSTRAINT_VIOLATION = "P2002";

async function findJuzgadoIds(tx, ids) {
  const juzgados = await tx.juzgado.findMany({
    where: { id_juzgado: { in: ids } },
    select: { id_juzgado: true },
  });
  return juzgados.map((juzgado) => juzgado.id_juzgado);
}

// Catalogo completo de juzgados: para listarlo y para identificar el de un texto extraido
async function findAllJuzgados(tx) {
  return tx.juzgado.findMany({
    select: { id_juzgado: true, numero: true, nombre: true },
    orderBy: { id_juzgado: "asc" },
  });
}

async function findExpedientesByIds(tx, ids) {
  return tx.expediente.findMany({ where: { id_expediente: { in: ids } } });
}

async function findExpedientesByIues(tx, iues) {
  return tx.expediente.findMany({
    where: { iue: { in: iues } },
    include: { juzgado: { select: { numero: true, nombre: true } } },
  });
}

// Expedientes del juzgado que tienen numero de archivo. Se devuelven todos porque un
// mismo numero puede estar escrito de varias formas ("001/1997" y "1/1997")
async function findExpedientesConNroArchivo(tx, id_juzgado) {
  return tx.expediente.findMany({
    where: { id_juzgado, nro_archivo: { not: null } },
    orderBy: { id_expediente: "asc" },
  });
}

async function createExpediente(tx, datos) {
  try {
    return await tx.expediente.create({ data: datos });
  } catch (error) {
    // Otra operacion registro el mismo IUE entre la consulta y la insercion.
    if (error.code === UNIQUE_CONSTRAINT_VIOLATION) {
      throw new ExpedienteInconsistenteError(
        `El expediente con IUE ${datos.iue} se registró en simultáneo por otra operación; reintente`
      );
    }
    throw error;
  }
}

// Campos que se exponen en el listado
const LIST_SELECT = {
  id_expediente: true,
  iue: true,
  ficha: true,
  nro_archivo: true,
  juzgado: { select: { id_juzgado: true, numero: true, nombre: true } },
};

// Condicion "incluye este texto", sin distinguir mayusculas. Prisma no escapa los
// comodines de LIKE: sin esto, buscar "_" o "%" traeria cualquier expediente
function incluye(texto) {
  return { contains: texto.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" };
}

// Condiciones de Prisma para los filtros del listado (ver validateListExpedientes)
function buildFiltrosWhere(filtros = {}) {
  const where = {};

  if (filtros.id_juzgado) {
    where.id_juzgado = filtros.id_juzgado;
  }
  for (const campo of ["iue", "nro_archivo", "ficha"]) {
    if (filtros[campo]) {
      where[campo] = incluye(filtros[campo]);
    }
  }

  return where;
}

// Una pagina de expedientes, del ultimo registrado al primero, y el total que cumple
// los filtros
async function findAll(tx, { page, limit, filtros }) {
  const where = buildFiltrosWhere(filtros);

  const [expedientes, total] = await Promise.all([
    tx.expediente.findMany({
      where,
      select: LIST_SELECT,
      orderBy: { id_expediente: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    tx.expediente.count({ where }),
  ]);

  return { expedientes, total };
}

module.exports = {
  UNIQUE_CONSTRAINT_VIOLATION,
  findJuzgadoIds,
  findAllJuzgados,
  findExpedientesByIds,
  findExpedientesByIues,
  findExpedientesConNroArchivo,
  createExpediente,
  buildFiltrosWhere,
  findAll,
};
