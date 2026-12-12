const solicitudRepository = require("../repositories/solicitud.repository");
const historialService = require("./historial.service");
const { toSolicitudListItem } = require("../dtos/solicitud.dto");
const { ROLES, ESTADOS, ESTADOS_FINALES } = require("../utils/constants");
const {
  TipoSolicitudNotFoundError,
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
  EstadoNotFoundError,
  SolicitudNotFoundError,
  SolicitudNoAsignadaError,
  SolicitudCerradaError,
  ExpedienteInvalidoError,
  EstadoInvalidoError,
  SolicitudAccessDeniedError,
  SolicitudNoEnProcesoError,
} = require("../errors/solicitud.errors");

// El administrador ve todas las solicitudes. Cualquier otro rol ve unicamente
// las que tiene asignadas, para que un rol nuevo no herede acceso total por defecto.
// Los filtros (CU-14 y CU-17) se aplican dentro de las solicitudes visibles.
async function listSolicitudes(user, page = 1, limit = 10, filtros = {}) {
  const filters = user.rol.nombre === ROLES.ADMINISTRADOR
    ? {}
    : { id_asignado: user.id_usuario };

  const { solicitudes, total } = await solicitudRepository.findAll({
    ...filters,
    page,
    limit,
    filtros,
  });

  return {
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    solicitudes: solicitudes.map(toSolicitudListItem),
  };
}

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

