// Validacion de formato de los datos de una solicitud. No accede a la base:
// la existencia de tipos, juzgados y expedientes la verifica solicitud.service.

const { readRangoFechas } = require("../utils/fechas");

const INT4_MAX = 2147483647;
const OBSERVACIONES_MAX_LENGTH = 2000;
const ORIGEN_MAX_LENGTH = 50;
const EXPEDIENTE_CAMPO_MAX_LENGTH = 50;
const MAX_EXPEDIENTES = 100;
const IUE_ANIO_MINIMO = 1900;

// IUE (Identificador Unico de Expediente): sede-numero/anio, p. ej. 2-12345/2024
const IUE_PATTERN = /^(\d{1,4})-(\d{1,8})\/(\d{4})$/;

const SOLICITUD_FIELDS = new Set([
  "id_tipo",
  "origen",
  "observaciones",
  "expedientes",
]);
// Un expediente se indica por id (ya registrado) o por sus datos
const EXPEDIENTE_REFERENCIA_FIELDS = new Set(["id_expediente", "observaciones"]);
const EXPEDIENTE_DATOS_FIELDS = new Set([
  "iue",
  "ficha",
  "nro_archivo",
  "id_juzgado",
  "observaciones",
]);
const EXPEDIENTE_IDENTIFICADORES = ["iue", "ficha", "nro_archivo"];
// En la edicion, un expediente ya registrado puede traer ademas los datos a corregir
const EXPEDIENTE_EDICION_FIELDS = new Set([
  "id_expediente",
  "observaciones",
  ...EXPEDIENTE_IDENTIFICADORES,
  "id_juzgado",
]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPositiveInt(value) {
  return Number.isInteger(value) && value >= 1 && value <= INT4_MAX;
}

function checkUnknownFields(object, allowed, prefix, errors) {
  const unknownFields = Object.keys(object).filter((key) => !allowed.has(key));
  if (unknownFields.length > 0) {
    errors.push(`${prefix}Campos no permitidos: ${unknownFields.join(", ")}`);
  }
}

// Devuelve el texto sin espacios en los extremos, o null si no se envio o queda vacio
function readOptionalString(value, field, maxLength, errors) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    errors.push(`${field} debe ser una cadena de texto`);
    return null;
  }

  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    errors.push(`${field} admite hasta ${maxLength} caracteres`);
    return null;
  }

  return trimmed || null;
}

// Forma canonica del IUE: sin espacios ni ceros a la izquierda, para que
// "0002-012345/2024" y "2-12345/2024" no se registren como expedientes distintos
function normalizeIue(value, field, errors) {
  const raw = readOptionalString(value, field, EXPEDIENTE_CAMPO_MAX_LENGTH, errors);
  if (raw === null) {
    return null;
  }

  const match = IUE_PATTERN.exec(raw.replace(/\s+/g, ""));
  const anio = match ? Number(match[3]) : NaN;
  if (
    !match ||
    anio < IUE_ANIO_MINIMO ||
    anio > new Date().getFullYear()
  ) {
    errors.push(
      `${field} debe tener el formato sede-numero/anio (p. ej. 2-12345/2024)`
    );
    return null;
  }

  return `${Number(match[1])}-${Number(match[2])}/${match[3]}`;
}

function validateExpedienteReferencia(item, prefix, errors) {
  checkUnknownFields(item, EXPEDIENTE_REFERENCIA_FIELDS, `${prefix}: `, errors);

  if (!isPositiveInt(item.id_expediente)) {
    errors.push(`${prefix}.id_expediente debe ser un entero positivo`);
  }

  return {
    id_expediente: item.id_expediente,
    observaciones: readOptionalString(
      item.observaciones,
      `${prefix}.observaciones`,
      OBSERVACIONES_MAX_LENGTH,
      errors
    ),
  };
}

