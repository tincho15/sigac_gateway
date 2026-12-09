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

module.exports = {
  runInTransaction,
  createTransferencia,
};
