const solicitudRepository = require("../repositories/solicitud.repository");
const expedienteRepository = require("../repositories/expediente.repository");
const pdfExtractor = require("./pdf-extractor.client");
const { analizarExpedientes } = require("./expediente.service");
const { validateSolicitud } = require("../validators/solicitud.validator");
const { JuzgadoNotFoundError } = require("../errors/expediente.errors");
const { identificarJuzgado, sugerirJuzgados } = require("../utils/juzgados");
const { iueParaBorrador, advertirConfianza, sinVacios } = require("../utils/borrador");
const { TIPOS_SOLICITUD } = require("../utils/constants");

const PEDIDO_SALA = "pedido_sala";
const ORIGEN_PEDIDO_SALA = "Pedido a Sala";
const ORIGEN_MAX_LENGTH = 50;

// Que se registra por cada documento que reconoce el extractor
const DOCUMENTOS = {
  reintegro: { nombre: "Formulario de reintegro", tipo: TIPOS_SOLICITUD.ARCHIVO },
  transferencia: { nombre: "Formulario de transferencia", tipo: TIPOS_SOLICITUD.ARCHIVO },
  desarchivo: { nombre: "Solicitud de desarchivo", tipo: TIPOS_SOLICITUD.DESARCHIVO },
  [PEDIDO_SALA]: {
    nombre: "Reporte Pedido a Sala",
    tipo: TIPOS_SOLICITUD.DESARCHIVO_INTERNO,
  },
};
const DOCUMENTO_DESCONOCIDO = { nombre: "Documento sin identificar", tipo: null };

const ERROR_SIN_JUZGADO = /^expedientes\[\d+\]\.id_juzgado es obligatorio/;

/**
 * Lee el documento de una solicitud de archivo o desarchivo con el extractor y arma un
 * borrador para que el usuario lo revise. No guarda nada.
 *
 * El juzgado de un expediente es el de su fila, si el documento lo indica (Reporte Pedido
 * a Sala), o el de la cabecera. id_juzgado es el que eligio el usuario para la cabecera,
 * si ya lo hizo. Un juzgado solo se asigna si su nombre coincide exactamente con uno
 * registrado; si no, se devuelven sugerencias.
 *
 * Devuelve:
 * - borrador: los datos con la forma de POST /solicitudes. Los expedientes ya registrados
 *   van por id_expediente, para no duplicarlos al confirmar
 * - documento: para reenviarlo en POST /solicitudes, junto con el borrador
 * - errores: lo que impediria confirmar el borrador tal como esta
 * - advertencias: lo que conviene revisar
 * - juzgados: cada juzgado leido, con su id_juzgado o los sugeridos
 * - expedientes (en el orden del borrador): lo que se leyo y su confianza
 */
