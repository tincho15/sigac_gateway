// Armado del borrador que revisa el usuario a partir de los datos leidos de un archivo.
// Compartido por transferencias y solicitudes.

const { normalizeIue } = require("../validators/expediente.validator");

// Por debajo de esta confianza, un dato extraido se marca para que el usuario lo revise
const UMBRAL_CONFIANZA = 0.8;

// Si el IUE extraido es valido, su forma canonica; si no, el texto tal cual, para
// que el usuario vea lo que se leyo y lo corrija. Devuelve { iue, valido }
function iueParaBorrador(valor) {
  if (valor === null) {
    return { iue: null, valido: false };
  }
  const errores = [];
  const normalizado = normalizeIue(valor, "iue", errores);
  return errores.length === 0
    ? { iue: normalizado, valido: true }
    : { iue: valor, valido: false };
}

// Advertencias por los campos leidos con baja confianza
function advertirConfianza(campos, prefijo, advertencias) {
  for (const [nombre, { valor, confianza }] of Object.entries(campos)) {
    if (valor !== null && confianza !== null && confianza < UMBRAL_CONFIANZA) {
      advertencias.push(
        `${prefijo}${nombre}: lectura dudosa (confianza ${Math.round(confianza * 100)}%), verifíquela`
      );
    }
  }
}

// Solo los campos con valor: el borrador tiene la forma que acepta el alta
function sinVacios(objeto) {
  return Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== null));
}

module.exports = { iueParaBorrador, advertirConfianza, sinVacios };
