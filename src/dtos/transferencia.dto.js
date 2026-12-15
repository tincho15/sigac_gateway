// DTOs de respuesta: definen explicitamente que campos se exponen al cliente

function toTransferenciaResponse(transferencia) {
  return {
    id_transferencia: transferencia.id_transferencia,
    fecha: transferencia.fecha,
    usuario_receptor: transferencia.usuario_receptor,
    observaciones: transferencia.observaciones,
    juzgado: transferencia.juzgado,
    registrada_por: {
      id_usuario: transferencia.usuario.id_usuario,
      nombre: transferencia.usuario.nombre,
      email: transferencia.usuario.email,
    },
    expedientes: transferencia.expedientes.map(({ expediente, observaciones }) => ({
      id_expediente: expediente.id_expediente,
      iue: expediente.iue,
      ficha: expediente.ficha,
      nro_archivo: expediente.nro_archivo,
      id_juzgado: expediente.id_juzgado,
      observaciones,
    })),
  };
}

// Una transferencia en el listado: sin sus expedientes (pueden ser cientos), solo cuantos son
function toTransferenciaListItem(transferencia) {
  return {
    id_transferencia: transferencia.id_transferencia,
    fecha: transferencia.fecha,
    usuario_receptor: transferencia.usuario_receptor,
    juzgado: transferencia.juzgado,
    registrada_por: {
      id_usuario: transferencia.usuario.id_usuario,
      nombre: transferencia.usuario.nombre,
    },
    cantidad_expedientes: transferencia._count.expedientes,
  };
}

module.exports = { toTransferenciaResponse, toTransferenciaListItem };
