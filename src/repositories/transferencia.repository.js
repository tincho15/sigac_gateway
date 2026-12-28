const prisma = require("../config/prisma");

// Todas las funciones (salvo runInTransaction) reciben el cliente de la transaccion
// en curso (tx), para que la transferencia se registre completa o no se registre.

const transferenciaInclude = {
  juzgado: { select: { id_juzgado: true, numero: true, nombre: true } },
  usuario: { select: { id_usuario: true, nombre: true, email: true } },
  expedientes: {
    orderBy: { id_expediente: "asc" },
    include: { expediente: true },
  },
};

// Una transferencia puede traer miles de expedientes y cada uno nuevo es un INSERT:
// el limite por defecto de Prisma (5 s) no alcanza
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 120_000 };

async function runInTransaction(fn) {
  return prisma.$transaction(fn, TRANSACTION_OPTIONS);
}

// Crea la transferencia junto con su vinculo a cada expediente (transferencia_expediente)
async function createTransferencia(tx, { expedientes, ...transferencia }) {
  return tx.transferencia.create({
    data: {
      ...transferencia,
      expedientes: {
        create: expedientes.map(({ id_expediente, observaciones }) => ({
          id_expediente,
          observaciones,
        })),
      },
    },
    include: transferenciaInclude,
  });
}

// Transferencias que ya incluyen alguno de los expedientes, con cuantos incluye cada
// una, de la que mas incluye a la que menos: [{ id_transferencia, cantidad }]
async function countExpedientesPorTransferencia(tx, ids) {
  const grupos = await tx.transferenciaExpediente.groupBy({
    by: ["id_transferencia"],
    where: { id_expediente: { in: ids } },
    _count: { id_expediente: true },
    orderBy: { _count: { id_expediente: "desc" } },
  });
  return grupos.map(({ id_transferencia, _count }) => ({
    id_transferencia,
    cantidad: _count.id_expediente,
  }));
}

// Campos que se exponen en el listado
const LIST_SELECT = {
  id_transferencia: true,
  fecha: true,
  usuario_receptor: true,
  juzgado: { select: { id_juzgado: true, numero: true, nombre: true } },
  usuario: { select: { id_usuario: true, nombre: true } },
  _count: { select: { expedientes: true } },
};

// Condiciones de Prisma para los filtros del listado (ver validateListTransferencias)
function buildFiltrosWhere(filtros = {}) {
  const where = {};

  if (filtros.id_juzgado) {
    where.id_juzgado = filtros.id_juzgado;
  }
  if (filtros.desde || filtros.hastaExclusivo) {
    where.fecha = {
      ...(filtros.desde && { gte: filtros.desde }),
      ...(filtros.hastaExclusivo && { lt: filtros.hastaExclusivo }),
    };
  }

  return where;
}

// Una pagina de transferencias, de la mas nueva a la mas vieja, y el total que cumple
// los filtros
async function findAll({ page, limit, filtros } = {}) {
  const where = buildFiltrosWhere(filtros);

  const [transferencias, total] = await Promise.all([
    prisma.transferencia.findMany({
      where,
      select: LIST_SELECT,
      orderBy: [{ fecha: "desc" }, { id_transferencia: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.transferencia.count({ where }),
  ]);

  return { transferencias, total };
}

// Lo que se exporta de una transferencia (CSV, CU-16): sus datos y los de cada
// expediente, en el mismo orden que al registrarla. null si no existe
async function findParaExportacion(id_transferencia) {
  return prisma.transferencia.findUnique({
    where: { id_transferencia },
    select: {
      id_transferencia: true,
      fecha: true,
      usuario_receptor: true,
      juzgado: { select: { numero: true, nombre: true } },
      expedientes: {
        orderBy: { id_expediente: "asc" },
        select: {
          observaciones: true,
          expediente: { select: { iue: true, ficha: true, nro_archivo: true } },
        },
      },
    },
  });
}

module.exports = {
  findAll,
  findParaExportacion,
  buildFiltrosWhere,
  runInTransaction,
  countExpedientesPorTransferencia,
  createTransferencia,
};
