// Historial de cambios de una solicitud (historial_solicitud). Recibe el cliente de
// la transaccion del cambio (tx): el registro se guarda junto con el cambio o no se guarda.
async function createHistorial(tx, { id_solicitud, id_usuario, accion, detalle }) {
  return tx.historialSolicitud.create({
    data: { id_solicitud, id_usuario, accion, detalle },
    select: { id_historial: true },
  });
}

// Historial de cambios de los datos de un expediente (historial_expediente)
async function createHistorialExpediente(tx, { id_expediente, id_usuario, accion, detalle }) {
  return tx.historialExpediente.create({
    data: { id_expediente, id_usuario, accion, detalle },
    select: { id_historial: true },
  });
}

module.exports = { createHistorial, createHistorialExpediente };