function validateExpedienteDatos(item, prefix, errors) {
  checkUnknownFields(item, EXPEDIENTE_DATOS_FIELDS, `${prefix}: `, errors);

  const errorCount = errors.length;
  const datos = {
    iue: normalizeIue(item.iue, `${prefix}.iue`, errors),
    ficha: readOptionalString(
      item.ficha,
      `${prefix}.ficha`,
      EXPEDIENTE_CAMPO_MAX_LENGTH,
      errors
    ),
    nro_archivo: readOptionalString(
      item.nro_archivo,
      `${prefix}.nro_archivo`,
      EXPEDIENTE_CAMPO_MAX_LENGTH,
      errors
    ),
    id_juzgado: item.id_juzgado,
  };

  // Si algun identificador era invalido ya hay un error mas preciso
  if (
    errors.length === errorCount &&
    EXPEDIENTE_IDENTIFICADORES.every((field) => datos[field] === null)
  ) {
    errors.push(
      `${prefix} debe indicar al menos uno de: ${EXPEDIENTE_IDENTIFICADORES.join(", ")}`
    );
  }

  if (!isPositiveInt(item.id_juzgado)) {
    errors.push(`${prefix}.id_juzgado es obligatorio y debe ser un entero positivo`);
  }

  const observaciones = readOptionalString(
    item.observaciones,
    `${prefix}.observaciones`,
    OBSERVACIONES_MAX_LENGTH,
    errors
  );

  return { datos, observaciones };
}

// Expediente ya registrado, en la edicion de una solicitud. Ademas de las
// observaciones del vinculo, puede corregir sus datos: solo cambian los campos
// enviados y null borra un identificador. Que el expediente conserve al menos un
// identificador lo verifica el service, porque depende de los datos guardados.
function validateExpedienteEdicion(item, prefix, errors) {
  checkUnknownFields(item, EXPEDIENTE_EDICION_FIELDS, `${prefix}: `, errors);

  if (!isPositiveInt(item.id_expediente)) {
    errors.push(`${prefix}.id_expediente debe ser un entero positivo`);
  }

  const cambios = {};

  if (Object.hasOwn(item, "iue")) {
    cambios.iue = normalizeIue(item.iue, `${prefix}.iue`, errors);
  }
  for (const campo of ["ficha", "nro_archivo"]) {
    if (Object.hasOwn(item, campo)) {
      cambios[campo] = readOptionalString(
        item[campo],
        `${prefix}.${campo}`,
        EXPEDIENTE_CAMPO_MAX_LENGTH,
        errors
      );
    }
  }
  if (Object.hasOwn(item, "id_juzgado")) {
    if (isPositiveInt(item.id_juzgado)) {
      cambios.id_juzgado = item.id_juzgado;
    } else {
      errors.push(`${prefix}.id_juzgado debe ser un entero positivo`);
    }
  }

  return {
    id_expediente: item.id_expediente,
    observaciones: readOptionalString(
      item.observaciones,
      `${prefix}.observaciones`,
      OBSERVACIONES_MAX_LENGTH,
      errors
    ),
    cambios,
  };
}

// Clave para detectar el mismo expediente repetido dentro de la solicitud
function expedienteKey(expediente) {
  if (expediente.id_expediente !== undefined) {
    return `id:${expediente.id_expediente}`;
  }

  const { iue, ficha, nro_archivo, id_juzgado } = expediente.datos;
  if (iue) {
    return `iue:${iue}`;
  }
  return `datos:${JSON.stringify([id_juzgado, ficha, nro_archivo])}`;
}

// Con edicion: true, los expedientes indicados por id pueden corregir sus datos
function validateExpedientes(expedientes, errors, { edicion = false } = {}) {
  if (!Array.isArray(expedientes) || expedientes.length === 0) {
    errors.push("expedientes es obligatorio y debe tener al menos un expediente");
    return [];
  }
  if (expedientes.length > MAX_EXPEDIENTES) {
    errors.push(`Una solicitud admite hasta ${MAX_EXPEDIENTES} expedientes`);
    return [];
  }

  const result = [];
  const seen = new Map();

  expedientes.forEach((item, index) => {
    const prefix = `expedientes[${index}]`;

    if (!isPlainObject(item)) {
      errors.push(`${prefix} debe ser un objeto`);
      return;
    }

    const errorCount = errors.length;
    let expediente;
    if (!Object.hasOwn(item, "id_expediente")) {
      expediente = validateExpedienteDatos(item, prefix, errors);
    } else if (edicion) {
      expediente = validateExpedienteEdicion(item, prefix, errors);
    } else {
      expediente = validateExpedienteReferencia(item, prefix, errors);
    }

    if (errors.length > errorCount) {
      return;
    }

    const key = expedienteKey(expediente);
    if (seen.has(key)) {
      errors.push(
        `${prefix} repite el expediente indicado en expedientes[${seen.get(key)}]`
      );
      return;
    }

    seen.set(key, index);
    result.push(expediente);
  });

  return result;
}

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
    expedientes: validateExpedientes(body.expedientes, errors),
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
