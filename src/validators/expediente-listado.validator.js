// Validacion de los parametros del listado de expedientes (GET /expedientes). Va aparte
// de expediente.validator porque query.validator depende de ese modulo.

const { readIdParam, checkQueryParams, readPaginacion } = require("./query.validator");
const {
  EXPEDIENTE_CAMPO_MAX_LENGTH,
  readOptionalString,
  sinEspaciosEnBarra,
} = require("./expediente.validator");

const LIST_QUERY_FIELDS = new Set([
  "page",
  "limit",
  "iue",
  "nro_archivo",
  "ficha",
  "id_juzgado",
]);

// Texto a buscar dentro del campo, sin los ceros del comienzo: buscar "1/1997" encuentra
// tambien "001/1997", pero no al reves. Un filtro enviado vacio (?iue=) es un error:
// ignorarlo devolveria el listado sin filtrar
function readTextoParcial(value, field, errors) {
  if (typeof value === "string" && value.trim() === "") {
    errors.push(`${field} no puede estar vacio`);
    return null;
  }
  const texto = readOptionalString(value, field, EXPEDIENTE_CAMPO_MAX_LENGTH, errors);
  return texto && texto.replace(/^0+(?=\d)/, "");
}

// El IUE puede venir incompleto, asi que no se exige su formato. Se le quitan los
// espacios y los ceros a la izquierda del numero porque se guarda sin ellos (ver normalizeIue)
function readIueParcial(value, errors) {
  const texto = readTextoParcial(value, "iue", errors);
  return texto && texto.replace(/\s+/g, "").replace(/(^|-)0+(?=\d)/g, "$1");
}

/**
 * Valida la paginacion y los filtros del listado de expedientes. Todos los filtros son
 * opcionales y se combinan: un expediente aparece si cumple todos los enviados.
 *
 * - id_juzgado: juzgado exacto
 * - iue, nro_archivo, ficha: texto incluido en el campo, no hace falta que este completo
 *
 * @returns {{ errors: string[], data: { page: number, limit: number, filtros: {
 *   iue: string|null, nro_archivo: string|null, ficha: string|null, id_juzgado: number|null
 * } }|null }}
 */
function validateListExpedientes(query) {
  const errors = [];
  const params = query ?? {};

  if (!checkQueryParams(params, LIST_QUERY_FIELDS, errors)) {
    return { errors, data: null };
  }

  const { page, limit } = readPaginacion(params, errors);

  const nro_archivo = readTextoParcial(params.nro_archivo, "nro_archivo", errors);
  const filtros = {
    iue: readIueParcial(params.iue, errors),
    nro_archivo: nro_archivo && sinEspaciosEnBarra(nro_archivo),
    ficha: readTextoParcial(params.ficha, "ficha", errors),
    id_juzgado: readIdParam(params.id_juzgado, "id_juzgado", errors),
  };

  return { errors, data: { page, limit, filtros } };
}

module.exports = { validateListExpedientes };
