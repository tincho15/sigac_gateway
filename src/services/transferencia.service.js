const transferenciaRepository = require("../repositories/transferencia.repository");
const expedienteRepository = require("../repositories/expediente.repository");
const pdfExtractor = require("./pdf-extractor.client");
const { resolveExpedientes, analizarExpedientes } = require("./expediente.service");
const { validateTransferencia } = require("../validators/transferencia.validator");
const { normalizeIue } = require("../validators/expediente.validator");
const { JuzgadoNotFoundError } = require("../errors/expediente.errors");

// Por debajo de esta confianza, un dato extraido se marca para que el usuario lo revise
const UMBRAL_CONFIANZA = 0.8;

// Texto comparable: sin tildes, mayusculas, espacios ni signos ("Trib.Apel. Civil 1 T"
// y "TRIB APEL CIVIL 1T" quedan iguales)
function textoComparable(texto) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

// Identifica el juzgado del texto extraido: por nombre o, si el texto es solo un
// numero, por numero. Devuelve null si no hay una unica coincidencia, para que el
// usuario lo elija.
// TODO: ajustar con PDF reales (abreviaturas, errores tipicos del OCR)
function identificarJuzgado(texto, juzgados) {
  if (!texto) {
    return null;
  }

  const buscado = textoComparable(texto);
  const porNombre = juzgados.filter((juzgado) => textoComparable(juzgado.nombre) === buscado);
  if (porNombre.length === 1) {
    return porNombre[0];
  }

  if (/^\d+$/.test(buscado)) {
    const porNumero = juzgados.filter((juzgado) => juzgado.numero === buscado);
    if (porNumero.length === 1) {
      return porNumero[0];
    }
  }

  return null;
}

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

// Solo los campos con valor: el borrador tiene la forma que acepta POST /transferencias
function sinVacios(objeto) {
  return Object.fromEntries(Object.entries(objeto).filter(([, valor]) => valor !== null));
}

/**
 * Lee un PDF de transferencia con el extractor y arma un borrador para que el
 * usuario lo revise. No guarda nada.
 *
 * Devuelve:
 * - borrador: los datos con la forma de POST /transferencias, para confirmarlos
 *   (corregidos si hace falta)
 * - errores: lo que impediria confirmar el borrador tal como esta
 * - advertencias: lo que conviene revisar (lecturas dudosas, expedientes nuevos)
 * - juzgado_extraido, confianza y expedientes (en el orden del borrador): lo que
 *   se leyo, para mostrarlo junto al formulario
 */
