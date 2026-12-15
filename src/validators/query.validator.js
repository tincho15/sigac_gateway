// Lectura de los parametros de la URL (query string) de los listados. Comun a los
// listados de solicitudes y de transferencias.

const { INT4_MAX } = require("./expediente.validator");

const LIST_DEFAULT_LIMIT = 10;
const LIST_MAX_LIMIT = 100;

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

// Rechaza los parametros desconocidos (un nombre mal escrito no debe devolver el
// listado sin filtrar como si estuviera filtrado) y los repetidos, salvo los de
// `repetibles`. Devuelve false si hay repetidos: su valor es una lista y no se puede
// seguir validando.
function checkQueryParams(params, permitidos, errors, { repetibles = [] } = {}) {
  const desconocidos = Object.keys(params).filter((key) => !permitidos.has(key));
  if (desconocidos.length > 0) {
    errors.push(`Parametros no permitidos: ${desconocidos.join(", ")}`);
  }

  const repetidos = Object.keys(params).filter(
    (key) => !repetibles.includes(key) && permitidos.has(key) && Array.isArray(params[key])
  );
  if (repetidos.length > 0) {
    errors.push(`Parametros repetidos: ${repetidos.join(", ")}`);
    return false;
  }

  return true;
}

// page y limit de un listado: por defecto, la primera pagina de 10
function readPaginacion(params, errors) {
  const page = params.page === undefined ? 1 : readIdParam(params.page, "page", errors);
  const limit =
    params.limit === undefined ? LIST_DEFAULT_LIMIT : readIdParam(params.limit, "limit", errors);
  if (limit !== null && limit > LIST_MAX_LIMIT) {
    errors.push(`limit admite hasta ${LIST_MAX_LIMIT}`);
  }

  return { page, limit };
}

module.exports = { readIdParam, checkQueryParams, readPaginacion };
