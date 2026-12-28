const transferenciaRepository = require("../repositories/transferencia.repository");
const expedienteRepository = require("../repositories/expediente.repository");
const pdfExtractor = require("./pdf-extractor.client");
const { resolveExpedientes, analizarExpedientes } = require("./expediente.service");
const { validateTransferencia } = require("../validators/transferencia.validator");
const { JuzgadoNotFoundError } = require("../errors/expediente.errors");
const { identificarJuzgado, sugerirJuzgados } = require("../utils/juzgados");
const { iueParaBorrador, advertirConfianza, sinVacios } = require("../utils/borrador");
const { toTransferenciaListItem } = require("../dtos/transferencia.dto");
const { TransferenciaNotFoundError } = require("../errors/transferencia.errors");
const { toCsv } = require("../utils/csv");
const { fechaDiaUruguay } = require("../utils/fechas");

// Columnas del CSV de una transferencia: una fila por expediente, con los datos de la
// transferencia repetidos, para que se pueda importar en otro sistema (RF13)
const COLUMNAS_EXPORTACION = [
  "Transferencia",
  "Fecha",
  "Nº juzgado",
  "Juzgado",
  "Recibió",
  "IUE",
  "Ficha",
  "Nº archivo",
  "Observaciones",
];

/**
 * Lee un relacionado de transferencia (PDF u ODS) con el extractor y arma un borrador
 * para que el usuario lo revise. No guarda nada.
 *
 * id_juzgado es el juzgado que eligio el usuario, si ya lo hizo. Sin el, se usa el del
 * archivo si coincide exactamente con uno registrado; si no, se devuelven sugerencias.
 * Los expedientes ya registrados sin IUE solo se reconocen si se conoce el juzgado.
 *
 * Devuelve:
 * - borrador: los datos con la forma de POST /transferencias, para confirmarlos
 *   (corregidos si hace falta)
 * - errores: lo que impediria confirmar el borrador tal como esta
 * - advertencias: lo que conviene revisar (lecturas dudosas, expedientes nuevos)
 * - juzgados_sugeridos: si no se pudo identificar el juzgado, los mas probables
 * - juzgado_extraido, departamento_extraido, confianza y expedientes (en el orden del borrador): lo que
 *   se leyo, para mostrarlo junto al formulario
 */
