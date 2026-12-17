const { JuzgadoNotFoundError } = require("../errors/expediente.errors");
const {
  ExtractorNoDisponibleError,
  ExtractorTimeoutError,
  ExtractorRespuestaInvalidaError,
  ArchivoNoProcesableError,
} = require("../errors/transferencia.errors");

const STATUS_POR_ERROR = [
  [JuzgadoNotFoundError, 400],
  [ArchivoNoProcesableError, 422],
  [ExtractorRespuestaInvalidaError, 502],
  [ExtractorNoDisponibleError, 503],
  [ExtractorTimeoutError, 504],
];

// Codigo HTTP de un error previsto al leer un archivo, o null si es inesperado
function statusDeErrorDeExtraccion(error) {
  return STATUS_POR_ERROR.find(([Clase]) => error instanceof Clase)?.[1] ?? null;
}

module.exports = { statusDeErrorDeExtraccion };
