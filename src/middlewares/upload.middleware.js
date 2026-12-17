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
const ODT_MIME = "application/vnd.oasis.opendocument.text";
const ODF_CABECERA_BYTES = 200;
const JPG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
const JPG_MIME = "image/jpeg";
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_MIME = "image/png";
const IMAGENES = [JPG_MIME, PNG_MIME];

const TIPOS_RELACIONADO = [PDF_MIME, ODS_MIME];
const TIPOS_SOLICITUD = [PDF_MIME, ODT_MIME, ...IMAGENES];
const CAMPO_SOLICITUD = "archivos";
const MAX_FOTOS = 10;

// Los archivos quedan en memoria (buffer): se reenvian al extractor y no se guardan
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ARCHIVO_BYTES, files: 1 },
}).single(CAMPO_ARCHIVO);

const uploadVarios = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ARCHIVO_BYTES, files: MAX_FOTOS },
}).array(CAMPO_SOLICITUD);

function empiezaCon(buffer, bytes) {
  return buffer.subarray(0, bytes.length).equals(bytes);
}

// Tipo del archivo segun su contenido, o null si no es ninguno de los conocidos
function detectarTipo(buffer) {
  if (empiezaCon(buffer, PDF_MAGIC)) {
    return PDF_MIME;
  }
  if (empiezaCon(buffer, JPG_MAGIC)) {
    return JPG_MIME;
  }
  if (empiezaCon(buffer, PNG_MAGIC)) {
    return PNG_MIME;
  }
  if (empiezaCon(buffer, ZIP_MAGIC)) {
    const cabecera = buffer.subarray(0, ODF_CABECERA_BYTES);
    return (
      [ODS_MIME, ODT_MIME].find((mime) => cabecera.includes(`mimetype${mime}`)) ?? null
    );
  }
  return null;
}

function responder(res, status, message) {
  return res.status(status).json({ status: "error", message });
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
    if (!TIPOS_RELACIONADO.includes(tipo)) {
      return res
        .status(415)
        .json({ status: "error", message: "El archivo debe ser un PDF o una planilla ODS" });
    }
    req.file.mimetype = tipo;

    return next();
  });
}

// Recibe el documento de una solicitud en el campo "archivos": un PDF, un ODT o hasta
// MAX_FOTOS fotos (una por hoja). Deja en el mimetype de cada uno el tipo detectado
function uploadSolicitud(req, res, next) {
  uploadVarios(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      return error.code === "LIMIT_FILE_SIZE"
        ? responder(
            res,
            413,
            `Cada archivo puede tener hasta ${MAX_ARCHIVO_BYTES / (1024 * 1024)} MB`
          )
        : responder(
            res,
            400,
            `Deben enviarse hasta ${MAX_FOTOS} archivos en el campo ${CAMPO_SOLICITUD}`
          );
    }
    if (error) {
      return next(error);
    }
    if (!req.files?.length) {
      return responder(
        res,
        400,
        `Debe enviarse un PDF, un ODT o las fotos del formulario en el campo ${CAMPO_SOLICITUD} (multipart/form-data)`
      );
    }

    for (const file of req.files) {
      file.mimetype = detectarTipo(file.buffer);
    }
    const tipos = req.files.map((file) => file.mimetype);
    if (tipos.some((tipo) => !TIPOS_SOLICITUD.includes(tipo))) {
      return responder(res, 415, "Los archivos deben ser un PDF, un ODT o fotos JPG o PNG");
    }
    if (tipos.length > 1 && tipos.some((tipo) => !IMAGENES.includes(tipo))) {
      return responder(res, 400, "Solo se pueden enviar varios archivos si todos son fotos");
    }

    return next();
  });
}

module.exports = { uploadRelacionado, uploadSolicitud };
