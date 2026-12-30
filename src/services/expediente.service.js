const prisma = require("../config/prisma");
const expedienteRepository = require("../repositories/expediente.repository");
const historialService = require("./historial.service");
const { ROLES } = require("../utils/constants");
const { toExpedienteListItem } = require("../dtos/expediente.dto");
const { sinEspaciosEnBarra } = require("../validators/expediente.validator");
const {
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
  ExpedienteInvalidoError,
  ExpedienteAccessDeniedError,
} = require("../errors/expediente.errors");

// Logica de expedientes compartida por solicitudes y transferencias

// Un expediente se identifica por al menos uno de estos campos
const EXPEDIENTE_IDENTIFICADORES = ["iue", "ficha", "nro_archivo"];

// Campos que, si ambos lados tienen valor, deben coincidir con el expediente registrado
const CAMPOS_COMPARABLES = ["ficha", "nro_archivo"];

function findMissing(requested, found) {
  const foundSet = new Set(found);
  return [...new Set(requested)].filter((id) => !foundSet.has(id));
}

function camposInconsistentes(existente, datos) {
  const campos = [];

  if (existente.id_juzgado !== datos.id_juzgado) {
    campos.push("id_juzgado");
  }
  for (const campo of CAMPOS_COMPARABLES) {
    if (
      existente[campo] != null &&
      datos[campo] != null &&
      sinEspaciosEnBarra(existente[campo]) !== sinEspaciosEnBarra(datos[campo])
    ) {
      campos.push(campo);
    }
  }

  return campos;
}

// Explica en que difieren los datos indicados del expediente registrado (con su juzgado),
// con los valores de ambos para que el usuario sepa que corregir. El frontend reconoce
// estos mensajes por "ya está registrado"
function describirInconsistencias(existente, datos, campos) {
  const diferencias = [];
  const aVerificar = ["el IUE"];

  if (campos.includes("id_juzgado")) {
    const { nombre, numero } = existente.juzgado;
    diferencias.push(`en otro juzgado: ${nombre} (Nº ${numero})`);
    aVerificar.push("el juzgado elegido");
  }
  if (campos.includes("ficha")) {
    diferencias.push(`con la ficha "${existente.ficha}", no "${datos.ficha}"`);
    aVerificar.push("la ficha");
  }
  if (campos.includes("nro_archivo")) {
    diferencias.push(
      `con el número de archivo "${existente.nro_archivo}", no "${datos.nro_archivo}"`
    );
    aVerificar.push("el número de archivo");
  }

  const lista = new Intl.ListFormat("es", { type: "conjunction" });
  return (
    `el expediente con IUE ${existente.iue} ya está registrado ${diferencias.join("; y ")}. ` +
    `Verifique ${lista.format(aVerificar)}.`
  );
}

// Expedientes ya registrados con alguno de los IUE indicados, por IUE
async function findExistentesPorIue(tx, iues) {
  const existentesPorIue = new Map();
  if (iues.length > 0) {
    const existentes = await expedienteRepository.findExpedientesByIues(tx, iues);
    for (const expediente of existentes) {
      existentesPorIue.set(expediente.iue, expediente);
    }
  }
  return existentesPorIue;
}

// Forma comparable de una ficha o numero de archivo: "001/1997" y "1 / 1997" son el
// mismo, igual que "16/1990 BIS" y "16/1990 bis"
function identificadorComparable(valor) {
  return valor === null
    ? null
    : valor.toUpperCase().replace(/\s+/g, "").replace(/(^|\D)0+(?=\d)/g, "$1");
}

// Expedientes ya registrados en el juzgado, por numero de archivo comparable
async function findRegistradosPorNroArchivo(tx, id_juzgado) {
  const porNroArchivo = new Map();
  for (const expediente of await expedienteRepository.findExpedientesConNroArchivo(tx, id_juzgado)) {
    const clave = identificadorComparable(expediente.nro_archivo);
    porNroArchivo.set(clave, [...(porNroArchivo.get(clave) ?? []), expediente]);
  }
  return porNroArchivo;
}

// Busca un expediente sin IUE (o con uno que no esta registrado) por su numero de
// archivo dentro del juzgado. Devuelve:
// - existente: el registrado que es el mismo expediente, o null
// - posibles: registrados con el mismo numero que podrian serlo, pero no es seguro. Un
//   juzgado puede repetir un numero por error, asi que no se asume: decide el usuario
function buscarPorNroArchivo(datos, registradosPorNroArchivo) {
  const candidatos =
    (datos.nro_archivo &&
      registradosPorNroArchivo.get(identificadorComparable(datos.nro_archivo))) ||
    [];

  // Un IUE distinto es otro expediente; si el registrado no tiene IUE, no se sabe
  if (datos.iue) {
    return { existente: null, posibles: candidatos.filter(({ iue }) => iue === null) };
  }

  const ficha = identificadorComparable(datos.ficha);
  const mismaFicha = candidatos.filter((c) => identificadorComparable(c.ficha) === ficha);
  const compatibles = mismaFicha.length > 0
    ? mismaFicha
    : candidatos.filter((c) => c.ficha === null || ficha === null);

  return compatibles.length === 1
    ? { existente: compatibles[0], posibles: [] }
    : { existente: null, posibles: candidatos };
}

