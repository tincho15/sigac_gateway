const solicitudService = require("../services/solicitud.service");
const {
  validateSolicitud,
  validateUpdateEstado,
  validateSolicitudId,
  validateMetricasQuery,
  validateUpdateSolicitud,
} = require("../validators/solicitud.validator");
const {
  toSolicitudResponse,
  toEstadoResponse,
  toSolicitudDetalleResponse,
  toTestigosResponse,
} = require("../dtos/solicitud.dto");
const {
  TipoSolicitudNotFoundError,
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
  SolicitudNotFoundError,
  SolicitudNoAsignadaError,
  SolicitudCerradaError,
  ExpedienteInvalidoError,
  EstadoInvalidoError,
  SolicitudAccessDeniedError,
  SolicitudNoEnProcesoError,
} = require("../errors/solicitud.errors");

// Alta desde el formulario: la registra el usuario autenticado
async function createSolicitud(req, res) {
  const { errors, data } = validateSolicitud(req.body);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const solicitud = await solicitudService.createSolicitud(
      data,
      req.user.id_usuario
    );
    return res.status(201).json(toSolicitudResponse(solicitud));
  } catch (error) {
    if (
      error instanceof TipoSolicitudNotFoundError ||
      error instanceof JuzgadoNotFoundError ||
      error instanceof ExpedienteNotFoundError
    ) {
      return res.status(400).json({ status: "error", message: error.message });
    }
    if (error instanceof ExpedienteInconsistenteError) {
      return res.status(409).json({ status: "error", message: error.message });
    }

    console.error(
      "Solicitud creation failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res
      .status(500)
      .json({ status: "error", message: "No se pudo registrar la solicitud" });
  }
}

async function listSolicitudes(req, res) {
  try {
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 10);

    if (
      !Number.isInteger(page) ||
      !Number.isInteger(limit) ||
      page < 1 ||
      limit < 1 ||
      limit > 100
    ) {
      return res.status(400).json({
        status: "error",
        message: "Los parámetros page y limit deben ser enteros positivos. El límite máximo es 100.",
      });
    }

    const resultado = await solicitudService.listSolicitudes(
      req.user,
      page,
      limit
    );

    return res.status(200).set("Cache-Control", "no-store").json({
      status: "success",
      ...resultado,
    });
  } catch (error) {
    console.error(
      "Solicitud listing failed:",
      error instanceof Error ? error.name : "Unknown error"
    );

    return res.status(500).json({
      status: "error",
      message: "No se pudieron obtener las solicitudes",
    });
  }
}

// Metricas de progreso: cantidad de solicitudes por estado, filtrable por rango
// de fechas de creacion (?fecha_desde=YYYY-MM-DD&fecha_hasta=YYYY-MM-DD)
async function getMetricasPorEstado(req, res) {
  const { errors, data } = validateMetricasQuery(req.query);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const metricas = await solicitudService.getMetricasPorEstado({
      desde: data.desde,
      hastaExclusivo: data.hastaExclusivo,
    });

    return res.status(200).set("Cache-Control", "no-store").json({
      status: "success",
      fecha_desde: data.fecha_desde,
      fecha_hasta: data.fecha_hasta,
      ...metricas,
    });
  } catch (error) {
    console.error(
      "Solicitud metrics failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res.status(500).json({
      status: "error",
      message: "No se pudieron obtener las métricas de solicitudes",
    });
  }
}

// Cambia el estado de una solicitud (y el de sus expedientes)
async function updateEstado(req, res) {
  const { errors, data } = validateUpdateEstado(req.params.id, req.body);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const { solicitud } = await solicitudService.updateEstado({
      ...data,
      user: req.user,
    });

    return res.status(200).json({
      status: "success",
      solicitud: toEstadoResponse(solicitud),
    });
  } catch (error) {
    if (error instanceof SolicitudNotFoundError) {
      return res.status(404).json({ status: "error", message: error.message });
    }
    if (error instanceof SolicitudNoAsignadaError) {
      return res.status(403).json({ status: "error", message: error.message });
    }
    if (error instanceof EstadoInvalidoError) {
      return res.status(400).json({ status: "error", message: error.message });
    }

    // La transaccion se revirtio: la solicitud conserva su estado anterior
    console.error(
      "Solicitud status update failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res.status(500).json({
      status: "error",
      message:
        "No se pudo actualizar el estado de la solicitud. Por favor, intente nuevamente",
    });
  }
}

async function getSolicitudDetalle(req, res) {
  const { errors, data } = validateSolicitudId(req.params.id);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const solicitud = await solicitudService.getSolicitudDetalle({
      id_solicitud: data.id_solicitud,
      user: req.user,
    });
    return res.status(200).json(toSolicitudDetalleResponse(solicitud));
  } catch (error) {
    if (error instanceof SolicitudNotFoundError) {
      return res.status(404).json({ status: "error", message: error.message });
    }
    if (error instanceof SolicitudAccessDeniedError) {
      return res.status(403).json({ status: "error", message: error.message });
    }

    console.error(
      "Solicitud detail failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res
      .status(500)
      .json({ status: "error", message: "No se pudo obtener la solicitud" });
  }
}

// Edicion de los datos de una solicitud (CU-11). Devuelve el detalle actualizado
async function updateSolicitud(req, res) {
  const { errors, data } = validateUpdateSolicitud(req.params.id, req.body);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const solicitud = await solicitudService.updateSolicitud({
      ...data,
      user: req.user,
    });
    return res.status(200).json(toSolicitudDetalleResponse(solicitud));
  } catch (error) {
    if (
      error instanceof TipoSolicitudNotFoundError ||
      error instanceof JuzgadoNotFoundError ||
      error instanceof ExpedienteNotFoundError ||
      error instanceof ExpedienteInvalidoError
    ) {
      return res.status(400).json({ status: "error", message: error.message });
    }
    if (error instanceof SolicitudNoAsignadaError) {
      return res.status(403).json({ status: "error", message: error.message });
    }
    if (error instanceof SolicitudNotFoundError) {
      return res.status(404).json({ status: "error", message: error.message });
    }
    if (
      error instanceof SolicitudCerradaError ||
      error instanceof ExpedienteInconsistenteError
    ) {
      return res.status(409).json({ status: "error", message: error.message });
    }

    // La transaccion se revirtio: la solicitud conserva sus datos originales
    console.error(
      "Solicitud update failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res.status(500).json({
      status: "error",
      message: "No se pudieron guardar los cambios. Por favor, intente nuevamente",
    });
  }
}

// Genera un testigo por cada expediente de la solicitud. No guarda nada
async function generarTestigos(req, res) {
  const { errors, data } = validateSolicitudId(req.params.id);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const resultado = await solicitudService.generarTestigos({
      id_solicitud: data.id_solicitud,
      user: req.user,
    });
    return res
      .status(200)
      .set("Cache-Control", "no-store")
      .json(toTestigosResponse(resultado));
  } catch (error) {
    if (error instanceof SolicitudNotFoundError) {
      return res.status(404).json({ status: "error", message: error.message });
    }
    if (error instanceof SolicitudAccessDeniedError) {
      return res.status(403).json({ status: "error", message: error.message });
    }
    if (error instanceof SolicitudNoEnProcesoError) {
      return res.status(409).json({ status: "error", message: error.message });
    }

    console.error(
      "Testigos generation failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res
      .status(500)
      .json({ status: "error", message: "No se pudieron generar los testigos" });
  }
}

module.exports = {
  generarTestigos,
  createSolicitud,
  listSolicitudes,
  getMetricasPorEstado,
  updateEstado,
  getSolicitudDetalle,
  updateSolicitud,
};