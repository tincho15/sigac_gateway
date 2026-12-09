const multer = require("multer");

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const CAMPO_ARCHIVO = "archivo";
// Todo PDF empieza con estos bytes. El mimetype lo declara el cliente y no alcanza
const PDF_MAGIC = Buffer.from("%PDF-");

// El archivo queda en memoria (req.file.buffer): se reenvia al extractor y no se guarda
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES, files: 1 },
}).single(CAMPO_ARCHIVO);

function isPdf(buffer) {
  return buffer.length >= PDF_MAGIC.length && buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);
}

// Recibe un unico PDF en el campo "archivo" de un formulario multipart/form-data
function uploadPdf(req, res, next) {
  upload(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          status: "error",
          message: `El archivo supera el tamaño máximo de ${MAX_PDF_BYTES / (1024 * 1024)} MB`,
        });
      }
      return res.status(400).json({
        status: "error",
        message: `Debe enviarse un único archivo PDF en el campo ${CAMPO_ARCHIVO}`,
      });
    }
    if (error) {
      return next(error);
    }

    if (!req.file) {
      return res.status(400).json({
        status: "error",
        message: `Debe enviarse un archivo PDF en el campo ${CAMPO_ARCHIVO} (multipart/form-data)`,
      });
    }
    if (!isPdf(req.file.buffer)) {
      return res.status(415).json({ status: "error", message: "El archivo debe ser un PDF" });
    }

    return next();
  });
}

module.exports = { uploadPdf, MAX_PDF_BYTES };
