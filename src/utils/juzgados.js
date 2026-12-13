// Reconocimiento del juzgado de un texto extraido de un formulario. No accede a la
// base: recibe el catalogo de juzgados ({ id_juzgado, numero, nombre }).

const MAX_SUGERENCIAS = 5;
// Parecido minimo (0 a 1) para sugerir un juzgado por su nombre
const PARECIDO_MINIMO = 0.5;
// Si el turno no coincide, es otro juzgado de la misma sede: se sugiere despues
const FACTOR_OTRO_TURNO = 0.6;
// Parte de los IUE que debe tener el mismo numero de sede para tomarlo como pista
const PROPORCION_SEDE = 0.5;

// Cada formulario abrevia a su manera ("Jdo. Ltdo.", "Juzgado Letrado"): las variantes
// se llevan a una misma palabra
const SINONIMOS = {
  ldo: "letrado",
  ltdo: "letrado",
  letrada: "letrado",
  flia: "familia",
  fam: "familia",
  esp: "especializado",
  especializada: "especializado",
  ejec: "ejecucion",
  vig: "vigilancia",
  sec: "seccion",
  secc: "seccion",
  cap: "capital",
  trib: "tribunal",
  apel: "apelaciones",
  adm: "administrativo",
  adol: "adolescentes",
};

// Palabras que no distinguen un juzgado de otro
const PALABRAS_VACIAS = new Set([
  "jdo", "juz", "juzgado", "dptal", "dpto", "departamental", "departamento",
  "primera", "instancia", "inst", "turno", "t", "to", "er", "do", "ro", "ta", "o", "a",
  "de", "del", "la", "las", "el", "los", "y", "en", "ano", "hasta",
]);

const TURNOS_EN_LETRAS = {
  primer: "1", primero: "1", segundo: "2", tercer: "3", tercero: "3", cuarto: "4",
  quinto: "5", sexto: "6", septimo: "7", octavo: "8", noveno: "9", decimo: "10",
};

