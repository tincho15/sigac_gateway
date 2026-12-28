const expedienteService = require("../services/expediente.service");
const { validateUpdateExpediente } = require("../validators/expediente.validator");
const { toExpedienteResponse } = require("../dtos/expediente.dto");
const {
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
  ExpedienteInvalidoError,
  ExpedienteAccessDeniedError,
} = require("../errors/expediente.errors");

// Edicion de los datos de un expediente. Devuelve el expediente actualizado
async function updateExpediente(req, res) {
  const { errors, data } = validateUpdateExpediente(req.params.id, req.body);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const expediente = await expedienteService.updateExpediente({ ...data, user: req.user });
    return res.status(200).json(toExpedienteResponse(expediente));
  } catch (error) {
    if (error instanceof JuzgadoNotFoundError || error instanceof ExpedienteInvalidoError) {
      return res.status(400).json({ status: "error", message: error.message });
    }
    if (error instanceof ExpedienteAccessDeniedError) {
      return res.status(403).json({ status: "error", message: error.message });
    }
    if (error instanceof ExpedienteNotFoundError) {
      return res.status(404).json({ status: "error", message: "El expediente indicado no existe" });
    }
    if (error instanceof ExpedienteInconsistenteError) {
      return res.status(409).json({ status: "error", message: error.message });
    }

    // La transaccion se revirtio: el expediente conserva sus datos originales
    console.error(
      "Expediente update failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res.status(500).json({
      status: "error",
      message: "No se pudieron guardar los cambios. Por favor, intente nuevamente",
    });
  }
}

module.exports = { updateExpediente };
