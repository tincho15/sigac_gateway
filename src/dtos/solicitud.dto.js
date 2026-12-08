// DTOs de respuesta: definen explicitamente que campos se exponen al cliente

function toUsuarioResumen(usuario) {
  if (!usuario) {
    return null;
  }
  return {
    id_usuario: usuario.id_usuario,
    nombre: usuario.nombre,
    email: usuario.email,
  };
}

function toSolicitudResponse(solicitud) {
  return {
    id_solicitud: solicitud.id_solicitud,
    fecha_inicio: solicitud.fecha_inicio,
    fecha_fin: solicitud.fecha_fin,
    origen: solicitud.origen,
    observaciones: solicitud.observaciones,
    id_usuario: solicitud.id_usuario,
    tipo: solicitud.tipo,
    estado: solicitud.estado,
    pendiente_asignacion: solicitud._count.asignaciones === 0,
    expedientes: solicitud.solicitudesExpedientes.map(
      ({ expediente, observaciones }) => ({
        id_expediente: expediente.id_expediente,
        iue: expediente.iue,
        ficha: expediente.ficha,
        nro_archivo: expediente.nro_archivo,
        id_juzgado: expediente.id_juzgado,
        observaciones,
      })
    ),
  };
}

function toSolicitudListItem(solicitud) {
  const asignado = solicitud.asignaciones[0]?.asignado ?? null;

  return {
    id_solicitud: solicitud.id_solicitud,
    fecha_inicio: solicitud.fecha_inicio,
    fecha_fin: solicitud.fecha_fin,
    origen: solicitud.origen,
    tipo: solicitud.tipo,
    estado: solicitud.estado,
    cantidad_expedientes: solicitud._count.solicitudesExpedientes,
    asignado,
  };
}

function toEstadoResponse({ id_solicitud, fecha_fin, estado }) {
  return {
    id_solicitud,
    fecha_fin,
    estado: { id_estado: estado.id_estado, nombre: estado.nombre },
  };
}

function toSolicitudDetalleResponse(solicitud) {
  const [asignacionActual] = solicitud.asignaciones;

  return {
    id_solicitud: solicitud.id_solicitud,
    fecha_inicio: solicitud.fecha_inicio,
    fecha_fin: solicitud.fecha_fin,
    origen: solicitud.origen,
    observaciones: solicitud.observaciones,
    tipo: solicitud.tipo,
    estado: solicitud.estado,
    usuario: toUsuarioResumen(solicitud.usuario),
    email: solicitud.email,
    asignacion: asignacionActual
      ? {
          id_asignacion: asignacionActual.id_asignacion,
          fecha_asignacion: asignacionActual.fecha_asignacion,
          asignado: toUsuarioResumen(asignacionActual.asignado),
          asignador: toUsuarioResumen(asignacionActual.asignador),
        }
      : null,
    expedientes: solicitud.solicitudesExpedientes.map((se) => ({
      ...se.expediente,
      observaciones: se.observaciones,
    })),
    documentos: solicitud.documentos,
    historial: solicitud.historiales.map((h) => ({
      id_historial: h.id_historial,
      fecha: h.fecha,
      accion: h.accion,
      detalle: h.detalle,
      usuario: toUsuarioResumen(h.usuario),
    })),
  };
}

// El prefijo de la localizacion indica el sector del archivo
const SECTORES = {
  PB: "Planta Baja",
  P1: "Piso 1",
  SS: "SubSuelo",
  DR: "Deposito Remates",
};
const SECTOR_PATTERN = /^(PB|P1|SS|DR)(?=[.-]|$)/;

// materia y observaciones dicen que hay en la ubicacion. sector es null cuando la
// localizacion no empieza con un sector conocido (p. ej. "NO VINO") o falta.
function toUbicacionTestigo(ubicacion) {
  const prefijo = SECTOR_PATTERN.exec(ubicacion.localizacion ?? "")?.[1];

  return {
    id_ubicacion: ubicacion.id_ubicacion,
    localizacion: ubicacion.localizacion,
    sector: prefijo ? SECTORES[prefijo] : null,
    anio: ubicacion.anio,
    materia: ubicacion.materia,
    observaciones: ubicacion.observaciones,
  };
}

// Un testigo por expediente, con todas las ubicaciones de su juzgado para su año de
// archivo. ubicaciones queda vacio si no hay ninguna: el usuario la completa en el frontend.
function toTestigosResponse({ solicitud, expedientes, generado_por, fecha_generacion }) {
  const datosSolicitud = {
    id_solicitud: solicitud.id_solicitud,
    tipo: solicitud.tipo,
    origen: solicitud.origen,
    fecha_inicio: solicitud.fecha_inicio,
  };

  return {
    status: "success",
    testigos: expedientes.map((expediente) => ({
      expediente: {
        id_expediente: expediente.id_expediente,
        iue: expediente.iue,
        ficha: expediente.ficha,
        nro_archivo: expediente.nro_archivo,
      },
      juzgado: expediente.juzgado,
      anio_archivo: expediente.anio_archivo,
      ubicaciones: expediente.ubicaciones.map(toUbicacionTestigo),
      solicitud: datosSolicitud,
      generado_por,
      fecha_generacion,
    })),
  };
}

module.exports = {
  toTestigosResponse,
  toSolicitudResponse,
  toSolicitudListItem,
  toEstadoResponse,
  toSolicitudDetalleResponse,
};
