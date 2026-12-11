const {
  ExtractorNoDisponibleError,
  ExtractorTimeoutError,
  ExtractorRespuestaInvalidaError,
  ArchivoNoProcesableError,
} = require("../errors/transferencia.errors");

// Cliente de la API Python (sigac_extractor) que lee los relacionados de
// transferencia, en PDF u ODS.
// Es el unico modulo que conoce su URL y su formato de respuesta.
//
// Contrato:
//   POST {PDF_EXTRACTOR_URL}/extracciones/transferencia
//   multipart/form-data, campo "archivo" con el PDF u ODS
//   Header X-Internal-Token: {PDF_EXTRACTOR_TOKEN}
//
//   200 OK:
//   {
//     "metodo": "texto" | "ocr" | "ods",
//     "juzgado":          { "valor": "Trib.Apel. Civil 1 T", "confianza": 0.97 },
//     "departamento":     { "valor": "MONTEVIDEO", "confianza": 0.97 },
//     "fecha":            { "valor": "2026-11-30", "confianza": 0.99 },   // YYYY-MM-DD
//     "usuario_receptor": { "valor": "Ana Pérez", "confianza": 0.91 },
//     "observaciones":    { "valor": null, "confianza": null },
//     "expedientes": [
//       { "iue": {...}, "ficha": {...}, "nro_archivo": {...}, "observaciones": {...} }
//     ]
//   }
//   Cada campo es { valor: string|null, confianza: number entre 0 y 1|null }.
//   El extractor solo devuelve lo que lee, tal cual: normalizar y validar contra la
//   base es tarea del backend.
//
//   422: el archivo no se pudo procesar, con { "detail": "motivo" }

const RUTA_EXTRACCION = "/extracciones/transferencia";
const TIMEOUT_MS_DEFAULT = 60_000;
const CAMPOS_CABECERA = [
  "juzgado",
  "departamento",
  "fecha",
  "usuario_receptor",
  "observaciones",
];
const CAMPOS_EXPEDIENTE = ["iue", "ficha", "nro_archivo", "observaciones"];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Normaliza un campo del extractor a { valor, confianza }. Un campo ausente es null
function readCampo(campo) {
  if (campo === undefined || campo === null) {
    return { valor: null, confianza: null };
  }
  if (!isPlainObject(campo)) {
    throw new ExtractorRespuestaInvalidaError();
  }

  const { valor, confianza } = campo;
  if (valor !== null && valor !== undefined && typeof valor !== "string") {
    throw new ExtractorRespuestaInvalidaError();
  }
  if (
    confianza !== null &&
    confianza !== undefined &&
    (typeof confianza !== "number" || confianza < 0 || confianza > 1)
  ) {
    throw new ExtractorRespuestaInvalidaError();
  }

  const texto = typeof valor === "string" ? valor.trim() : "";
  return { valor: texto || null, confianza: confianza ?? null };
}

function readCampos(objeto, campos) {
  return Object.fromEntries(campos.map((campo) => [campo, readCampo(objeto[campo])]));
}

// Valida el formato de la respuesta. No confia en el extractor: si algo no
// respeta el contrato, la respuesta entera se descarta
function parseRespuesta(body) {
  if (!isPlainObject(body) || !Array.isArray(body.expedientes)) {
    throw new ExtractorRespuestaInvalidaError();
  }

  return {
    metodo: typeof body.metodo === "string" ? body.metodo : null,
    ...readCampos(body, CAMPOS_CABECERA),
    expedientes: body.expedientes.map((item) => {
      if (!isPlainObject(item)) {
        throw new ExtractorRespuestaInvalidaError();
      }
      return readCampos(item, CAMPOS_EXPEDIENTE);
    }),
  };
}

// Respuesta fija para desarrollar sin el extractor (PDF_EXTRACTOR_MOCK=true).
// Incluye a proposito una lectura dudosa y un IUE invalido.
const RESPUESTA_MOCK = {
  metodo: "ocr",
  juzgado: { valor: "Trib.Apel. Civil 1 T", confianza: 0.95 },
  fecha: { valor: "2026-11-30", confianza: 0.98 },
  usuario_receptor: { valor: "Funcionario Receptor", confianza: 0.9 },
  observaciones: { valor: null, confianza: null },
  expedientes: [
    {
      iue: { valor: "2-12345/2024", confianza: 0.97 },
      ficha: { valor: "F-100", confianza: 0.93 },
      nro_archivo: { valor: "1/2026", confianza: 0.95 },
      observaciones: { valor: null, confianza: null },
    },
    {
      iue: { valor: "2-6789/2023", confianza: 0.54 },
      ficha: { valor: null, confianza: null },
      nro_archivo: { valor: "2/2026", confianza: 0.88 },
      observaciones: { valor: "Dos tomos", confianza: 0.81 },
    },
    {
      iue: { valor: "2-55I/2022", confianza: 0.41 },
      ficha: { valor: null, confianza: null },
      nro_archivo: { valor: "3/2026", confianza: 0.9 },
      observaciones: { valor: null, confianza: null },
    },
  ],
};

/**
 * Envia el archivo al extractor y devuelve los datos leidos, con el formato del
 * contrato ya verificado.
 *
 * @param {{ buffer: Buffer, nombre: string, tipo: string }} archivo
 */
async function extraerTransferencia({ buffer, nombre, tipo }) {
  // Se leen en cada llamada para poder cambiarlos sin reiniciar en las pruebas
  if (process.env.PDF_EXTRACTOR_MOCK === "true") {
    return parseRespuesta(RESPUESTA_MOCK);
  }

  const baseUrl = process.env.PDF_EXTRACTOR_URL;
  if (!baseUrl) {
    console.error("PDF_EXTRACTOR_URL no esta configurada");
    throw new ExtractorNoDisponibleError();
  }
  const timeoutMs = Number(process.env.PDF_EXTRACTOR_TIMEOUT_MS) || TIMEOUT_MS_DEFAULT;

  const form = new FormData();
  form.append("archivo", new Blob([buffer], { type: tipo }), nombre || "transferencia");

  let response;
  try {
    response = await fetch(new URL(RUTA_EXTRACCION, baseUrl), {
      method: "POST",
      body: form,
      headers: { "X-Internal-Token": process.env.PDF_EXTRACTOR_TOKEN ?? "" },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === "TimeoutError") {
      throw new ExtractorTimeoutError();
    }
    console.error("PDF extractor request failed:", error?.name ?? "Unknown error");
    throw new ExtractorNoDisponibleError();
  }

  const body = await response.json().catch(() => null);

  if (response.status === 422) {
    const detalle = typeof body?.detail === "string" ? body.detail : null;
    throw new ArchivoNoProcesableError(detalle && `No se pudieron extraer datos del archivo: ${detalle}`);
  }
  if (response.status >= 500) {
    console.error("PDF extractor responded with status", response.status);
    throw new ExtractorNoDisponibleError();
  }
  if (!response.ok) {
    // Otro 4xx: el backend no respeta el contrato (token, ruta, campo del archivo)
    console.error("PDF extractor rejected the request with status", response.status);
    throw new ExtractorRespuestaInvalidaError();
  }

  return parseRespuesta(body);
}

module.exports = { extraerTransferencia, parseRespuesta };
