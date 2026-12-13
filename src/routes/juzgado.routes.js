const express = require("express");
const juzgadoController = require("../controllers/juzgado.controller");
const { authenticate } = require("../middlewares/auth.middleware");
const { authorizeRoles } = require("../middlewares/role.middleware");
const { ROLES } = require("../utils/constants");

const router = express.Router();

// Catalogo de juzgados, para elegir uno por su nombre
router.get(
  "/",
  authenticate,
  authorizeRoles(ROLES.ADMINISTRADOR, ROLES.FUNCIONARIO),
  juzgadoController.listJuzgados
);

module.exports = router;
