const expedienteRepository = require("../repositories/expediente.repository");
const {
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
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
      existente[campo] !== datos[campo]
    ) {
      campos.push(campo);
    }
  }

  return campos;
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

// Traduce cada expediente a un id_expediente: verifica los referenciados por id,
// reutiliza los que ya existen por IUE (si sus datos coinciden) y registra los nuevos.
// Con id_juzgado, ademas exige que los referenciados por id sean de ese juzgado
// (los indicados por sus datos ya se comparan por juzgado con el registrado).
async function resolveExpedientes(tx, expedientes, { id_juzgado } = {}) {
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
            `expedientes[${index}]: el expediente con IUE ${existente.iue} ya esta registrado con otro valor en: ${campos.join(", ")}`
          );
        }
        id_expediente = existente.id_expediente;
      } else {
        const creado = await expedienteRepository.createExpediente(tx, item.datos);
        id_expediente = creado.id_expediente;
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
// si ya esta registrado (por IUE) y en que campos difiere del registrado.
// Devuelve, en el mismo orden, { id_expediente: number|null, inconsistencias: string[] }.
async function analizarExpedientes(tx, datosExpedientes) {
  const existentesPorIue = await findExistentesPorIue(
    tx,
    datosExpedientes.map((datos) => datos.iue).filter(Boolean)
  );

  return datosExpedientes.map((datos) => {
    const existente = datos.iue && existentesPorIue.get(datos.iue);
    if (!existente) {
      return { id_expediente: null, inconsistencias: [] };
    }
    return {
      id_expediente: existente.id_expediente,
      inconsistencias: camposInconsistentes(existente, datos),
    };
  });
}

module.exports = {
  EXPEDIENTE_IDENTIFICADORES,
  findMissing,
  camposInconsistentes,
  resolveExpedientes,
  analizarExpedientes,
};
