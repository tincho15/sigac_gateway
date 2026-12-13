const prisma = require("../config/prisma");
const { ROLES } = require("../utils/constants");
const {
  EmailAlreadyInUseError,
  RoleNotFoundError,
  UserNotFoundError,
} = require("../errors/user.errors");

const UNIQUE_CONSTRAINT_VIOLATION = "P2002";
const FOREIGN_KEY_VIOLATION = "P2003";
const RECORD_NOT_FOUND = "P2025";

// Se delega en las restricciones de la base para evitar carreras entre consulta e insercion
async function createUser(user) {
  try {
    return await prisma.usuario.create({
      data: user,
      omit: { password: true },
    });
  } catch (error) {
    if (error.code === UNIQUE_CONSTRAINT_VIOLATION) {
      throw new EmailAlreadyInUseError();
    }
    if (error.code === FOREIGN_KEY_VIOLATION) {
      throw new RoleNotFoundError();
    }
    throw error;
  }
}

// Update directo por email: si no existe, Prisma lanza P2025 sin una consulta previa
async function updatePasswordByEmail(email, passwordHash) {
  try {
    return await prisma.usuario.update({
      where: { email },
      data: { password: passwordHash, debe_cambiar_password: true },
      omit: { password: true },
    });
  } catch (error) {
    if (error.code === RECORD_NOT_FOUND) {
      throw new UserNotFoundError();
    }
    throw error;
  }
}

async function findPasswordById(id_usuario) {
  const user = await prisma.usuario.findUnique({
    where: { id_usuario },
    select: { password: true },
  });

  return user?.password ?? null;
}

async function updatePasswordById(id_usuario, passwordHash) {
  try {
    return await prisma.usuario.update({
      where: { id_usuario },
      data: {
        password: passwordHash,
        debe_cambiar_password: false,
      },
      omit: { password: true },
    });
  } catch (error) {
    if (error.code === RECORD_NOT_FOUND) {
      throw new UserNotFoundError();
    }
    throw error;
  }
}

async function findAllUsers() {
  return prisma.usuario.findMany({
    select: {
      id_usuario: true,
      nombre: true,
      email: true,
      activo: true,
      rol: { select: { nombre: true } },
    },
  });
}

async function findFuncionariosActivos() {
  return prisma.usuario.findMany({
    where: { activo: true, rol: { nombre: ROLES.FUNCIONARIO } },
    select: { id_usuario: true, nombre: true },
  });
}

async function updateUser(id_usuario, updates) {
  try {
    return await prisma.usuario.update({
      where: { id_usuario },
      data: updates,
      select: {
        id_usuario: true,
        nombre: true,
        email: true,
        activo: true,
        rol: { select: { nombre: true } },
      },
    });
  } catch (error) {
    if (error.code === UNIQUE_CONSTRAINT_VIOLATION) {
      throw new EmailAlreadyInUseError();
    }
    if (error.code === FOREIGN_KEY_VIOLATION) {
      throw new RoleNotFoundError();
    }
    if (error.code === RECORD_NOT_FOUND) {
      throw new UserNotFoundError();
    }
    throw error;
  }
}

async function existsById(id_usuario) {
  const user = await prisma.usuario.findUnique({
    where: { id_usuario },
    select: { id_usuario: true },
  });

  return user !== null;
}

// Cantidad de solicitudes asignadas actualmente al usuario (asignacion vigente,
// sin fecha_fin), agrupadas por estado, segun su fecha de creacion (fecha_inicio)
// dentro de [desde, hastaExclusivo), igual que las metricas generales de
// solicitudes. Un extremo null deja el rango abierto de ese lado.
// Devuelve tambien el catalogo de estados para poder informar los que no tienen solicitudes.
async function countSolicitudesAsignadasByEstado(id_usuario, { desde, hastaExclusivo }) {
  const fecha_inicio = {};
  if (desde) {
    fecha_inicio.gte = desde;
  }
  if (hastaExclusivo) {
    fecha_inicio.lt = hastaExclusivo;
  }

  const where = {
    asignaciones: { some: { id_asignado: id_usuario, fecha_fin: null } },
    fecha_inicio,
  };

  const [estados, conteos] = await Promise.all([
    prisma.estado.findMany({
      select: { id_estado: true, nombre: true },
      orderBy: { id_estado: "asc" },
    }),
    prisma.solicitud.groupBy({
      by: ["id_estado"],
      where,
      _count: { _all: true },
    }),
  ]);

  return { estados, conteos };
}

module.exports = {
  existsById,
  countSolicitudesAsignadasByEstado,
  createUser,
  updatePasswordByEmail,
  findPasswordById,
  updatePasswordById,
  findAllUsers,
  findFuncionariosActivos,
  updateUser,
};