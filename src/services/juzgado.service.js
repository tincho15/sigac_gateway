const prisma = require("../config/prisma");
const expedienteRepository = require("../repositories/expediente.repository");

// Todos los juzgados, ordenados por nombre ("Civil 2 T" antes que "Civil 10 T")
async function listJuzgados() {
  const juzgados = await expedienteRepository.findAllJuzgados(prisma);
  return juzgados.sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
}

module.exports = { listJuzgados };
