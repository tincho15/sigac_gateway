const juzgadoService = require("../services/juzgado.service");

async function listJuzgados(_req, res) {
  try {
    const juzgados = await juzgadoService.listJuzgados();
    return res.status(200).json(juzgados);
  } catch (error) {
    console.error(
      "Juzgado listing failed:",
      error instanceof Error ? error.name : "Unknown error"
    );
    return res
      .status(500)
      .json({ status: "error", message: "No se pudo obtener los juzgados" });
  }
}

module.exports = { listJuzgados };
