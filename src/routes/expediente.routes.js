const express = require("express");
const expedienteController = require("../controllers/expediente.controller");
const { authenticate } = require("../middlewares/auth.middleware");
const { authorizeRoles } = require("../middlewares/role.middleware");
const { ROLES } = require("../utils/constants");

const router = express.Router();

// Listado de expedientes (filtros opcionales: iue, nro_archivo, ficha, id_juzgado, page,
// limit). Lo ven el administrador y el funcionario
router.get(
  "/",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  expedienteController.listExpedientes
);

module.exports = router;
