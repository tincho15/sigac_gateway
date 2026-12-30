// Cliente de Prisma falso para los tests de repositorios: cada modelo expone los
// metodos que usan los repositorios como jest.fn(). Sirve tanto para el cliente
// global (src/config/prisma) como para el cliente de una transaccion (tx).

const MODELOS = [
  "usuario",
  "tokenRevocado",
  "estado",
  "solicitud",
  "asignacion",
  "tipoSolicitud",
  "juzgado",
  "expediente",
  "solicitudExpediente",
  "ubicacion",
  "transferencia",
  "transferenciaExpediente",
  "historialSolicitud",
  "historialExpediente",
];

const METODOS = [
  "findUnique",
  "findFirst",
  "findMany",
  "create",
  "createMany",
  "update",
  "updateMany",
  "upsert",
  "deleteMany",
  "count",
  "groupBy",
];

function createPrismaMock() {
  const client = { $transaction: jest.fn(), $queryRaw: jest.fn() };

  for (const modelo of MODELOS) {
    client[modelo] = Object.fromEntries(METODOS.map((metodo) => [metodo, jest.fn()]));
  }

  return client;
}

// Error como los que lanza Prisma ante una restriccion de la base (P2002, P2025...)
function prismaError(code) {
  return Object.assign(new Error(`Prisma ${code}`), { code });
}

module.exports = { createPrismaMock, prismaError };
