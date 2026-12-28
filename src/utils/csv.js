// Armado de archivos CSV para descargar (p. ej. la exportacion de una transferencia).
//
// Se abren bien en Excel y LibreOffice con la configuracion en español:
// - separador punto y coma (con coma decimal, Excel espera ";" y no ",")
// - UTF-8 con BOM, para que se vean bien los tildes y las ñ
// - fin de linea CRLF, como indica el RFC 4180

const SEPARADOR = ";";
const FIN_DE_LINEA = "\r\n";
const BOM = "\uFEFF";

// Caracteres con los que una planilla interpreta la celda como formula. Un dato que
// empieza asi (cargado desde un archivo del juzgado) podria ejecutar una formula al
// abrir el CSV: se antepone un apostrofo para que se muestre como texto (OWASP)
const INICIO_DE_FORMULA = /^[=+\-@\t\r]/;

// Hay que encerrar el valor entre comillas si tiene el separador, comillas o saltos
const NECESITA_COMILLAS = /[";\r\n]/;

function celdaCsv(valor) {
  if (valor === null || valor === undefined) {
    return "";
  }

  let texto = String(valor);
  if (INICIO_DE_FORMULA.test(texto)) {
    texto = `'${texto}`;
  }
  return NECESITA_COMILLAS.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

// encabezados: lista de titulos. filas: lista de listas de valores, en el mismo orden
function toCsv(encabezados, filas) {
  const lineas = [encabezados, ...filas].map((fila) => fila.map(celdaCsv).join(SEPARADOR));
  return BOM + lineas.join(FIN_DE_LINEA) + FIN_DE_LINEA;
}

module.exports = { celdaCsv, toCsv };
