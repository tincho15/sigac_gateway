const userRepository = require("../repositories/user.repository");
const passwordService = require("./password.service");
const {
  InvalidCurrentPasswordError,
  UserNotFoundError,
} = require("../errors/user.errors");

async function createUser({ email, nombre, id_rol }) {
  const { password, hash } = await passwordService.createPassword();
  const user = await userRepository.createUser({
    email,
    nombre,
    id_rol,
    password: hash,
    debe_cambiar_password: true,
  });

  return { ...user, password };
}

async function resetPassword({ email }) {
  const { password, hash } = await passwordService.createPassword();
  const user = await userRepository.updatePasswordByEmail(email, hash);

  return { ...user, password };
}

async function changePassword({
  id_usuario,
  currentPassword,
  newPassword,
  debe_cambiar_password,
}) {
  if (!debe_cambiar_password) {
    if (!currentPassword) {
      throw new InvalidCurrentPasswordError();
    }

    const currentPasswordHash =
      await userRepository.findPasswordById(id_usuario);

    if (!currentPasswordHash) {
      throw new UserNotFoundError();
    }

    const isCurrentPasswordValid = await passwordService.comparePassword(
      currentPassword,
      currentPasswordHash
    );

    if (!isCurrentPasswordValid) {
      throw new InvalidCurrentPasswordError();
    }
  }

  const newPasswordHash = await passwordService.hashPassword(newPassword);

  return userRepository.updatePasswordById(id_usuario, newPasswordHash);
}

// El orden se resuelve aca y no en la base: la collation de postgres:16-alpine
// compara por bytes, lo que ubica mayusculas antes que minusculas y deja los
// nombres con tilde al final
const nameCollator = new Intl.Collator("es", { sensitivity: "base" });

function compareUsers(a, b) {
  if (a.activo !== b.activo) {
    return a.activo ? -1 : 1;
  }
  return nameCollator.compare(a.nombre, b.nombre);
}

async function listUsers() {
  const users = await userRepository.findAllUsers();

  return users.sort(compareUsers).map((user) => ({
    id_usuario: user.id_usuario,
    nombre: user.nombre,
    email: user.email,
    activo: user.activo,
    rol: user.rol.nombre,
  }));
}

// Funcionarios activos, solo con su nombre: lo pueden consultar los dos roles
async function listFuncionarios() {
  const funcionarios = await userRepository.findFuncionariosActivos();
  return funcionarios.sort((a, b) => nameCollator.compare(a.nombre, b.nombre));
}

async function updateUser({ id_usuario, updates }) {
  return userRepository.updateUser(id_usuario, updates);
}

// Metricas de un usuario: cantidad de solicitudes que tiene asignadas por estado.
// Solo el administrador puede consultarlas (lo restringe la ruta).
// Incluye todos los estados del catalogo, tambien los que no tienen solicitudes (cantidad 0).
async function getUserMetrics({ id_usuario, desde, hastaExclusivo }) {
  if (!(await userRepository.existsById(id_usuario))) {
    throw new UserNotFoundError();
  }

  const { estados, conteos } =
    await userRepository.countSolicitudesAsignadasByEstado(id_usuario, {
      desde,
      hastaExclusivo,
    });

  const cantidadPorEstado = new Map(
    conteos.map((conteo) => [conteo.id_estado, conteo._count._all])
  );

  const porEstado = estados.map((estado) => ({
    id_estado: estado.id_estado,
    nombre: estado.nombre,
    cantidad: cantidadPorEstado.get(estado.id_estado) ?? 0,
  }));

  return {
    total: porEstado.reduce((suma, estado) => suma + estado.cantidad, 0),
    solicitudes: porEstado,
  };
}

module.exports = {
  createUser,
  resetPassword,
  changePassword,
  listUsers,
  listFuncionarios,
  updateUser,
  getUserMetrics,
};