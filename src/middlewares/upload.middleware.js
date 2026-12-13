const multer = require("multer");

const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024;
const CAMPO_ARCHIVO = "archivo";
// El formato se reconoce por el contenido: el mimetype lo declara el cliente y no alcanza.
// Todo PDF empieza con estos bytes
const PDF_MAGIC = Buffer.from("%PDF-");
const PDF_MIME = "application/pdf";
// Un ODS es un ZIP cuya primera entrada, sin comprimir, es "mimetype" con este valor
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ODS_MIME = "application/vnd.oasis.opendocument.spreadsheet";
const ODS_CABECERA_BYTES = 200;

// El archivo queda en memoria (req.file.buffer): se reenvia al extractor y no se guarda
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ARCHIVO_BYTES, files: 1 },
}).single(CAMPO_ARCHIVO);

function empiezaCon(buffer, bytes) {
  return buffer.subarray(0, bytes.length).equals(bytes);
}

// Tipo del archivo segun su contenido, o null si no es un PDF ni una planilla ODS
function detectarTipo(buffer) {
  if (empiezaCon(buffer, PDF_MAGIC)) {
    return PDF_MIME;
  }
  if (
    empiezaCon(buffer, ZIP_MAGIC) &&
    buffer.subarray(0, ODS_CABECERA_BYTES).includes(`mimetype${ODS_MIME}`)
  ) {
    return ODS_MIME;
  }
  return null;
}

// Recibe un unico PDF u ODS en el campo "archivo" de un formulario multipart/form-data.
// Deja en req.file.mimetype el tipo detectado, no el que declaro el cliente
function uploadRelacionado(req, res, next) {
  upload(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          status: "error",
          message: `El archivo supera el tamaño máximo de ${MAX_ARCHIVO_BYTES / (1024 * 1024)} MB`,
        });
      }
      return res.status(400).json({
        status: "error",
        message: `Debe enviarse un único archivo, PDF u ODS, en el campo ${CAMPO_ARCHIVO}`,
      });
    }
    if (error) {
      return next(error);
    }

    if (!req.file) {
      return res.status(400).json({
        status: "error",
        message: `Debe enviarse un archivo PDF u ODS en el campo ${CAMPO_ARCHIVO} (multipart/form-data)`,
      });
    }

    const tipo = detectarTipo(req.file.buffer);
    if (tipo === null) {
      return res
        .status(415)
        .json({ status: "error", message: "El archivo debe ser un PDF o una planilla ODS" });
    }
    req.file.mimetype = tipo;

    return next();
  });
}

module.exports = { uploadRelacionado };