async function extraerSolicitud({ archivos, id_juzgado = null }) {
  const extraido = await pdfExtractor.extraerSolicitud(archivos);
  const tipoDocumento = DOCUMENTOS[extraido.documento] ?? DOCUMENTO_DESCONOCIDO;

  return solicitudRepository.runInTransaction(async (tx) => {
    const catalogo = await expedienteRepository.findAllJuzgados(tx);
    const elegido = catalogo.find((juzgado) => juzgado.id_juzgado === id_juzgado);
    if (id_juzgado !== null && !elegido) {
      throw new JuzgadoNotFoundError([id_juzgado]);
    }

    const iues = extraido.expedientes.map((item) => iueParaBorrador(item.iue.valor));
    const { juzgados, juzgadoDe, cabecera } = resolverJuzgados(extraido, {
      catalogo,
      elegido,
      iues,
    });

    const leidos = extraido.expedientes.map((item, index) => ({
      iue: iues[index].iue,
      ficha: item.ficha.valor,
      nro_archivo: item.nro_archivo.valor,
      id_juzgado: juzgadoDe(item)?.id_juzgado ?? null,
      observaciones: item.observaciones.valor,
    }));
    // Un IUE invalido ya tiene su error: no se lo busca hasta que el usuario lo corrija
    const analisis = await analizarPorJuzgado(
      tx,
      leidos,
      (index) => iues[index].valido || leidos[index].iue === null
    );

    const tipo = tipoDocumento.tipo
      ? await solicitudRepository.findTipoByNombre(tx, tipoDocumento.tipo)
      : null;
    const origen =
      extraido.documento === PEDIDO_SALA
        ? ORIGEN_PEDIDO_SALA
        : (cabecera?.nombre ?? extraido.juzgado.valor);
    const borrador = {
      ...sinVacios({
        id_tipo: tipo?.id_tipo ?? null,
        origen: origen?.slice(0, ORIGEN_MAX_LENGTH).trim() ?? null,
        observaciones: extraido.observaciones.valor,
      }),
      expedientes: leidos.map((leido, index) =>
        registradoSinDiferencias(analisis[index])
          ? sinVacios({
              id_expediente: analisis[index].id_expediente,
              observaciones: leido.observaciones,
            })
          : sinVacios(leido)
      ),
    };

    return {
      metodo: extraido.metodo,
      borrador,
      documento: armarDocumento(extraido, tipoDocumento.nombre),
      fecha_extraida: extraido.fecha.valor,
      juzgado_extraido: extraido.juzgado.valor,
      departamento_extraido: extraido.departamento.valor,
      juzgados,
      expedientes: extraido.expedientes.map((item, index) => ({
        id_expediente: analisis[index].id_expediente,
        iue: iues[index].iue,
        ficha: item.ficha.valor,
        nro_archivo: item.nro_archivo.valor,
        juzgado: item.juzgado.valor ?? extraido.juzgado.valor,
        id_juzgado: leidos[index].id_juzgado,
        observaciones: item.observaciones.valor,
        confianza: Object.fromEntries(
          Object.entries(item).map(([campo, { confianza }]) => [campo, confianza])
        ),
      })),
      errores: armarErrores(borrador, analisis, juzgados),
      advertencias: armarAdvertencias(extraido, analisis, leidos, elegido),
    };
  });
}

function registradoSinDiferencias({ id_expediente, inconsistencias }) {
  return id_expediente !== null && inconsistencias === null;
}

// Identifica una sola vez cada juzgado nombrado en el documento. Devuelve la lista para
// mostrar (juzgados), el de la cabecera y juzgadoDe(expediente)
function resolverJuzgados(extraido, { catalogo, elegido, iues }) {
  const deCabecera = extraido.juzgado.valor;
  const cabecera = elegido ?? identificarJuzgado(deCabecera, catalogo);

  // Posiciones de los expedientes de cada texto; null es el juzgado de la cabecera
  const posiciones = new Map();
  extraido.expedientes.forEach((item, index) => {
    const texto = item.juzgado.valor;
    posiciones.set(texto, [...(posiciones.get(texto) ?? []), index]);
  });

  const porTexto = new Map();
  const juzgados = [...posiciones].map(([texto, indices]) => {
    const juzgado = texto === null ? cabecera : identificarJuzgado(texto, catalogo);
    porTexto.set(texto, juzgado);
    return {
      texto: texto ?? deCabecera,
      id_juzgado: juzgado?.id_juzgado ?? null,
      cantidad_expedientes: indices.length,
      sugeridos: juzgado
        ? []
        : sugerirJuzgados(
            {
              nombre: texto ?? deCabecera,
              departamento: texto === null ? extraido.departamento.valor : null,
              iues: indices.filter((i) => iues[i].valido).map((i) => iues[i].iue),
            },
            catalogo
          ),
    };
  });

  return { juzgados, cabecera, juzgadoDe: (item) => porTexto.get(item.juzgado.valor) };
}

// analizarExpedientes compara contra un solo juzgado y un documento puede tener varios:
// se llama una vez por cada uno. Devuelve los resultados en el orden de los expedientes
async function analizarPorJuzgado(tx, leidos, esBuscable) {
  const resultados = leidos.map(() => ({
    id_expediente: null,
    inconsistencias: null,
    posibles: [],
  }));
  const grupos = new Map();
  leidos.forEach(({ id_juzgado }, index) => {
    if (esBuscable(index)) {
      grupos.set(id_juzgado, [...(grupos.get(id_juzgado) ?? []), index]);
    }
  });

  for (const [id_juzgado, indices] of grupos) {
    const analisis = await analizarExpedientes(
      tx,
      indices.map((index) => leidos[index]),
      { id_juzgado }
    );
    analisis.forEach((resultado, posicion) => {
      resultados[indices[posicion]] = resultado;
    });
  }
  return resultados;
}

