// DTOs de respuesta: definen explicitamente que campos se exponen al cliente

function toExpedienteListItem(expediente) {
  return {
    id_expediente: expediente.id_expediente,
    iue: expediente.iue,
    ficha: expediente.ficha,
    nro_archivo: expediente.nro_archivo,
    juzgado: expediente.juzgado,
  };
}

// Mismo formato que cada expediente del detalle de una solicitud, sin observaciones
// (son del vinculo con la solicitud, no del expediente)
function toExpedienteResponse({ id_expediente, iue, ficha, nro_archivo, juzgado, ubicacion }) {
  return {
    id_expediente,
    iue,
    ficha,
    nro_archivo,
    juzgado: {
      id_juzgado: juzgado.id_juzgado,
      numero: juzgado.numero,
      nombre: juzgado.nombre,
    },
    ubicacion: ubicacion && {
      id_ubicacion: ubicacion.id_ubicacion,
      localizacion: ubicacion.localizacion,
      anio: ubicacion.anio,
      materia: ubicacion.materia,
      observaciones: ubicacion.observaciones,
    },
  };
}

module.exports = { toExpedienteListItem, toExpedienteResponse };