async function extraerTransferencia({ id_juzgado = null, ...archivo }) {
  const extraido = await pdfExtractor.extraerTransferencia(archivo);

  const errores = [];
  const advertencias = [];

  return transferenciaRepository.runInTransaction(async (tx) => {
    const juzgados = await expedienteRepository.findAllJuzgados(tx);
    const juzgado =
      id_juzgado === null
        ? identificarJuzgado(extraido.juzgado.valor, juzgados)
        : juzgados.find((item) => item.id_juzgado === id_juzgado);
    if (juzgado === undefined) {
      throw new JuzgadoNotFoundError([id_juzgado]);
    }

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
    // Los errores genericos de los datos que faltan se reemplazan por uno que explica el
    // motivo. El receptor no suele figurar en los formularios: lo completa el usuario
    const faltantes = {};
    if (!juzgado) {
      faltantes.id_juzgado = extraido.juzgado.valor
        ? `no se pudo identificar el juzgado "${extraido.juzgado.valor}"; selecciónelo`
        : "el archivo no indica el juzgado; selecciónelo";
    }
    if (extraido.usuario_receptor.valor === null) {
      faltantes.usuario_receptor = "el archivo no indica quién recibió la transferencia; complételo";
    }
    errores.push(
      ...errors.filter(
        (error) => !Object.keys(faltantes).some((campo) => error.startsWith(`${campo} `))
      ),
      ...Object.entries(faltantes).map(([campo, motivo]) => `${campo}: ${motivo}`)
    );

    if (extraido.fecha.valor === null) {
      advertencias.push(
        "fecha: el archivo no la indica; si no la completa, se registrará la fecha actual"
      );
    }

    advertirConfianza(
      {
        fecha: extraido.fecha,
        usuario_receptor: extraido.usuario_receptor,
        // Si lo eligio el usuario, no importa como se leyo
        ...(id_juzgado === null && { juzgado: extraido.juzgado }),
      },
      "",
      advertencias
    );
    extraido.expedientes.forEach((item, index) =>
      advertirConfianza(item, `expedientes[${index}].`, advertencias)
    );

    // Que expedientes ya estan registrados (por IUE o, conociendo el juzgado, por numero
    // de archivo) y si coinciden con lo leido. Un IUE invalido ya tiene su error: no se
    // lo busca hasta que el usuario lo corrija.
    const buscables = borrador.expedientes
      .map((item, index) => ({ item, index }))
      .filter(({ item, index }) => iuesValidos[index] || item.iue === undefined);
    const analisis = await analizarExpedientes(
      tx,
      buscables.map(({ item }) => ({
        iue: item.iue ?? null,
        ficha: item.ficha ?? null,
        nro_archivo: item.nro_archivo ?? null,
        id_juzgado: juzgado?.id_juzgado ?? null,
      })),
      { id_juzgado: juzgado?.id_juzgado ?? null }
    );

    const idsRegistrados = borrador.expedientes.map(() => null);
    analisis.forEach(({ id_expediente, inconsistencias, posibles }, posicion) => {
      const { item, index } = buscables[posicion];
      idsRegistrados[index] = id_expediente;

      if (inconsistencias !== null) {
        errores.push(`expedientes[${index}]: ${inconsistencias}`);
      } else if (posibles.length > 0) {
        advertencias.push(
          `expedientes[${index}]: ya hay otro expediente con el número de archivo ${item.nro_archivo} en este juzgado (id ${posibles.join(", ")}); verifique que no sea el mismo, porque se registrará como nuevo`
        );
      }
    });

    // Un relacionado puede traer cientos de expedientes nuevos: se informan juntos para
    // no tapar las demas advertencias (cada uno se distingue por su id_expediente null)
    const nuevos = analisis.filter(({ id_expediente }) => id_expediente === null).length;
    if (nuevos > 0) {
      advertencias.push(
        `${nuevos} de ${borrador.expedientes.length} expedientes no figuran como registrados; se registrarán al confirmar`
      );
    }

    const registrados = idsRegistrados.filter((id) => id !== null);
    if (registrados.length > 0) {
      const [anterior] = await transferenciaRepository.countExpedientesPorTransferencia(
        tx,
        registrados
      );
      if (anterior) {
        advertencias.push(
          `${anterior.cantidad} de ${borrador.expedientes.length} expedientes ya figuran en la transferencia ${anterior.id_transferencia}; verifique que no la esté cargando de nuevo`
        );
      }
    }

    return {
      metodo: extraido.metodo,
      borrador,
      juzgado_extraido: extraido.juzgado.valor,
      departamento_extraido: extraido.departamento.valor,
      juzgados_sugeridos: juzgado
        ? []
        : sugerirJuzgados(
            {
              nombre: extraido.juzgado.valor,
              departamento: extraido.departamento.valor,
              iues: iues.filter(({ valido }) => valido).map(({ iue }) => iue),
            },
            juzgados
          ),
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
// en el juzgado de la transferencia; los que existen (por IUE o, sin IUE, por numero de
// archivo en ese juzgado) deben ser de ese juzgado.
async function createTransferencia(data, id_usuario) {
  return transferenciaRepository.runInTransaction(async (tx) => {
    const juzgados = await expedienteRepository.findJuzgadoIds(tx, [data.id_juzgado]);
    if (juzgados.length === 0) {
      throw new JuzgadoNotFoundError([data.id_juzgado]);
    }

    const expedientes = await resolveExpedientes(tx, data.expedientes, {
      id_juzgado: data.id_juzgado,
      porNroArchivo: true,
    });

    return transferenciaRepository.createTransferencia(tx, {
      // Sin fecha, la asigna la base (fecha actual)
      ...(data.fecha && { fecha: data.fecha }),
      usuario_receptor: data.usuario_receptor,
      observaciones: data.observaciones,
      id_juzgado: data.id_juzgado,
      id_usuario,
      expedientes,
    });
  });
}

// Listado de transferencias registradas, con filtros y paginacion. Las ven el
// administrador y el funcionario: las transferencias no se asignan a nadie.
async function listTransferencias({ page, limit, filtros }) {
  const { transferencias, total } = await transferenciaRepository.findAll({
    page,
    limit,
    filtros,
  });

  return {
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    transferencias: transferencias.map(toTransferenciaListItem),
  };
}

// Arma el CSV de una transferencia registrada (CU-16). Devuelve { nombre, contenido }
async function exportarTransferencia(id_transferencia) {
  const transferencia = await transferenciaRepository.findParaExportacion(id_transferencia);
  if (!transferencia) {
    throw new TransferenciaNotFoundError();
  }

  const { fecha, juzgado, usuario_receptor, expedientes } = transferencia;
  const datos = [
    id_transferencia,
    fechaDiaUruguay(fecha),
    juzgado.numero,
    juzgado.nombre,
    usuario_receptor,
  ];

  return {
    nombre: `transferencia-${id_transferencia}.csv`,
    contenido: toCsv(
      COLUMNAS_EXPORTACION,
      expedientes.map(({ observaciones, expediente }) => [
        ...datos,
        expediente.iue,
        expediente.ficha,
        expediente.nro_archivo,
        observaciones,
      ])
    ),
  };
}

module.exports = {
  extraerTransferencia,
  createTransferencia,
  listTransferencias,
  exportarTransferencia,
};
