// Validacion de formato de los expedientes, compartida por solicitudes y
// transferencias. No accede a la base: la existencia de juzgados y expedientes la
// verifica expediente.service.

const INT4_MAX = 2147483647;
const OBSERVACIONES_MAX_LENGTH = 2000;
const EXPEDIENTE_CAMPO_MAX_LENGTH = 50;
const IUE_ANIO_MINIMO = 1900;

// IUE (Identificador Unico de Expediente): sede-numero/anio, p. ej. 2-12345/2024
const IUE_PATTERN = /^(\d{1,4})-(\d{1,8})\/(\d{4})$/;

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
// Datos de un expediente ya registrado que se pueden corregir
const EXPEDIENTE_CAMBIOS_FIELDS = new Set([...EXPEDIENTE_IDENTIFICADORES, "id_juzgado"]);
// En la edicion, un expediente ya registrado puede traer ademas los datos a corregir
const EXPEDIENTE_EDICION_FIELDS = new Set([
  "id_expediente",
  "observaciones",
  ...EXPEDIENTE_CAMBIOS_FIELDS,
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

  // PostgreSQL no admite el caracter nulo en un texto
  if (value.includes("\0")) {
    errors.push(`${field} contiene caracteres no permitidos`);
    return null;
  }

  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    errors.push(`${field} admite hasta ${maxLength} caracteres`);
    return null;
  }

  return trimmed || null;
}

// "5 / 1999" y "5/1999" son el mismo numero de archivo: se usa sin esos espacios
function sinEspaciosEnBarra(texto) {
  return texto.replace(/\s*\/\s*/g, "/");
}

function readNroArchivo(value, field, errors) {
  const texto = readOptionalString(value, field, EXPEDIENTE_CAMPO_MAX_LENGTH, errors);
  return texto && sinEspaciosEnBarra(texto);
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
    nro_archivo: readNroArchivo(item.nro_archivo, `${prefix}.nro_archivo`, errors),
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

// Datos a corregir de un expediente ya registrado: solo los campos enviados (null borra
// un identificador). prefix se antepone al nombre del campo en los errores
function readCambiosExpediente(item, prefix, errors) {
  const cambios = {};

  if (Object.hasOwn(item, "iue")) {
    cambios.iue = normalizeIue(item.iue, `${prefix}iue`, errors);
  }
  if (Object.hasOwn(item, "ficha")) {
    cambios.ficha = readOptionalString(
      item.ficha,
      `${prefix}ficha`,
      EXPEDIENTE_CAMPO_MAX_LENGTH,
      errors
    );
  }
  if (Object.hasOwn(item, "nro_archivo")) {
    cambios.nro_archivo = readNroArchivo(item.nro_archivo, `${prefix}nro_archivo`, errors);
  }
  if (Object.hasOwn(item, "id_juzgado")) {
    if (isPositiveInt(item.id_juzgado)) {
      cambios.id_juzgado = item.id_juzgado;
    } else {
      errors.push(`${prefix}id_juzgado debe ser un entero positivo`);
    }
  }

  return cambios;
}

/**
 * Valida la edicion de un expediente (PATCH /expedientes/:id). Todos los campos son
 * opcionales, pero debe enviarse al menos uno; solo cambian los enviados.
 *
 * @returns {{ errors: string[], data: { id_expediente: number, cambios: object } }}
 */
function validateUpdateExpediente(id, body) {
  const errors = [];
  const id_expediente = Number(id);

  if (!/^[1-9]\d*$/.test(id) || !isPositiveInt(id_expediente)) {
    errors.push("id debe ser un entero positivo");
  }

  if (!isPlainObject(body)) {
    errors.push("El cuerpo de la solicitud debe ser un objeto");
    return { errors, data: { id_expediente, cambios: {} } };
  }

  checkUnknownFields(body, EXPEDIENTE_CAMBIOS_FIELDS, "", errors);
  const cambios = readCambiosExpediente(body, "", errors);

  const campos = [...EXPEDIENTE_CAMBIOS_FIELDS];
  if (!campos.some((campo) => Object.hasOwn(body, campo))) {
    errors.push(`Debe enviarse al menos un campo a modificar: ${campos.join(", ")}`);
  }

  return { errors, data: { id_expediente, cambios } };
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

  const cambios = readCambiosExpediente(item, `${prefix}.`, errors);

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
// max y entidad definen el limite de expedientes y como se nombra en el mensaje.
// Sin max no hay limite
function validateExpedientes(
  expedientes,
  errors,
  { edicion = false, max, entidad } = {}
) {
  if (!Array.isArray(expedientes) || expedientes.length === 0) {
    errors.push("expedientes es obligatorio y debe tener al menos un expediente");
    return [];
  }
  if (max !== undefined && expedientes.length > max) {
    errors.push(`${entidad} admite hasta ${max} expedientes`);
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

module.exports = {
  INT4_MAX,
  OBSERVACIONES_MAX_LENGTH,
  EXPEDIENTE_CAMPO_MAX_LENGTH,
  isPlainObject,
  isPositiveInt,
  checkUnknownFields,
  readOptionalString,
  sinEspaciosEnBarra,
  readNroArchivo,
  normalizeIue,
  validateExpedientes,
  validateUpdateExpediente,
};
