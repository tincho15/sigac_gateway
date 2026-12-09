const express = require("express");
const transferenciaController = require("../controllers/transferencia.controller");
const { authenticate } = require("../middlewares/auth.middleware");
const { authorizeRoles } = require("../middlewares/role.middleware");
const { uploadPdf } = require("../middlewares/upload.middleware");
const { ROLES } = require("../utils/constants");

const router = express.Router();

// Ambos pasos los pueden hacer el administrador y el funcionario

// Paso 1: subir el PDF (multipart, campo "archivo") y obtener un borrador para
// revisar. No guarda nada. uploadPdf va despues de autenticar: no se recibe el
// archivo de quien no puede usar el endpoint
router.post(
  "/extraccion",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  uploadPdf,
  transferenciaController.extraerTransferencia
);

// Paso 2: confirmar el borrador (JSON) y registrar la transferencia con sus expedientes
router.post(
  "/",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  transferenciaController.createTransferencia
);

module.exports = router;
