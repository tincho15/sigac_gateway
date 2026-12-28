const express = require("express");
const transferenciaController = require("../controllers/transferencia.controller");
const { authenticate } = require("../middlewares/auth.middleware");
const { authorizeRoles } = require("../middlewares/role.middleware");
const { uploadRelacionado } = require("../middlewares/upload.middleware");
const { ROLES } = require("../utils/constants");

const router = express.Router();

// Listado de transferencias registradas (filtros opcionales: id_juzgado, fecha_desde,
// fecha_hasta, page, limit). Lo ven el administrador y el funcionario
router.get(
  "/",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  transferenciaController.listTransferencias
);

// CSV de una transferencia registrada, para descargar (CU-16). Lo pueden exportar el
// administrador y el funcionario
router.get(
  "/:id/exportacion",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  transferenciaController.exportarTransferencia
);

// Ambos pasos de la carga los pueden hacer el administrador y el funcionario

// Paso 1: subir el PDF u ODS (multipart, campo "archivo") y obtener un borrador para
// revisar. No guarda nada. uploadRelacionado va despues de autenticar: no se recibe el
// archivo de quien no puede usar el endpoint
router.post(
  "/extraccion",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  uploadRelacionado,
  transferenciaController.extraerTransferencia
);

// Paso 2: confirmar el borrador (JSON) y registrar la transferencia con sus expedientes.
// No hay limite de expedientes: el JSON puede superar los 100 KB por defecto. Se lee
// despues de autenticar, para no procesar 10 MB de quien no puede usar el endpoint
router.post(
  "/",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  express.json({ limit: "10mb" }),
  transferenciaController.createTransferencia
);

module.exports = router;
