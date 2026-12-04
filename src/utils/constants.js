const ROLES = {
    ADMINISTRADOR: "Administrador",
    FUNCIONARIO: "Funcionario",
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

module.exports = {
    ROLES,
    ESTADOS,
    ESTADOS_FINALES,
};
