// Errores de la extraccion de datos de un relacionado de transferencia (API Python)

// El extractor no responde, no esta configurado o fallo internamente
class ExtractorNoDisponibleError extends Error {
  constructor() {
    super("El servicio de extracción no está disponible. Intente nuevamente más tarde");
    this.name = "ExtractorNoDisponibleError";
  }
}

class ExtractorTimeoutError extends Error {
  constructor() {
    super("La extracción de los datos tardó demasiado. Intente nuevamente");
    this.name = "ExtractorTimeoutError";
  }
}

// El extractor respondio, pero no con el formato acordado
class ExtractorRespuestaInvalidaError extends Error {
  constructor() {
    super("El servicio de extracción devolvió una respuesta inválida");
    this.name = "ExtractorRespuestaInvalidaError";
  }
}

// El extractor no pudo leer el archivo (ilegible, protegido, no es una transferencia...)
class ArchivoNoProcesableError extends Error {
  constructor(message) {
    super(message || "No se pudieron extraer datos del archivo");
    this.name = "ArchivoNoProcesableError";
  }
}

class TransferenciaNotFoundError extends Error {
  constructor() {
    super("La transferencia indicada no existe");
    this.name = "TransferenciaNotFoundError";
  }
}

module.exports = {
  TransferenciaNotFoundError,
  ExtractorNoDisponibleError,
  ExtractorTimeoutError,
  ExtractorRespuestaInvalidaError,
  ArchivoNoProcesableError,
};
