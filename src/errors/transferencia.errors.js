// Errores de la extraccion de datos de un PDF de transferencia (API Python)

// El extractor no responde, no esta configurado o fallo internamente
class ExtractorNoDisponibleError extends Error {
  constructor() {
    super("El servicio de extracción de PDF no está disponible. Intente nuevamente más tarde");
    this.name = "ExtractorNoDisponibleError";
  }
}

class ExtractorTimeoutError extends Error {
  constructor() {
    super("La extracción del PDF tardó demasiado. Intente nuevamente");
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

// El extractor no pudo leer el PDF (ilegible, protegido, no es una transferencia...)
class PdfNoProcesableError extends Error {
  constructor(message) {
    super(message || "No se pudieron extraer datos del PDF");
    this.name = "PdfNoProcesableError";
  }
}

module.exports = {
  ExtractorNoDisponibleError,
  ExtractorTimeoutError,
  ExtractorRespuestaInvalidaError,
  PdfNoProcesableError,
};