async function extraerTransferencia(archivo) {
  const extraido = await pdfExtractor.extraerTransferencia(archivo);

  const errores = [];
  const advertencias = [];

  return transferenciaRepository.runInTransaction(async (tx) => {
    const juzgados = await expedienteRepository.findAllJuzgados(tx);
    const juzgado = identificarJuzgado(extraido.juzgado.valor, juzgados);

    const borrador = sinVacios({
      fecha: extraido.fecha.valor,
      usuario_receptor: extraido.usuario_receptor.valor,
      observaciones: extraido.observaciones.valor,
      id_juzgado: juzgado?.id_juzgado ?? null,
    });
    const iues = extraido.expedientes.map((item) => iueParaBorrador(item.iue.valor));
    const iuesValidos = iues.map((iue) => iue.valido);
    borrador.expedientes = extraido.expedientes.map((item, index) =>
      sinVacios({
        iue: iues[index].iue,
        ficha: item.ficha.valor,
        nro_archivo: item.nro_archivo.valor,
        observaciones: item.observaciones.valor,
      })
    );

    // Mismas validaciones que al confirmar
    const { errors } = validateTransferencia(borrador);
    if (juzgado) {
      errores.push(...errors);
    } else {
      // El error generico de id_juzgado se reemplaza por uno que explica el motivo
      errores.push(...errors.filter((error) => !error.startsWith("id_juzgado ")));
      errores.push(
        extraido.juzgado.valor
          ? `id_juzgado: no se pudo identificar el juzgado "${extraido.juzgado.valor}"; selecciónelo`
          : "id_juzgado: el PDF no indica el juzgado; selecciónelo"
      );
    }

    advertirConfianza(
      { fecha: extraido.fecha, usuario_receptor: extraido.usuario_receptor, juzgado: extraido.juzgado },
      "",
      advertencias
    );
    extraido.expedientes.forEach((item, index) =>
      advertirConfianza(item, `expedientes[${index}].`, advertencias)
    );

    // Que expedientes ya estan registrados (por IUE) y si coinciden con lo leido.
    // Solo se buscan los que tienen un IUE valido: los demas ya tienen su error.
    const conIue = borrador.expedientes
      .map((item, index) => ({ item, index }))
      .filter(({ index }) => iuesValidos[index]);
    const analisis = await analizarExpedientes(
      tx,
      conIue.map(({ item }) => ({
        iue: item.iue,
        ficha: item.ficha ?? null,
        nro_archivo: item.nro_archivo ?? null,
        id_juzgado: juzgado?.id_juzgado ?? null,
      }))
    );

    const idsRegistrados = borrador.expedientes.map(() => null);
    analisis.forEach(({ id_expediente, inconsistencias }, posicion) => {
      const { item, index } = conIue[posicion];
      idsRegistrados[index] = id_expediente;

      // Sin juzgado identificado, no tiene sentido comparar el juzgado
      const campos = juzgado
        ? inconsistencias
        : inconsistencias.filter((campo) => campo !== "id_juzgado");
      if (campos.length > 0) {
        errores.push(
          `expedientes[${index}]: el expediente con IUE ${item.iue} ya esta registrado con otro valor en: ${campos.join(", ")}`
        );
      } else if (id_expediente === null) {
        advertencias.push(
          `expedientes[${index}]: no esta registrado; se registrara como expediente nuevo al confirmar`
        );
      }
    });

    return {
      metodo: extraido.metodo,
      borrador,
      juzgado_extraido: extraido.juzgado.valor,
      confianza: {
        fecha: extraido.fecha.confianza,
        usuario_receptor: extraido.usuario_receptor.confianza,
        juzgado: extraido.juzgado.confianza,
      },
      expedientes: extraido.expedientes.map((item, index) => ({
        id_expediente: idsRegistrados[index],
        confianza: {
          iue: item.iue.confianza,
          ficha: item.ficha.confianza,
          nro_archivo: item.nro_archivo.confianza,
          observaciones: item.observaciones.confianza,
        },
      })),
      errores,
      advertencias,
    };
  });
}

// Registra una transferencia confirmada por el usuario, con sus expedientes, en
// una unica transaccion: si algo falla no se guarda nada. Recibe los datos ya
// validados por validateTransferencia. Los expedientes que no existen se registran
// en el juzgado de la transferencia; los que existen deben ser de ese juzgado.
async function createTransferencia(data, id_usuario) {
  return transferenciaRepository.runInTransaction(async (tx) => {
    const juzgados = await expedienteRepository.findJuzgadoIds(tx, [data.id_juzgado]);
    if (juzgados.length === 0) {
      throw new JuzgadoNotFoundError([data.id_juzgado]);
    }

    const expedientes = await resolveExpedientes(tx, data.expedientes, {
      id_juzgado: data.id_juzgado,
    });

    return transferenciaRepository.createTransferencia(tx, {
      // Sin fecha en el PDF, la asigna la base (fecha actual)
      ...(data.fecha && { fecha: data.fecha }),
      usuario_receptor: data.usuario_receptor,
      observaciones: data.observaciones,
      id_juzgado: data.id_juzgado,
      id_usuario,
      expedientes,
    });
  });
}

module.exports = {
  extraerTransferencia,
  createTransferencia,
  identificarJuzgado,
};
