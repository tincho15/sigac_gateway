const expedienteService = require("../services/expediente.service");
const { validateListExpedientes } = require("../validators/expediente-listado.validator");

// Listado de expedientes, con paginacion y filtros opcionales
async function listExpedientes(req, res) {
  const { errors, data } = validateListExpedientes(req.query);

  if (errors.length > 0) {
    return res.status(400).json({ status: "error", errors });
  }

  try {
    const resultado = await expedienteService.listExpedientes(data);

    return res.status(200).set("Cache-Control", "no-store").json({
      status: "success",
      ...resultado,
    });
  } catch (error) {
    console.error(
      "Expediente listing failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res
      .status(500)
      .json({ status: "error", message: "No se pudieron obtener los expedientes" });
  }
}

module.exports = { listExpedientes };
