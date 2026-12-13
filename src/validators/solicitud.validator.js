// Validacion de formato de los datos de una solicitud. No accede a la base:
// la existencia de tipos, juzgados y expedientes la verifica solicitud.service.

const { readRangoFechas } = require("../utils/fechas");

const {
  INT4_MAX,
  OBSERVACIONES_MAX_LENGTH,
  EXPEDIENTE_CAMPO_MAX_LENGTH,
  isPlainObject,
  isPositiveInt,
  checkUnknownFields,
  readOptionalString,
  normalizeIue,
  validateExpedientes,
} = require("./expediente.validator");

const ORIGEN_MAX_LENGTH = 50;
const MAX_EXPEDIENTES = 100;
// Opciones de validateExpedientes para una solicitud
const LIMITE_EXPEDIENTES = { max: MAX_EXPEDIENTES, entidad: "Una solicitud" };

const SOLICITUD_FIELDS = new Set([
  "id_tipo",
  "origen",
  "observaciones",
  "expedientes",
]);

/**
 * Valida y normaliza los datos de negocio de una solicitud.
 *
 * Cada expediente es { id_expediente, observaciones? } para uno ya registrado, o
 * { iue?, ficha?, nro_archivo?, id_juzgado, observaciones? } con sus datos.
 *
 * @returns {{ errors: string[], data: {
 *   id_tipo: number, origen: string, observaciones: string|null,
 *   expedientes: Array<{ id_expediente: number, observaciones: string|null }
 *     | { datos: object, observaciones: string|null }>
 * } }}
 */
function validateSolicitud(body) {
  const errors = [];

  if (!isPlainObject(body)) {
    errors.push("El cuerpo de la solicitud debe ser un objeto");
    return { errors, data: null };
  }

  checkUnknownFields(body, SOLICITUD_FIELDS, "", errors);

  if (!isPositiveInt(body.id_tipo)) {
    errors.push("id_tipo es obligatorio y debe ser un entero positivo");
  }

  // Quien pide la solicitud (p. ej. "Juzgado 3")
  const origen = typeof body.origen === "string" ? body.origen.trim() : "";
  if (!origen || origen.length > ORIGEN_MAX_LENGTH) {
    errors.push(`origen es obligatorio y admite hasta ${ORIGEN_MAX_LENGTH} caracteres`);
  }

  const data = {
    id_tipo: body.id_tipo,
    origen,
    observaciones: readOptionalString(
      body.observaciones,
      "observaciones",
      OBSERVACIONES_MAX_LENGTH,
      errors
    ),
    expedientes: validateExpedientes(body.expedientes, errors, LIMITE_EXPEDIENTES),
  };

  return { errors, data };
}

/**
 * Valida el id de la solicitud (viene en la URL, siempre como texto) y el
 * id del nuevo estado (viene en el cuerpo).
 *
 * @returns {{ errors: string[], data: { id_solicitud: number, id_estado: number } }}
 */
function validateUpdateEstado(id, body) {
  const errors = [];
  const id_solicitud = Number(id);

  if (!/^[1-9]\d*$/.test(id) || !isPositiveInt(id_solicitud)) {
    errors.push("id debe ser un entero positivo");
  }

  const id_estado = isPlainObject(body) ? body.id_estado : undefined;
  if (!isPositiveInt(id_estado)) {
    errors.push("id_estado debe ser un entero positivo");
  }

  return { errors, data: { id_solicitud, id_estado } };
}

function validateSolicitudId(id) {
  const errors = [];
  const id_solicitud = Number(id);

  if (
    typeof id !== "string" ||
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(id_solicitud) ||
    id_solicitud > INT4_MAX
  ) {
    errors.push("id debe ser un entero positivo");
  }

  return { errors, data: { id_solicitud } };
}

const FECHA_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Los dias del rango se interpretan en hora de Uruguay (UTC-3, sin horario de verano)
const OFFSET_URUGUAY = "-03:00";
const MS_POR_DIA = 24 * 60 * 60 * 1000;

// Devuelve el instante en que empieza el dia indicado (YYYY-MM-DD) en hora de
// Uruguay, null si no se envio, o undefined (y agrega un error) si es invalido
function readFechaDia(value, field, errors) {
  if (value === undefined) {
    return null;
  }

  // Descarta fechas con formato correcto pero inexistentes (p. ej. 2026-02-30)
  const esFechaReal =
    typeof value === "string" &&
    FECHA_PATTERN.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

  if (!esFechaReal) {
    errors.push(`${field} debe ser una fecha valida con formato YYYY-MM-DD`);
    return undefined;
  }

  return new Date(`${value}T00:00:00${OFFSET_URUGUAY}`);
}

