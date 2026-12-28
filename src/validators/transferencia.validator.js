// Validacion de formato de una transferencia. No accede a la base: la existencia
// del juzgado y de los expedientes la verifica transferencia.service.

const { readFechaDia, readRangoFechas } = require("../utils/fechas");
const { readIdParam, checkQueryParams, readPaginacion } = require("./query.validator");
const {
  OBSERVACIONES_MAX_LENGTH,
  isPlainObject,
  isPositiveInt,
  checkUnknownFields,
  readOptionalString,
  validateExpedientes,
} = require("./expediente.validator");

const USUARIO_RECEPTOR_MAX_LENGTH = 150;

const TRANSFERENCIA_FIELDS = new Set([
  "fecha",
  "usuario_receptor",
  "observaciones",
  "id_juzgado",
  "expedientes",
]);

// Si el id_juzgado de la transferencia es invalido (ya se informo), los expedientes
// se validan con este, solo para revisar su formato sin repetir el error en cada uno
const ID_JUZGADO_PROVISORIO = 1;

// Los expedientes indicados por sus datos son del juzgado de la transferencia: no
// hace falta repetir id_juzgado en cada uno, y si se indica debe coincidir.
// id_juzgado es undefined si el de la transferencia es invalido.
function conJuzgadoDeLaTransferencia(expedientes, id_juzgado, errors) {
  if (!Array.isArray(expedientes)) {
    return expedientes;
  }

  return expedientes.map((item, index) => {
    if (!isPlainObject(item) || Object.hasOwn(item, "id_expediente")) {
      return item;
    }
    if (
      id_juzgado !== undefined &&
      Object.hasOwn(item, "id_juzgado") &&
      item.id_juzgado !== id_juzgado
    ) {
      errors.push(
        `expedientes[${index}].id_juzgado debe ser el de la transferencia o no indicarse`
      );
    }
    return { ...item, id_juzgado: id_juzgado ?? ID_JUZGADO_PROVISORIO };
  });
}

/**
 * Valida y normaliza una transferencia a confirmar (POST /transferencias). Es la
 * misma forma que el borrador que devuelve la extraccion, ya revisado por el usuario.
 *
 * Cada expediente es { id_expediente, observaciones? } para uno ya registrado, o
 * { iue?, ficha?, nro_archivo?, observaciones? } con sus datos (el juzgado es el de
 * la transferencia).
 *
 * @returns {{ errors: string[], data: {
 *   fecha: Date|null, usuario_receptor: string, observaciones: string|null,
 *   id_juzgado: number,
 *   expedientes: Array<{ id_expediente: number, observaciones: string|null }
 *     | { datos: object, observaciones: string|null }>
 * } }}
 */
function validateTransferencia(body) {
  const errors = [];

  if (!isPlainObject(body)) {
    errors.push("El cuerpo de la transferencia debe ser un objeto");
    return { errors, data: null };
  }

  checkUnknownFields(body, TRANSFERENCIA_FIELDS, "", errors);

  const idJuzgadoValido = isPositiveInt(body.id_juzgado);
  if (!idJuzgadoValido) {
    errors.push("id_juzgado es obligatorio y debe ser un entero positivo");
  }

  const usuario_receptor =
    typeof body.usuario_receptor === "string" ? body.usuario_receptor.trim() : "";
  if (!usuario_receptor || usuario_receptor.length > USUARIO_RECEPTOR_MAX_LENGTH) {
    errors.push(
      `usuario_receptor es obligatorio y admite hasta ${USUARIO_RECEPTOR_MAX_LENGTH} caracteres`
    );
  }

  // Fecha de la transferencia segun el archivo (YYYY-MM-DD). Sin fecha, se usa la actual
  const fecha = readFechaDia(body.fecha ?? undefined, "fecha", errors);
  if (fecha && fecha > new Date()) {
    errors.push("fecha no puede ser futura");
  }

  const expedientes = validateExpedientes(
    conJuzgadoDeLaTransferencia(
      body.expedientes,
      idJuzgadoValido ? body.id_juzgado : undefined,
      errors
    ),
    // Una transferencia no tiene limite de expedientes
    errors
  );

  return {
    errors,
    data: {
      fecha: fecha ?? null,
      usuario_receptor,
      observaciones: readOptionalString(
        body.observaciones,
        "observaciones",
        OBSERVACIONES_MAX_LENGTH,
        errors
      ),
      id_juzgado: body.id_juzgado,
      expedientes,
    },
  };
}

// Campos que acompañan al archivo en POST /transferencias/extraccion. Llegan como texto
// (multipart/form-data). id_juzgado es opcional: el juzgado que eligio el usuario
function validateExtraccion(body) {
  const errors = [];
  const valor = body?.id_juzgado;
  if (valor === undefined || valor === "") {
    return { errors, data: { id_juzgado: null } };
  }

  const id_juzgado = /^\d+$/.test(valor) ? Number(valor) : NaN;
  if (!isPositiveInt(id_juzgado)) {
    errors.push("id_juzgado debe ser un entero positivo");
  }
  return { errors, data: { id_juzgado } };
}

// Parametros aceptados por el listado de transferencias (GET /transferencias)
const LIST_QUERY_FIELDS = new Set(["page", "limit", "id_juzgado", "fecha_desde", "fecha_hasta"]);

/**
 * Valida la paginacion y los filtros del listado de transferencias. Los filtros son
 * opcionales y se combinan: una transferencia aparece si cumple todos los enviados.
 *
 * - id_juzgado: juzgado que transfiere
 * - fecha_desde / fecha_hasta: rango de la fecha de la transferencia (YYYY-MM-DD,
 *   inclusivo, en hora de Uruguay)
 *
 * Un parametro desconocido, repetido o vacio devuelve error.
 */
function validateListTransferencias(query) {
  const errors = [];
  const params = query ?? {};

  if (!checkQueryParams(params, LIST_QUERY_FIELDS, errors)) {
    return { errors, data: null };
  }

  const { page, limit } = readPaginacion(params, errors);
  const { desde, hastaExclusivo } = readRangoFechas(params, errors);

  const filtros = {
    id_juzgado: readIdParam(params.id_juzgado, "id_juzgado", errors),
    desde,
    hastaExclusivo,
  };

  return { errors, data: { page, limit, filtros } };
}

// Id de la URL (/transferencias/:id/...)
function validateTransferenciaId(id) {
  const errors = [];
  const id_transferencia = readIdParam(id, "id", errors);

  return { errors, data: { id_transferencia } };
}

module.exports = {
  validateTransferencia,
  validateExtraccion,
  validateListTransferencias,
  validateTransferenciaId,
};
