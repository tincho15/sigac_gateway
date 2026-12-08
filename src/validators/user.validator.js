const EMAIL_MAX_LENGTH = 150;
const NOMBRE_MAX_LENGTH = 100;
const INT4_MAX = 2147483647;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 72;
const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;
const UPDATE_FIELDS = new Set(["email", "nombre", "id_rol", "activo"]);

// El indice unico distingue mayusculas: se normaliza para no duplicar el mismo email
function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function validateEmail(normalizedEmail, errors) {
  if (
    !EMAIL_PATTERN.test(normalizedEmail) ||
    normalizedEmail.length > EMAIL_MAX_LENGTH
  ) {
    errors.push(`email debe ser valido y tener hasta ${EMAIL_MAX_LENGTH} caracteres`);
  }
}

function validatePassword(password, errors) {
  if (typeof password !== "string" || !password.trim()) {
    errors.push("La contraseña es obligatoria");
    return;
  }

  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres`);
  }

  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    errors.push(`La contraseña no puede superar los ${PASSWORD_MAX_BYTES} bytes`);
  }

  if (!PASSWORD_PATTERN.test(password)) {
    errors.push("La contraseña debe contener al menos una mayúscula, una minúscula y un número");
  }
}

function validateChangePassword(body) {
  const { currentPassword, newPassword } = body ?? {};
  const errors = [];

  validatePassword(newPassword, errors);

  if (
    currentPassword !== undefined &&
    typeof currentPassword !== "string"
  ) {
    errors.push("currentPassword debe ser una cadena de texto");
  }

  return {
    errors,
    data: { currentPassword, newPassword },
  };
}

function validateCreateUser(body) {
  const { email, nombre, id_rol } = body ?? {};
  const errors = [];

  const normalizedEmail = normalizeEmail(email);
  const normalizedNombre = typeof nombre === "string" ? nombre.trim() : "";

  validateEmail(normalizedEmail, errors);

  if (!normalizedNombre || normalizedNombre.length > NOMBRE_MAX_LENGTH) {
    errors.push(`nombre es obligatorio y admite hasta ${NOMBRE_MAX_LENGTH} caracteres`);
  }

  if (!Number.isInteger(id_rol) || id_rol < 1 || id_rol > INT4_MAX) {
    errors.push("id_rol debe ser un entero positivo");
  }

  return {
    errors,
    data: { email: normalizedEmail, nombre: normalizedNombre, id_rol },
  };
}


function validateUpdateUser(id, body) {
  const errors = [];
  const id_usuario = Number(id);

  if (
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(id_usuario) ||
    id_usuario > INT4_MAX
  ) {
    errors.push("id debe ser un entero positivo");
  }

  const isObject =
    body !== null && typeof body === "object" && !Array.isArray(body);
  if (!isObject) {
    errors.push("El cuerpo de la solicitud debe ser un objeto");
    return { errors, data: { id_usuario, updates: {} } };
  }

  const keys = Object.keys(body);
  const unknownFields = keys.filter((key) => !UPDATE_FIELDS.has(key));
  if (unknownFields.length > 0) {
    errors.push(`Campos no permitidos: ${unknownFields.join(", ")}`);
  }
  if (keys.length === 0) {
    errors.push("Debe indicar al menos un campo para actualizar");
  }

  const updates = {};
  if (Object.hasOwn(body, "email")) {
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL_PATTERN.test(email) || email.length > EMAIL_MAX_LENGTH) {
      errors.push(
        `email debe ser valido y tener hasta ${EMAIL_MAX_LENGTH} caracteres`
      );
    } else {
      updates.email = email;
    }
  }

  if (Object.hasOwn(body, "nombre")) {
    const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
    if (!nombre || nombre.length > NOMBRE_MAX_LENGTH) {
      errors.push(
        `nombre es obligatorio y admite hasta ${NOMBRE_MAX_LENGTH} caracteres`
      );
    } else {
      updates.nombre = nombre;
    }
  }

  if (Object.hasOwn(body, "id_rol")) {
    if (
      !Number.isInteger(body.id_rol) ||
      body.id_rol < 1 ||
      body.id_rol > INT4_MAX
    ) {
      errors.push("id_rol debe ser un entero positivo");
    } else {
      updates.id_rol = body.id_rol;
    }
  }

  if (Object.hasOwn(body, "activo")) {
    if (typeof body.activo !== "boolean") {
      errors.push("activo debe ser un valor booleano");
    } else {
      updates.activo = body.activo;
    }
  }

  return { errors, data: { id_usuario, updates } };
}


function validateResetPassword(body) {
  const { email } = body ?? {};
  const errors = [];

  const normalizedEmail = normalizeEmail(email);
  validateEmail(normalizedEmail, errors);

  return { errors, data: { email: normalizedEmail } };
}

// Mismos parametros y formato que las metricas generales (GET /solicitudes/metricas)
const FECHA_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Los dias se interpretan en hora de Uruguay (UTC-3, sin horario de verano)
const OFFSET_URUGUAY = "-03:00";
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const METRICS_QUERY_FIELDS = new Set(["fecha_desde", "fecha_hasta"]);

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
 * Metricas de un usuario: id en la ruta y rango de fechas opcional en la query
 * (?fecha_desde=YYYY-MM-DD&fecha_hasta=YYYY-MM-DD). Ambos extremos son
 * opcionales e inclusivos.
 *
 * @returns {{ errors: string[], data: {
 *   id_usuario: number, fecha_desde: string|null, fecha_hasta: string|null,
 *   desde: Date|null, hastaExclusivo: Date|null
 * } }} desde y hastaExclusivo delimitan el rango como instantes: [desde, hastaExclusivo)
 */
function validateUserMetrics(id, query) {
  const errors = [];
  const id_usuario = Number(id);

  if (
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(id_usuario) ||
    id_usuario > INT4_MAX
  ) {
    errors.push("id debe ser un entero positivo");
  }

  // Un parametro mal escrito no se ignora: devolveria metricas sin filtrar
  // como si estuvieran filtradas
  const params = query ?? {};
  const unknownParams = Object.keys(params).filter(
    (key) => !METRICS_QUERY_FIELDS.has(key)
  );
  if (unknownParams.length > 0) {
    errors.push(`Parametros no permitidos: ${unknownParams.join(", ")}`);
  }

  const { fecha_desde, fecha_hasta } = params;
  const desde = readFechaDia(fecha_desde, "fecha_desde", errors);
  const hasta = readFechaDia(fecha_hasta, "fecha_hasta", errors);

  if (desde && hasta && desde > hasta) {
    errors.push("fecha_desde no puede ser posterior a fecha_hasta");
  }

  return {
    errors,
    data: {
      id_usuario,
      fecha_desde: fecha_desde ?? null,
      fecha_hasta: fecha_hasta ?? null,
      desde: desde ?? null,
      // fecha_hasta es inclusiva: el rango termina al empezar el dia siguiente
      hastaExclusivo: hasta ? new Date(hasta.getTime() + MS_POR_DIA) : null,
    },
  };
}

module.exports = {
  validateCreateUser,
  validateResetPassword,
  validateChangePassword,
  validateUpdateUser,
  validateUserMetrics,
};