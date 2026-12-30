const historialRepository = require("../repositories/historial.repository");
const { ACCIONES_HISTORIAL } = require("../utils/constants");

// Registro de los cambios de una solicitud (RF09), que se muestra en su detalle, y de
// los datos de un expediente.
// Cada funcion recibe el cliente de la transaccion del cambio (tx): si el cambio
// falla, tampoco queda el registro. Aca se arma el texto de cada accion.

// Nombre de cada campo editable de la solicitud, para el detalle de una modificacion
const NOMBRES_CAMPOS = {
  id_tipo: "tipo",
  origen: "origen",
  observaciones: "observaciones",
  expedientes: "expedientes",
};

const listaConY = new Intl.ListFormat("es", { type: "conjunction" });

function registrar(tx, id_solicitud, id_usuario, accion, detalle) {
  return historialRepository.createHistorial(tx, { id_solicitud, id_usuario, accion, detalle });
}

// Sin usuario (una solicitud creada automaticamente) no se registra la creacion:
// historial_solicitud exige el usuario responsable
async function registrarCreacion(tx, { id_solicitud, id_usuario, estado, cantidadExpedientes }) {
  if (!id_usuario) {
    return null;
  }

  const expedientes =
    cantidadExpedientes === 1 ? "1 expediente" : `${cantidadExpedientes} expedientes`;
  return registrar(
    tx,
    id_solicitud,
    id_usuario,
    ACCIONES_HISTORIAL.CREACION,
    `Solicitud creada en estado ${estado} con ${expedientes}`
  );
}

// anterior y nuevo: nombres de los estados
function registrarCambioEstado(tx, { id_solicitud, id_usuario, anterior, nuevo }) {
  return registrar(
    tx,
    id_solicitud,
    id_usuario,
    ACCIONES_HISTORIAL.CAMBIO_ESTADO,
    `${anterior} → ${nuevo}`
  );
}

// anterior: nombre del funcionario que la tenia asignada, o null si no tenia.
// nuevo: nombre del funcionario asignado
function registrarAsignacion(tx, { id_solicitud, id_usuario, anterior, nuevo }) {
  return anterior
    ? registrar(
        tx,
        id_solicitud,
        id_usuario,
        ACCIONES_HISTORIAL.REASIGNACION,
        `Reasignada de ${anterior} a ${nuevo}`
      )
    : registrar(tx, id_solicitud, id_usuario, ACCIONES_HISTORIAL.ASIGNACION, `Asignada a ${nuevo}`);
}

// campos: los campos que cambiaron (claves de NOMBRES_CAMPOS). Se listan siempre en el
// mismo orden, sin importar en cual llegaron
function registrarModificacion(tx, { id_solicitud, id_usuario, campos }) {
  const nombres = Object.keys(NOMBRES_CAMPOS)
    .filter((campo) => campos.includes(campo))
    .map((campo) => NOMBRES_CAMPOS[campo]);
  return registrar(
    tx,
    id_solicitud,
    id_usuario,
    ACCIONES_HISTORIAL.MODIFICACION,
    `Se modificó: ${listaConY.format(nombres)}`
  );
}

// Datos de un expediente como se muestran en su historial
const DATOS_EXPEDIENTE = [
  ["IUE", ({ iue }) => iue],
  ["ficha", ({ ficha }) => ficha],
  ["número de archivo", ({ nro_archivo }) => nro_archivo],
  ["juzgado", ({ juzgado }) => `${juzgado.nombre} (Nº ${juzgado.numero})`, "id_juzgado"],
];

// anterior y nuevo: el expediente (con su juzgado) antes y despues del cambio. Solo se
// detallan los datos que quedaron distintos
function registrarModificacionExpediente(tx, { id_usuario, anterior, nuevo }) {
  const detalle = DATOS_EXPEDIENTE.filter(([, leer, id]) =>
    id ? anterior[id] !== nuevo[id] : leer(anterior) !== leer(nuevo)
  )
    .map(
      ([nombre, leer]) => `${nombre}: ${leer(anterior) ?? "(vacío)"} → ${leer(nuevo) ?? "(vacío)"}`
    )
    .join("; ");
  return historialRepository.createHistorialExpediente(tx, {
    id_expediente: nuevo.id_expediente,
    id_usuario,
    accion: ACCIONES_HISTORIAL.MODIFICACION,
    detalle,
  });
}

module.exports = {
  registrarCreacion,
  registrarCambioEstado,
  registrarAsignacion,
  registrarModificacion,
  registrarModificacionExpediente,
};