// Texto sin tildes ni signos, en minusculas y con los numeros separados de las letras
// ("1ºT" -> "1 t")
function normalizar(texto) {
  return texto
    .replace(/[º°ª]/g, " ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\d)(?=[a-z])|([a-z])(?=\d)/g, "$1$2 ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Palabras que identifican al juzgado, sin repetir. Los años ("AÑO 1997") se ignoran
function palabrasClave(texto) {
  const palabras = normalizar(texto)
    .split(" ")
    .map((palabra) => SINONIMOS[palabra] ?? TURNOS_EN_LETRAS[palabra] ?? palabra)
    .filter((palabra) => palabra && !PALABRAS_VACIAS.has(palabra) && !/^\d{4}$/.test(palabra));
  return new Set(palabras);
}

const esNumero = (palabra) => /^\d+$/.test(palabra);

// Identifica el juzgado del texto extraido: por nombre o, si el texto es solo un
// numero, por numero. Devuelve null si no hay una unica coincidencia exacta.
function identificarJuzgado(texto, juzgados) {
  if (!texto) {
    return null;
  }

  const comparable = (valor) => normalizar(valor).replaceAll(" ", "");
  const buscado = comparable(texto);
  const porNombre = juzgados.filter((juzgado) => comparable(juzgado.nombre) === buscado);
  if (porNombre.length === 1) {
    return porNombre[0];
  }

  if (/^\d+$/.test(buscado)) {
    return juzgados.find((juzgado) => juzgado.numero === buscado) ?? null;
  }
  return null;
}

// Juzgados con un nombre parecido, del mas al menos parecido: [{ juzgado, parecido }].
// Las palabras poco frecuentes en el catalogo (la ciudad) pesan mas que las comunes
// ("letrado", "1").
function buscarPorNombre(texto, juzgados) {
  const catalogo = juzgados.map((juzgado) => ({
    juzgado,
    palabras: palabrasClave(juzgado.nombre),
  }));
  const frecuencia = new Map();
  for (const { palabras } of catalogo) {
    for (const palabra of palabras) {
      frecuencia.set(palabra, (frecuencia.get(palabra) ?? 0) + 1);
    }
  }

  // Lo que ningun juzgado tiene en el nombre no ayuda a distinguirlos
  const buscadas = [...palabrasClave(texto)].filter((palabra) => frecuencia.has(palabra));
  // Solo con el turno o el tipo ("1er TURNO", "LETRADO 1") coincidirian cientos
  const distintivas = buscadas.filter(
    (palabra) => !esNumero(palabra) && frecuencia.get(palabra) <= juzgados.length * 0.2
  );
  if (distintivas.length === 0) {
    return [];
  }

  const peso = (palabras) =>
    palabras.reduce((suma, p) => suma + Math.log(1 + juzgados.length / frecuencia.get(p)), 0);
  const pesoBuscadas = peso(buscadas);
  const turnos = buscadas.filter(esNumero);

  return catalogo
    .map(({ juzgado, palabras }) => {
      if (!distintivas.some((palabra) => palabras.has(palabra))) {
        return { juzgado, parecido: 0 };
      }
      const comunes = buscadas.filter((palabra) => palabras.has(palabra));
      const otroTurno =
        turnos.length > 0 &&
        [...palabras].some(esNumero) &&
        !turnos.some((turno) => palabras.has(turno));
      const parecido = (2 * peso(comunes)) / (pesoBuscadas + peso([...palabras]));
      return { juzgado, parecido: otroTurno ? parecido * FACTOR_OTRO_TURNO : parecido };
    })
    .filter(({ parecido }) => parecido >= PARECIDO_MINIMO)
    .sort((a, b) => b.parecido - a.parecido);
}

// El primer numero de un IUE es el de la sede, que es el numero de juzgado. Si la
// mayoria de los IUE son de la misma sede, probablemente sea la que los transfiere
// (pudo recibir algunos de otra).
function buscarPorIues(iues, juzgados) {
  const cantidades = new Map();
  for (const iue of iues) {
    const sede = iue.split("-")[0];
    cantidades.set(sede, (cantidades.get(sede) ?? 0) + 1);
  }
  const [sede, cantidad] = [...cantidades].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (sede === undefined || cantidad < iues.length * PROPORCION_SEDE) {
    return null;
  }
  return juzgados.find((juzgado) => juzgado.numero === sede) ?? null;
}

/**
 * Juzgados que pueden ser el del formulario, para que el usuario elija. Primero el de
 * la sede de los IUE y despues los de nombre parecido.
 *
 * @param {{ nombre: string|null, departamento: string|null, iues: string[] }} extraido
 *   iues: solo los validos, en su forma canonica
 * @returns {Array<{ id_juzgado: number, numero: string, nombre: string }>}
 */
function sugerirJuzgados({ nombre, departamento, iues }, juzgados) {
  // El nombre puede no decir la ciudad ("1er TURNO"): la completa el departamento. Se
  // prueba tambien sin el, porque a veces solo agrega ruido ("MALDONADO, SAN CARLOS").
  // Sin nombre, el departamento solo no alcanza.
  const parecidos = new Map();
  if (nombre) {
    const textos = departamento ? [nombre, `${nombre} ${departamento}`] : [nombre];
    for (const texto of textos) {
      for (const { juzgado, parecido } of buscarPorNombre(texto, juzgados)) {
        const anterior = parecidos.get(juzgado)?.parecido ?? 0;
        parecidos.set(juzgado, { juzgado, parecido: Math.max(anterior, parecido) });
      }
    }
  }

  const porIues = buscarPorIues(iues, juzgados);
  const porNombre = [...parecidos.values()]
    .sort((a, b) => b.parecido - a.parecido)
    .map(({ juzgado }) => juzgado);

  return [...new Set([...(porIues ? [porIues] : []), ...porNombre])]
    .slice(0, MAX_SUGERENCIAS)
    .map(({ id_juzgado, numero, nombre: nombreJuzgado }) => ({
      id_juzgado,
      numero,
      nombre: nombreJuzgado,
    }));
}

module.exports = { identificarJuzgado, sugerirJuzgados };
