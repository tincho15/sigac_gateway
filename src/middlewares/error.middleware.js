// Errores de body-parser (express.json) que se pueden explicar al cliente
const MENSAJES_POR_TIPO = {
  "entity.parse.failed": "El cuerpo de la solicitud no es un JSON válido",
  "entity.too.large": "El cuerpo de la solicitud supera el tamaño máximo permitido",
};

// Manejador general: los errores que no atendio un controlador. Responde en JSON y sin
// detalles internos (el de Express devuelve HTML con la traza). Va al final de app.js.
// Express lo reconoce por sus cuatro parametros: next no se puede quitar
function errorHandler(error, req, res, next) {
  // La respuesta ya empezo a enviarse: solo queda que Express cierre la conexion
  if (res.headersSent) {
    return next(error);
  }

  // Express y body-parser indican en status los errores que son del cliente (4xx)
  const status = error?.status;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return res.status(status).json({
      status: "error",
      message: MENSAJES_POR_TIPO[error.type] ?? "La solicitud no es válida",
    });
  }

  // No se loguea el mensaje: puede incluir datos de la solicitud
  console.error("Unhandled error:", req.method, error instanceof Error ? error.name : "Unknown error");
  return res.status(500).json({ status: "error", message: "Error interno del servidor" });
}

module.exports = { errorHandler };