/**
 * Valida el rango de fechas (query string) de las metricas. Ambos extremos son
 * opcionales e inclusivos.
 *
 * @returns {{ errors: string[], data: {
 *   fecha_desde: string|null, fecha_hasta: string|null,
 *   desde: Date|null, hastaExclusivo: Date|null
 * } }} desde y hastaExclusivo delimitan el rango como instantes: [desde, hastaExclusivo)
 */
function validateMetricasQuery(query) {
  const errors = [];
  const { fecha_desde, fecha_hasta } = query ?? {};

  const desde = readFechaDia(fecha_desde, "fecha_desde", errors);
  const hasta = readFechaDia(fecha_hasta, "fecha_hasta", errors);

  if (desde && hasta && desde > hasta) {
    errors.push("fecha_desde no puede ser posterior a fecha_hasta");
  }

  return {
    errors,
    data: {
      fecha_desde: fecha_desde ?? null,
      fecha_hasta: fecha_hasta ?? null,
      desde: desde ?? null,
      // fecha_hasta es inclusiva: el rango termina al empezar el dia siguiente
      hastaExclusivo: hasta ? new Date(hasta.getTime() + MS_POR_DIA) : null,
    },
  };
}

/**
 * Valida la edicion de una solicitud (PATCH /solicitudes/:id). Todos los campos
 * son opcionales, pero debe enviarse al menos uno; solo cambian los enviados.
 *
 * Si se envia expedientes, es la lista completa de la solicitud: los vinculados
 * que no esten en la lista se desvinculan y las observaciones de cada vinculo se
 * reemplazan por las enviadas. Cada expediente es { id_expediente, observaciones?,
 * iue?, ficha?, nro_archivo?, id_juzgado? } para uno ya registrado (los datos
 * enviados se corrigen en el expediente) o { iue?, ficha?, nro_archivo?, id_juzgado,
 * observaciones? } para agregar uno por sus datos, igual que en el alta.
 *
 * @returns {{ errors: string[], data: { id_solicitud: number, cambios: object } }}
 */
function validateUpdateSolicitud(id, body) {
  const { errors, data } = validateSolicitudId(id);
  const cambios = {};

  if (!isPlainObject(body)) {
    errors.push("El cuerpo de la solicitud debe ser un objeto");
    return { errors, data: { ...data, cambios } };
  }

  checkUnknownFields(body, SOLICITUD_FIELDS, "", errors);

  if (Object.hasOwn(body, "id_tipo")) {
    if (isPositiveInt(body.id_tipo)) {
      cambios.id_tipo = body.id_tipo;
    } else {
      errors.push("id_tipo debe ser un entero positivo");
    }
  }

  if (Object.hasOwn(body, "origen")) {
    const origen = typeof body.origen === "string" ? body.origen.trim() : "";
    if (!origen || origen.length > ORIGEN_MAX_LENGTH) {
      errors.push(`origen no puede quedar vacio y admite hasta ${ORIGEN_MAX_LENGTH} caracteres`);
    } else {
      cambios.origen = origen;
    }
  }

  if (Object.hasOwn(body, "observaciones")) {
    cambios.observaciones = readOptionalString(
      body.observaciones,
      "observaciones",
      OBSERVACIONES_MAX_LENGTH,
      errors
    );
  }

  if (Object.hasOwn(body, "expedientes")) {
    cambios.expedientes = validateExpedientes(body.expedientes, errors, {
      ...LIMITE_EXPEDIENTES,
      edicion: true,
    });
  }

  if (![...SOLICITUD_FIELDS].some((field) => Object.hasOwn(body, field))) {
    errors.push(
      `Debe enviarse al menos un campo a modificar: ${[...SOLICITUD_FIELDS].join(", ")}`
    );
  }

  return { errors, data: { ...data, cambios } };
}

// Parametros aceptados por el listado de solicitudes (GET /solicitudes)
const LIST_QUERY_FIELDS = new Set([
  "page",
  "limit",
  "id_solicitud",
  "id_estado",
  "fecha_desde",
  "fecha_hasta",
  "id_juzgado",
  "iue",
  "nro_archivo",
]);
const LIST_MAX_LIMIT = 100;
const MAX_ESTADOS_FILTRO = 10;