// Traduce cada expediente de la solicitud a un id_expediente: verifica los
// referenciados por id, reutiliza los que ya existen por IUE (si sus datos
// coinciden) y registra los nuevos
async function resolveExpedientes(tx, expedientes) {
  const referencias = expedientes.filter((item) => item.datos === undefined);
  const conDatos = expedientes.filter((item) => item.datos !== undefined);

  const idsReferenciados = referencias.map((item) => item.id_expediente);
  if (idsReferenciados.length > 0) {
    const encontrados = await solicitudRepository.findExpedientesByIds(tx, idsReferenciados);
    const faltantes = findMissing(
      idsReferenciados,
      encontrados.map((expediente) => expediente.id_expediente)
    );
    if (faltantes.length > 0) {
      throw new ExpedienteNotFoundError(faltantes);
    }
  }

  const idsJuzgado = conDatos.map((item) => item.datos.id_juzgado);
  if (idsJuzgado.length > 0) {
    const encontrados = await solicitudRepository.findJuzgadoIds(tx, [...new Set(idsJuzgado)]);
    const faltantes = findMissing(idsJuzgado, encontrados);
    if (faltantes.length > 0) {
      throw new JuzgadoNotFoundError(faltantes);
    }
  }

  const iues = conDatos.map((item) => item.datos.iue).filter(Boolean);
  const existentesPorIue = new Map();
  if (iues.length > 0) {
    const existentes = await solicitudRepository.findExpedientesByIues(tx, iues);
    for (const expediente of existentes) {
      existentesPorIue.set(expediente.iue, expediente);
    }
  }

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
        const creado = await solicitudRepository.createExpediente(tx, item.datos);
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

// Registra una solicitud cargada por formulario, con sus expedientes, en una
// unica transaccion. Recibe los datos ya validados por validateSolicitud.
// Queda en estado Pendiente y sin asignaciones (pendiente de asignacion).
// fecha_inicio la asigna la base al crearla; fecha_fin queda vacia hasta que se finalice.
async function createSolicitud(data, id_usuario) {
  return solicitudRepository.runInTransaction(async (tx) => {
    const tipo = await solicitudRepository.findTipoById(tx, data.id_tipo);
    if (!tipo) {
      throw new TipoSolicitudNotFoundError();
    }

    const pendiente = await solicitudRepository.findEstadoByNombre(tx, ESTADOS.PENDIENTE);
    if (!pendiente) {
      throw new EstadoNotFoundError(ESTADOS.PENDIENTE);
    }

    const expedientes = await resolveExpedientes(tx, data.expedientes);

    const solicitud = await solicitudRepository.createSolicitud(tx, {
      origen: data.origen,
      observaciones: data.observaciones,
      id_usuario,
      id_tipo: data.id_tipo,
      id_estado: pendiente.id_estado,
      expedientes,
    });

    await historialService.registrarCreacion(tx, {
      id_solicitud: solicitud.id_solicitud,
      id_usuario,
      estado: pendiente.nombre,
      cantidadExpedientes: expedientes.length,
    });

    return solicitud;
  });
}

// Cambia el estado de una solicitud en una unica transaccion: si algo falla no se
// guarda nada y la solicitud conserva su estado anterior. Se puede pasar de
// cualquier estado a cualquier otro. El administrador puede cambiar cualquier
// solicitud; el resto de los usuarios, solo las que tienen asignadas.
// Devuelve { solicitud }.
async function updateEstado({ id_solicitud, id_estado, user }) {
  return solicitudRepository.runInTransaction(async (tx) => {
    const existente = await solicitudRepository.findSolicitudById(tx, id_solicitud);
    if (!existente) {
      throw new SolicitudNotFoundError();
    }

    if (user.rol.nombre !== ROLES.ADMINISTRADOR) {
      const asignado = await solicitudRepository.findAsignadoVigente(tx, id_solicitud);
      if (asignado?.id_asignado !== user.id_usuario) {
        throw new SolicitudNoAsignadaError();
      }
    }

    const nuevo = await solicitudRepository.findEstadoById(tx, id_estado);
    if (!nuevo) {
      throw new EstadoInvalidoError();
    }

    // fecha_fin es la fecha de cierre (estados finales) o null si queda abierta
    // (tambien si se reabre una solicitud que estaba finalizada o cancelada)
    const fecha_fin = ESTADOS_FINALES.includes(nuevo.nombre) ? new Date() : null;

    const solicitud = await solicitudRepository.updateEstado(tx, id_solicitud, {
      id_estado: nuevo.id_estado,
      fecha_fin,
    });

    // Pasar al mismo estado no es un cambio: no se registra en el historial
    if (existente.estado.id_estado !== nuevo.id_estado) {
      await historialService.registrarCambioEstado(tx, {
        id_solicitud,
        id_usuario: user.id_usuario,
        anterior: existente.estado.nombre,
        nuevo: nuevo.nombre,
      });
    }

    return { solicitud };
  });
}

// Un Administrador ve cualquier solicitud; el resto solo las que tiene asignadas
// actualmente (asignacion sin fecha_fin)
function canViewSolicitud(user, solicitud) {
  if (user.rol.nombre === ROLES.ADMINISTRADOR) {
    return true;
  }
  return solicitud.asignaciones.some(
    (asignacion) => asignacion.asignado.id_usuario === user.id_usuario
  );
}

async function getSolicitudDetalle({ id_solicitud, user }) {
  const solicitud = await solicitudRepository.findDetalleById(id_solicitud);

  if (!solicitud) {
    throw new SolicitudNotFoundError();
  }

  if (!canViewSolicitud(user, solicitud)) {
    throw new SolicitudAccessDeniedError();
  }

  return solicitud;
}

// Metricas de progreso: cantidad de solicitudes por estado actual, entre las
// creadas (fecha_inicio) dentro del rango. Incluye todos los estados del
// catalogo, tambien los que no tienen solicitudes (cantidad 0).
async function getMetricasPorEstado({ desde, hastaExclusivo }) {
  const { estados, conteos } = await solicitudRepository.countByEstado({
    desde,
    hastaExclusivo,
  });

  const cantidadPorEstado = new Map(
    conteos.map((conteo) => [conteo.id_estado, conteo._count._all])
  );

  const porEstado = estados.map((estado) => ({
    id_estado: estado.id_estado,
    nombre: estado.nombre,
    cantidad: cantidadPorEstado.get(estado.id_estado) ?? 0,
  }));

  return {
    total: porEstado.reduce((suma, estado) => suma + estado.cantidad, 0),
    estados: porEstado,
  };
}

// Corrige los datos de los expedientes ya registrados que lo pidan en la edicion.
// Despues de aplicar los cambios, cada expediente debe conservar al menos un
// identificador, su IUE no puede ser de otro expediente y, si tiene ubicacion,
// debe seguir en el juzgado de esa ubicacion.
// Devuelve true si algun dato quedo distinto del que tenia (para el historial).
async function aplicarCambiosExpedientes(tx, expedientes) {
  const conCambios = [...expedientes.entries()].filter(
    ([, item]) => item.cambios !== undefined && Object.keys(item.cambios).length > 0
  );
  if (conCambios.length === 0) {
    return false;
  }

  const ids = conCambios.map(([, item]) => item.id_expediente);
  const existentes = await solicitudRepository.findExpedientesParaEdicion(tx, ids);
  const faltantes = findMissing(ids, existentes.map((expediente) => expediente.id_expediente));
  if (faltantes.length > 0) {
    throw new ExpedienteNotFoundError(faltantes);
  }

  const idsJuzgado = conCambios
    .map(([, item]) => item.cambios.id_juzgado)
    .filter((id) => id !== undefined);
  if (idsJuzgado.length > 0) {
    const encontrados = await solicitudRepository.findJuzgadoIds(tx, [...new Set(idsJuzgado)]);
    const faltantesJuzgado = findMissing(idsJuzgado, encontrados);
    if (faltantesJuzgado.length > 0) {
      throw new JuzgadoNotFoundError(faltantesJuzgado);
    }
  }

  const porId = new Map(existentes.map((expediente) => [expediente.id_expediente, expediente]));
  let huboCambios = false;

  for (const [index, { id_expediente, cambios }] of conCambios) {
    const existente = porId.get(id_expediente);
    const resultado = { ...existente, ...cambios };
    huboCambios ||= Object.entries(cambios).some(([campo, valor]) => existente[campo] !== valor);

    if (EXPEDIENTE_IDENTIFICADORES.every((campo) => !resultado[campo])) {
      throw new ExpedienteInvalidoError(
        `expedientes[${index}] debe conservar al menos uno de: ${EXPEDIENTE_IDENTIFICADORES.join(", ")}`
      );
    }

    if (existente.ubicacion && existente.ubicacion.id_juzgado !== resultado.id_juzgado) {
      throw new ExpedienteInconsistenteError(
        `expedientes[${index}]: el expediente tiene una ubicacion asignada en otro juzgado`
      );
    }

    if (cambios.iue && cambios.iue !== existente.iue) {
      const [otro] = await solicitudRepository.findExpedientesByIues(tx, [cambios.iue]);
      if (otro && otro.id_expediente !== id_expediente) {
        throw new ExpedienteInconsistenteError(
          `expedientes[${index}]: el IUE ${cambios.iue} ya pertenece a otro expediente`
        );
      }
    }

    await solicitudRepository.updateExpediente(tx, id_expediente, cambios);
  }

  return huboCambios;
}

// true si cambio la lista de expedientes vinculados a la solicitud o la observacion
// de alguno de esos vinculos
function cambiaronVinculos(anteriores, nuevos) {
  const observacionPorId = new Map(
    anteriores.map((vinculo) => [vinculo.id_expediente, vinculo.observaciones ?? null])
  );
  return (
    nuevos.length !== anteriores.length ||
    nuevos.some(
      ({ id_expediente, observaciones }) =>
        !observacionPorId.has(id_expediente) ||
        observacionPorId.get(id_expediente) !== (observaciones ?? null)
    )
  );
}

// Modifica los datos de una solicitud (CU-11) en una unica transaccion: si algo
// falla no se guarda nada y la solicitud conserva sus datos originales. Recibe los
// cambios ya validados por validateUpdateSolicitud y devuelve el detalle actualizado.
// El administrador puede editar cualquier solicitud; el resto de los usuarios, solo
// las que tienen asignadas. Las solicitudes finalizadas o canceladas no se editan.
async function updateSolicitud({ id_solicitud, cambios, user }) {
  await solicitudRepository.runInTransaction(async (tx) => {
    const solicitud = await solicitudRepository.findSolicitudParaEdicion(tx, id_solicitud);
    if (!solicitud) {
      throw new SolicitudNotFoundError();
    }

    if (
      user.rol.nombre !== ROLES.ADMINISTRADOR &&
      !solicitud.asignaciones.some((asignacion) => asignacion.id_asignado === user.id_usuario)
    ) {
      throw new SolicitudNoAsignadaError();
    }

    if (ESTADOS_FINALES.includes(solicitud.estado.nombre)) {
      throw new SolicitudCerradaError();
    }

    const { expedientes, ...datos } = cambios;
    // Lo que quedo distinto, para el historial: un campo enviado con su mismo valor
    // no cuenta como cambio
    const modificados = Object.keys(datos).filter(
      (campo) => (datos[campo] ?? null) !== (solicitud[campo] ?? null)
    );

    if (datos.id_tipo !== undefined) {
      const tipo = await solicitudRepository.findTipoById(tx, datos.id_tipo);
      if (!tipo) {
        throw new TipoSolicitudNotFoundError();
      }
    }

    if (expedientes !== undefined) {
      const cambiaronDatos = await aplicarCambiosExpedientes(tx, expedientes);

      // Los datos ya se corrigieron: el resto es igual que en el alta
      const resueltos = await resolveExpedientes(
        tx,
        expedientes.map((item) =>
          item.cambios === undefined
            ? item
            : { id_expediente: item.id_expediente, observaciones: item.observaciones }
        )
      );
      await solicitudRepository.replaceExpedientes(tx, id_solicitud, resueltos);

      if (cambiaronDatos || cambiaronVinculos(solicitud.solicitudesExpedientes, resueltos)) {
        modificados.push("expedientes");
      }
    }

    if (Object.keys(datos).length > 0) {
      await solicitudRepository.updateSolicitud(tx, id_solicitud, datos);
    }

    // Guardar sin cambios no se registra en el historial
    if (modificados.length > 0) {
      await historialService.registrarModificacion(tx, {
        id_solicitud,
        id_usuario: user.id_usuario,
        campos: modificados,
      });
    }
  });

  return solicitudRepository.findDetalleById(id_solicitud);
}

// nro_archivo se compone de un numero ordinal y el año de archivo, p. ej. "1/2016"
const NRO_ARCHIVO_PATTERN = /^\s*\d+\s*\/\s*(\d{4})\s*$/;

// Año de archivo del expediente, o null si no tiene nro_archivo o no tiene ese formato
function anioDeArchivo(nro_archivo) {
  const match = NRO_ARCHIVO_PATTERN.exec(nro_archivo ?? "");
  return match ? Number(match[1]) : null;
}

// Arma un testigo por cada expediente de la solicitud: el placeholder que ocupa su
// lugar en el archivo mientras esta desarchivado. No se guarda nada: el frontend
// puede corregir los datos antes de imprimirlos. El administrador puede generarlos
// para cualquier solicitud; el resto de los usuarios, solo para las que tienen
// asignadas. La solicitud debe estar En Proceso.
// Cada expediente lleva todas las ubicaciones de su juzgado para su año de archivo
// (ninguna si no se conoce el año o el juzgado no tiene ubicaciones para ese año).
// Devuelve { solicitud, expedientes, generado_por, fecha_generacion }.
async function generarTestigos({ id_solicitud, user }) {
  const solicitud = await solicitudRepository.findParaTestigos(id_solicitud);
  if (!solicitud) {
    throw new SolicitudNotFoundError();
  }

  if (
    user.rol.nombre !== ROLES.ADMINISTRADOR &&
    !solicitud.asignaciones.some((asignacion) => asignacion.id_asignado === user.id_usuario)
  ) {
    throw new SolicitudAccessDeniedError();
  }

  if (solicitud.estado.nombre !== ESTADOS.EN_PROCESO) {
    throw new SolicitudNoEnProcesoError();
  }

  const expedientes = solicitud.solicitudesExpedientes.map(({ expediente }) => ({
    ...expediente,
    anio_archivo: anioDeArchivo(expediente.nro_archivo),
  }));

  const clave = (id_juzgado, anio) => `${id_juzgado}/${anio}`;
  const pares = new Map();
  for (const { juzgado, anio_archivo } of expedientes) {
    if (anio_archivo !== null) {
      pares.set(clave(juzgado.id_juzgado, anio_archivo), {
        id_juzgado: juzgado.id_juzgado,
        anio: anio_archivo,
      });
    }
  }

  const ubicaciones = await solicitudRepository.findUbicacionesPorJuzgadoYAnio([...pares.values()]);

  return {
    solicitud,
    expedientes: expedientes.map((expediente) => ({
      ...expediente,
      ubicaciones:
        expediente.anio_archivo === null
          ? []
          : ubicaciones.filter(
              (ubicacion) =>
                ubicacion.id_juzgado === expediente.juzgado.id_juzgado &&
                ubicacion.anio === expediente.anio_archivo
            ),
    })),
    generado_por: { id_usuario: user.id_usuario, nombre: user.nombre },
    fecha_generacion: new Date(),
  };
}

module.exports = {
  generarTestigos,
  listSolicitudes,
  getMetricasPorEstado,
  createSolicitud,
  updateEstado,
  getSolicitudDetalle,
  updateSolicitud,
};