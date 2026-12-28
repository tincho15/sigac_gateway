const transferenciaService = require("../services/transferencia.service");
const {
  validateTransferencia,
  validateExtraccion,
  validateListTransferencias,
  validateTransferenciaId,
} = require("../validators/transferencia.validator");
const { toTransferenciaResponse } = require("../dtos/transferencia.dto");
const {
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
} = require("../errors/expediente.errors");
const { TransferenciaNotFoundError } = require("../errors/transferencia.errors");
const { statusDeErrorDeExtraccion } = require("../utils/extraccion");

// Paso 1: lee el PDF u ODS (ya recibido y verificado por uploadRelacionado) y devuelve
// un borrador para revisar. No guarda nada
async function extraerTransferencia(req, res) {
  const { errors, data } = validateExtraccion(req.body);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const resultado = await transferenciaService.extraerTransferencia({
      buffer: req.file.buffer,
      nombre: req.file.originalname,
      tipo: req.file.mimetype,
      id_juzgado: data.id_juzgado,
    });
    return res.status(200).json(resultado);
  } catch (error) {
    const status = statusDeErrorDeExtraccion(error);
    if (status !== null) {
      return res.status(status).json({ status: "error", message: error.message });
    }

    // Nunca se loguea el contenido del archivo
    console.error(
      "Transferencia extraction failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res
      .status(500)
      .json({ status: "error", message: "No se pudo procesar el archivo" });
  }
}

// Paso 2: registra la transferencia revisada por el usuario
async function createTransferencia(req, res) {
  const { errors, data } = validateTransferencia(req.body);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const transferencia = await transferenciaService.createTransferencia(
      data,
      req.user.id_usuario
    );
    return res.status(201).json(toTransferenciaResponse(transferencia));
  } catch (error) {
    if (error instanceof JuzgadoNotFoundError || error instanceof ExpedienteNotFoundError) {
      return res.status(400).json({ status: "error", message: error.message });
    }
    if (error instanceof ExpedienteInconsistenteError) {
      return res.status(409).json({ status: "error", message: error.message });
    }

    // La transaccion se revirtio: no quedo nada registrado
    console.error(
      "Transferencia creation failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res
      .status(500)
      .json({ status: "error", message: "No se pudo registrar la transferencia" });
  }
}

// Listado de transferencias registradas, con filtros opcionales por juzgado y fecha
async function listTransferencias(req, res) {
  const { errors, data } = validateListTransferencias(req.query);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const resultado = await transferenciaService.listTransferencias(data);

    return res.status(200).set("Cache-Control", "no-store").json({
      status: "success",
      ...resultado,
    });
  } catch (error) {
    console.error(
      "Transferencia listing failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res
      .status(500)
      .json({ status: "error", message: "No se pudieron obtener las transferencias" });
  }
}

// Descarga el CSV de una transferencia (CU-16)
async function exportarTransferencia(req, res) {
  const { errors, data } = validateTransferenciaId(req.params.id);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const { nombre, contenido } = await transferenciaService.exportarTransferencia(
      data.id_transferencia
    );

    return res
      .status(200)
      .set({
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${nombre}"`,
        "Cache-Control": "no-store",
      })
      .send(contenido);
  } catch (error) {
    if (error instanceof TransferenciaNotFoundError) {
      return res.status(404).json({ status: "error", message: error.message });
    }

    console.error(
      "Transferencia export failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    // Mensaje del CU-16 (caso de error 3.1)
    return res
      .status(500)
      .json({ status: "error", message: "Error al exportar archivo, intente nuevamente" });
  }
}

module.exports = {
  extraerTransferencia,
  createTransferencia,
  listTransferencias,
  exportarTransferencia,
};