// Traduce cada expediente a un id_expediente: verifica los referenciados por id,
// reutiliza los que ya existen por IUE (si sus datos coinciden) y registra los nuevos.
// Con porNroArchivo (requiere id_juzgado), los que no tienen IUE tambien se reutilizan
// si ya existe uno con el mismo numero de archivo en el juzgado.
// Con id_juzgado, ademas exige que los referenciados por id sean de ese juzgado
// (los indicados por sus datos ya se comparan por juzgado con el registrado).
async function resolveExpedientes(tx, expedientes, { id_juzgado, porNroArchivo = false } = {}) {
  const referencias = expedientes.filter((item) => item.datos === undefined);
  const conDatos = expedientes.filter((item) => item.datos !== undefined);

  const idsReferenciados = referencias.map((item) => item.id_expediente);
  if (idsReferenciados.length > 0) {
    const encontrados = await expedienteRepository.findExpedientesByIds(tx, idsReferenciados);
    const faltantes = findMissing(
      idsReferenciados,
      encontrados.map((expediente) => expediente.id_expediente)
    );
    if (faltantes.length > 0) {
      throw new ExpedienteNotFoundError(faltantes);
    }

    if (id_juzgado !== undefined) {
      const deOtroJuzgado = encontrados.filter(
        (expediente) => expediente.id_juzgado !== id_juzgado
      );
      if (deOtroJuzgado.length > 0) {
        throw new ExpedienteInconsistenteError(
          `Expedientes de otro juzgado: ${deOtroJuzgado.map((e) => e.id_expediente).join(", ")}`
        );
      }
    }
  }

  const idsJuzgado = conDatos.map((item) => item.datos.id_juzgado);
  if (idsJuzgado.length > 0) {
    const encontrados = await expedienteRepository.findJuzgadoIds(tx, [...new Set(idsJuzgado)]);
    const faltantes = findMissing(idsJuzgado, encontrados);
    if (faltantes.length > 0) {
      throw new JuzgadoNotFoundError(faltantes);
    }
  }

  const existentesPorIue = await findExistentesPorIue(
    tx,
    conDatos.map((item) => item.datos.iue).filter(Boolean)
  );

  const registradosPorNroArchivo = porNroArchivo
    ? await findRegistradosPorNroArchivo(tx, id_juzgado)
    : new Map();

  const resueltos = [];
  // Mismo expediente indicado de dos formas (por id y por IUE): indice de la primera
  const indicePorId = new Map();

  for (const [index, item] of expedientes.entries()) {
    let id_expediente = item.id_expediente;

    if (item.datos !== undefined) {
      const existente = item.datos.iue && existentesPorIue.get(item.datos.iue);

      if (existente) {
        const campos = camposInconsistentes(existente, item.datos);
        if (campos.length > 0) {
          throw new ExpedienteInconsistenteError(
            `expedientes[${index}]: ${describirInconsistencias(existente, item.datos, campos)}`
          );
        }
        id_expediente = existente.id_expediente;
      } else {
        const registrado =
          buscarPorNroArchivo(item.datos, registradosPorNroArchivo).existente ??
          (await expedienteRepository.createExpediente(tx, item.datos));
        id_expediente = registrado.id_expediente;
      }
    }

    if (indicePorId.has(id_expediente)) {
      throw new ExpedienteInconsistenteError(
        `expedientes[${index}] y expedientes[${indicePorId.get(id_expediente)}] corresponden al mismo expediente`
      );
    }
    indicePorId.set(id_expediente, index);
    resueltos.push({ id_expediente, observaciones: item.observaciones });
  }

  return resueltos;
}

// Version de solo lectura de resolveExpedientes, para una vista previa: no
// registra nada ni lanza errores. Para cada expediente indicado por sus datos dice
// si ya esta registrado y en que campos difiere del registrado. Se busca por IUE y, si
// se indica id_juzgado, por numero de archivo en ese juzgado.
// Devuelve, en el mismo orden, { id_expediente: number|null, inconsistencias: string|null
// (el mensaje que las explica), posibles: number[] } (posibles: ids con el mismo numero de archivo que podrian serlo).
async function analizarExpedientes(tx, datosExpedientes, { id_juzgado = null } = {}) {
  const existentesPorIue = await findExistentesPorIue(
    tx,
    datosExpedientes.map((datos) => datos.iue).filter(Boolean)
  );

  const registradosPorNroArchivo =
    id_juzgado === null ? new Map() : await findRegistradosPorNroArchivo(tx, id_juzgado);

  return datosExpedientes.map((datos) => {
    const porIue = datos.iue && existentesPorIue.get(datos.iue);
    if (porIue) {
      // Sin juzgado identificado, no tiene sentido comparar el juzgado
      const campos = camposInconsistentes(porIue, datos).filter(
        (campo) => campo !== "id_juzgado" || id_juzgado !== null
      );
      return {
        id_expediente: porIue.id_expediente,
        inconsistencias:
          campos.length > 0 ? describirInconsistencias(porIue, datos, campos) : null,
        posibles: [],
      };
    }

    const { existente, posibles } = buscarPorNroArchivo(datos, registradosPorNroArchivo);
    return {
      id_expediente: existente?.id_expediente ?? null,
      inconsistencias: null,
      posibles: posibles.map((expediente) => expediente.id_expediente),
    };
  });
}

