const express = require("express");
const solicitudController = require("../controllers/solicitud.controller");
const asignacionController = require("../controllers/asignacion.controller");
const { authenticate } = require("../middlewares/auth.middleware");
const { authorizeRoles } = require("../middlewares/role.middleware");
const { uploadSolicitud } = require("../middlewares/upload.middleware");
const { ROLES } = require("../utils/constants");

const router = express.Router();

// Listar solicitudes: el administrador ve todas, el funcionario solo las asignadas
router.get(
  "/",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  solicitudController.listSolicitudes
);

// Metricas de progreso: cantidad de solicitudes por estado, con rango de fechas opcional
// Debe declararse antes de "/:id" para que "metricas" no se tome como un id
router.get(
  "/metricas",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR),
  solicitudController.getMetricasPorEstado
);

// Leer el documento de una solicitud (multipart, campo "archivos": un PDF, un ODT o las
// fotos del formulario) y obtener un borrador para revisar. No guarda nada: el borrador
// se confirma con POST /solicitudes. uploadSolicitud va despues de autenticar
router.post(
  "/extraccion",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR),
  uploadSolicitud,
  solicitudController.extraerSolicitud
);

// Registrar una solicitud con sus expedientes (formulario)
router.post(
  "/",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR),
  solicitudController.createSolicitud
);

// Cambiar el estado de una solicitud: administrador (cualquiera) o funcionario (asignadas)
router.patch(
  "/:id/estado",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  solicitudController.updateEstado
);

// Asignar o reasignar una solicitud a un funcionario
router.post(
  "/:id/asignaciones",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR),
  asignacionController.createAsignacion
);

// Generar los testigos (uno por expediente) de una solicitud En Proceso:
// administrador (cualquiera) o funcionario (solo las asignadas, lo restringe el service)
router.get(
  "/:id/testigos",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  solicitudController.generarTestigos
);

// Detalle de una solicitud
// Pueden acceder los dos roles; el service restringe a los no administradores
// a las solicitudes que tienen asignadas
router.get(
  "/:id",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  solicitudController.getSolicitudDetalle
);

// Modificar los datos de una solicitud: administrador (cualquiera) o funcionario
// (solo las asignadas, lo restringe el service)
router.patch(
  "/:id",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  solicitudController.updateSolicitud
);

module.exports = router;