function armarErrores(borrador, analisis, juzgados) {
  // Mismas validaciones que al confirmar. Los errores de lo que falta se reemplazan por
  // uno que explica el motivo, y el del juzgado se informa una vez y no por expediente
  const { errors } = validateSolicitud(borrador);
  const sinJuzgado = errors.some((error) => ERROR_SIN_JUZGADO.test(error));
  const errores = errors.filter(
    (error) =>
      !ERROR_SIN_JUZGADO.test(error) &&
      !(borrador.id_tipo === undefined && error.startsWith("id_tipo ")) &&
      !(borrador.origen === undefined && error.startsWith("origen "))
  );

  if (borrador.id_tipo === undefined) {
    errores.push("id_tipo: no se reconoció el tipo de solicitud; selecciónelo");
  }
  if (borrador.origen === undefined) {
    errores.push("origen: el archivo no indica quién hace la solicitud; complételo");
  }
  if (sinJuzgado) {
    for (const { texto, id_juzgado } of juzgados) {
      if (id_juzgado === null) {
        errores.push(
          texto
            ? `id_juzgado: no se pudo identificar el juzgado "${texto}"; selecciónelo`
            : "id_juzgado: el archivo no indica el juzgado; selecciónelo"
        );
      }
    }
  }
  analisis.forEach(({ inconsistencias }, index) => {
    if (inconsistencias !== null) {
      errores.push(`expedientes[${index}]: ${inconsistencias}`);
    }
  });
  return errores;
}

function armarAdvertencias(extraido, analisis, leidos, elegido) {
  const advertencias = [...extraido.advertencias];

  // Si lo eligio el usuario, no importa como se leyo
  if (!elegido) {
    advertirConfianza({ juzgado: extraido.juzgado }, "", advertencias);
  }
  extraido.expedientes.forEach((item, index) =>
    advertirConfianza(item, `expedientes[${index}].`, advertencias)
  );

  analisis.forEach(({ posibles }, index) => {
    if (posibles.length > 0) {
      advertencias.push(
        `expedientes[${index}]: ya hay otro expediente con el número de archivo ${leidos[index].nro_archivo} en este juzgado (id ${posibles.join(", ")}); verifique que no sea el mismo, porque se registrará como nuevo`
      );
    }
  });

  const nuevos = analisis.filter(({ id_expediente }) => id_expediente === null).length;
  if (nuevos > 0) {
    advertencias.push(
      `${nuevos} de ${leidos.length} expedientes no figuran como registrados; se registrarán al confirmar`
    );
  }
  return advertencias;
}

// Solo los valores leidos, sin su confianza ni los campos vacios
function soloValores(campos) {
  return sinVacios(
    Object.fromEntries(Object.entries(campos).map(([campo, { valor }]) => [campo, valor]))
  );
}

// Fila de la tabla documento: que archivo era, que se leyo (antes de que el usuario lo
// corrija) y, si se uso OCR, la confianza promedio de los identificadores
function armarDocumento(extraido, tipo_documento) {
  const { metodo, juzgado, departamento, fecha, observaciones, expedientes } = extraido;
  const confianzas = expedientes
    .flatMap(({ iue, ficha, nro_archivo }) => [iue, ficha, nro_archivo])
    .filter(({ valor, confianza }) => valor !== null && confianza !== null)
    .map(({ confianza }) => confianza);
  const promedio = confianzas.reduce((suma, c) => suma + c, 0) / confianzas.length;

  return sinVacios({
    tipo_documento,
    datos_extraidos: JSON.stringify({
      metodo,
      ...soloValores({ juzgado, departamento, fecha, observaciones }),
      expedientes: expedientes.map(soloValores),
    }),
    confianza_ocr: metodo === "ocr" && confianzas.length > 0 ? promedio.toFixed(2) : null,
  });
}

module.exports = { extraerSolicitud };