// Corrige los datos de un expediente ya registrado. Despues de aplicar los cambios debe
// conservar al menos un identificador, su IUE no puede ser de otro expediente y, si
// tiene ubicacion, debe seguir en el juzgado de esa ubicacion. Que el juzgado nuevo
// exista lo verifica quien la llama.
// existente viene de findExpedientesParaEdicion. prefijo (opcional) ubica el expediente
// en los mensajes cuando se editan varios, p. ej. "expedientes[0]".
// Devuelve { expediente, huboCambios }: huboCambios es false si los datos quedaron igual,
// y en ese caso no se registra en el historial.
async function corregirExpediente(tx, { existente, cambios, id_usuario, prefijo }) {
  const { id_expediente } = existente;
  const resultado = { ...existente, ...cambios };

  if (EXPEDIENTE_IDENTIFICADORES.every((campo) => !resultado[campo])) {
    throw new ExpedienteInvalidoError(
      `${prefijo ?? "El expediente"} debe conservar al menos uno de: ${EXPEDIENTE_IDENTIFICADORES.join(", ")}`
    );
  }

  if (existente.ubicacion && existente.ubicacion.id_juzgado !== resultado.id_juzgado) {
    throw new ExpedienteInconsistenteError(
      `${prefijo ? `${prefijo}: el` : "El"} expediente tiene una ubicacion asignada en otro juzgado`
    );
  }

  if (cambios.iue && cambios.iue !== existente.iue) {
    const [otro] = await expedienteRepository.findExpedientesByIues(tx, [cambios.iue]);
    if (otro && otro.id_expediente !== id_expediente) {
      throw new ExpedienteInconsistenteError(
        `${prefijo ? `${prefijo}: el` : "El"} IUE ${cambios.iue} ya pertenece a otro expediente`
      );
    }
  }

  const expediente = await expedienteRepository.updateExpediente(tx, id_expediente, cambios);

  const huboCambios = Object.entries(cambios).some(
    ([campo, valor]) => existente[campo] !== valor
  );
  if (huboCambios) {
    await historialService.registrarModificacionExpediente(tx, {
      id_usuario,
      anterior: existente,
      nuevo: expediente,
    });
  }

  return { expediente, huboCambios };
}

// Modifica los datos de un expediente en una unica transaccion. Recibe los cambios ya
// validados por validateUpdateExpediente y devuelve el expediente actualizado. El
// administrador puede editar cualquiera; el resto de los usuarios, solo los que estan en
// una solicitud abierta que tienen asignada. Que figure en solicitudes cerradas no lo impide.
async function updateExpediente({ id_expediente, cambios, user }) {
  return expedienteRepository.runInTransaction(async (tx) => {
    const [existente] = await expedienteRepository.findExpedientesParaEdicion(tx, [id_expediente]);
    if (!existente) {
      throw new ExpedienteNotFoundError([id_expediente]);
    }

    if (
      user.rol.nombre !== ROLES.ADMINISTRADOR &&
      !(await expedienteRepository.estaEnSolicitudAbiertaAsignada(
        tx,
        id_expediente,
        user.id_usuario
      ))
    ) {
      throw new ExpedienteAccessDeniedError();
    }

    if (cambios.id_juzgado !== undefined) {
      const encontrados = await expedienteRepository.findJuzgadoIds(tx, [cambios.id_juzgado]);
      if (encontrados.length === 0) {
        throw new JuzgadoNotFoundError([cambios.id_juzgado]);
      }
    }

    const { expediente } = await corregirExpediente(tx, {
      existente,
      cambios,
      id_usuario: user.id_usuario,
    });
    return expediente;
  });
}

async function listExpedientes({ page, limit, filtros }) {
  const { expedientes, total } = await expedienteRepository.findAll(prisma, {
    page,
    limit,
    filtros,
  });

  return {
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    expedientes: expedientes.map(toExpedienteListItem),
  };
}

module.exports = {
  corregirExpediente,
  updateExpediente,
  EXPEDIENTE_IDENTIFICADORES,
  findMissing,
  camposInconsistentes,
  resolveExpedientes,
  analizarExpedientes,
  listExpedientes,
};
