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

module.exports = { toExpedienteListItem };
