const express = require("express");
const expedienteController = require("../controllers/expediente.controller");
const { authenticate } = require("../middlewares/auth.middleware");
const { authorizeRoles } = require("../middlewares/role.middleware");
const { ROLES } = require("../utils/constants");

const router = express.Router();

// Corregir los datos de un expediente: administrador (cualquiera) o funcionario (solo los
// de una solicitud abierta que tiene asignada, lo restringe el service)
router.patch(
  "/:id",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  expedienteController.updateExpediente
);

module.exports = router;