// Entero positivo recibido como texto (los parametros de la URL siempre son texto)
function readIdParam(value, field, errors) {
  if (value === undefined) {
    return null;
  }

  const numero = Number(value);
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value) || numero > INT4_MAX) {
    errors.push(`${field} debe ser un entero positivo`);
    return null;
  }

  return numero;
}

// id_estado admite varios estados: separados por coma (?id_estado=1,2) o
// repitiendo el parametro (?id_estado=1&id_estado=2)
function readEstados(value, errors) {
  if (value === undefined) {
    return null;
  }

  const partes = (Array.isArray(value) ? value : [value]).flatMap((item) =>
    typeof item === "string" ? item.split(",") : [item]
  );
  const ids = partes.map((parte) =>
    typeof parte === "string" ? readIdParam(parte.trim(), "id_estado", []) : null
  );

  if (ids.length === 0 || ids.some((id) => id === null)) {
    errors.push("id_estado debe ser uno o varios enteros positivos separados por coma");
    return null;
  }
  if (ids.length > MAX_ESTADOS_FILTRO) {
    errors.push(`id_estado admite hasta ${MAX_ESTADOS_FILTRO} estados`);
    return null;
  }

  return [...new Set(ids)];
}

/**
 * Valida la paginacion y los filtros del listado de solicitudes (CU-17) y de la
 * busqueda por expediente (CU-14). Todos los filtros son opcionales y se
 * combinan: una solicitud aparece si cumple todos los enviados.
 *
 * - id_solicitud: numero exacto de la solicitud
 * - id_estado: uno o varios estados (1,2 o repitiendo el parametro)
 * - fecha_desde / fecha_hasta: rango de fecha_inicio (YYYY-MM-DD, inclusivo,
 *   en hora de Uruguay)
 * - id_juzgado, iue, nro_archivo: la solicitud debe contener un expediente que
 *   cumpla todos los enviados. El numero de archivo se repite entre juzgados:
 *   solo, busca en todos; con id_juzgado, identifica un expediente.
 *
 * Un parametro desconocido devuelve error: un nombre mal escrito no debe
 * devolver el listado sin filtrar como si estuviera filtrado.
 */
function validateListSolicitudes(query) {
  const errors = [];
  const params = query ?? {};

  const unknownParams = Object.keys(params).filter((key) => !LIST_QUERY_FIELDS.has(key));
  if (unknownParams.length > 0) {
    errors.push(`Parametros no permitidos: ${unknownParams.join(", ")}`);
  }

  // Salvo id_estado, cada parametro se envia una sola vez
  const repetidos = Object.keys(params).filter(
    (key) => key !== "id_estado" && LIST_QUERY_FIELDS.has(key) && Array.isArray(params[key])
  );
  if (repetidos.length > 0) {
    errors.push(`Parametros repetidos: ${repetidos.join(", ")}`);
    return { errors, data: null };
  }

  const page = params.page === undefined ? 1 : readIdParam(params.page, "page", errors);
  const limit = params.limit === undefined ? 10 : readIdParam(params.limit, "limit", errors);
  if (limit !== null && limit > LIST_MAX_LIMIT) {
    errors.push(`limit admite hasta ${LIST_MAX_LIMIT}`);
  }

  const { desde, hastaExclusivo } = readRangoFechas(params, errors);

  const filtros = {
    id_solicitud: readIdParam(params.id_solicitud, "id_solicitud", errors),
    estados: readEstados(params.id_estado, errors),
    desde,
    hastaExclusivo,
    id_juzgado: readIdParam(params.id_juzgado, "id_juzgado", errors),
    iue: params.iue === undefined ? null : normalizeIue(params.iue, "iue", errors),
    nro_archivo: readOptionalString(
      params.nro_archivo,
      "nro_archivo",
      EXPEDIENTE_CAMPO_MAX_LENGTH,
      errors
    ),
  };

  // Un filtro enviado vacio (?iue=) probablemente es un error del formulario:
  // ignorarlo devolveria resultados sin filtrar
  for (const campo of ["iue", "nro_archivo"]) {
    if (typeof params[campo] === "string" && params[campo].trim() === "") {
      errors.push(`${campo} no puede estar vacio`);
    }
  }

  return { errors, data: { page, limit, filtros } };
}

module.exports = {
  validateSolicitud,
  validateUpdateEstado,
  validateSolicitudId,
  validateMetricasQuery,
  validateUpdateSolicitud,
  validateListSolicitudes,
};
