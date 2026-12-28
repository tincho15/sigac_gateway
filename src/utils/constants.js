const ROLES = {
    ADMINISTRADOR: "Administrador",
    FUNCIONARIO: "Funcionario",
};

// Nombres de la tabla tipo_solicitud (precargados en prisma/seed.js)
const TIPOS_SOLICITUD = {
    ARCHIVO: "Archivo",
    DESARCHIVO: "Desarchivo",
    DESARCHIVO_INTERNO: "Desarchivo interno",
};

// Nombres de la tabla estado (precargados en prisma/seed.js)
const ESTADOS = {
    PENDIENTE: "Pendiente",
    EN_PROCESO: "En Proceso",
    FINALIZADA: "Finalizada",
    CANCELADA: "Cancelada",
};

// Estados que cierran la solicitud: al pasar a uno de ellos se registra fecha_fin
const ESTADOS_FINALES = [ESTADOS.FINALIZADA, ESTADOS.CANCELADA];

// Acciones que se registran en el historial de una solicitud (historial_solicitud) y,
// en el caso de MODIFICACION, tambien en el de un expediente (historial_expediente)
const ACCIONES_HISTORIAL = {
    CREACION: "Creación",
    CAMBIO_ESTADO: "Cambio de estado",
    ASIGNACION: "Asignación",
    REASIGNACION: "Reasignación",
    MODIFICACION: "Modificación",
};

module.exports = {
    ROLES,
    TIPOS_SOLICITUD,
    ESTADOS,
    ESTADOS_FINALES,
    ACCIONES_HISTORIAL,
};
