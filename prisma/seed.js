const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

const roles = [
  { nombre: "Administrador", descripcion: "Usuario con capacidades absolutas en el sistema" },
  { nombre: "Funcionario", descripcion: "Usuario con capacidad de procesar solicitudes" },
];

const tiposSolicitud = [
  { nombre: "Archivo", descripcion: "Solicitud para archivar documentos" },
  { nombre: "Desarchivo", descripcion: "Solicitud para desarchivar documentos y enviarlos" },
  { nombre: "Desarchivo interno", descripcion: "Solicitud para desarchivar documentos a peticion de un juez" },
];

const estados = [
  { nombre: "Pendiente" },
  { nombre: "En Proceso" },
  { nombre: "Finalizada" },
  { nombre: "Cancelada" },
];

// Usuario dummy para desarrollo: sin 2FA y sin obligacion de cambiar la contraseña
const adminDummy = {
  nombre: "Admin",
  email: "admin@gmail.com",
  password: "Admin1234",
  rol: "Administrador",
};

// upsert por nombre: el seed se puede ejecutar varias veces sin duplicar datos
async function main() {
  for (const rol of roles) {
    await prisma.rol.upsert({ where: { nombre: rol.nombre }, update: rol, create: rol });
  }

  for (const tipo of tiposSolicitud) {
    await prisma.tipoSolicitud.upsert({ where: { nombre: tipo.nombre }, update: tipo, create: tipo });
  }

  for (const estado of estados) {
    await prisma.estado.upsert({ where: { nombre: estado.nombre }, update: estado, create: estado });
  }

  const rolAdmin = await prisma.rol.findUnique({ where: { nombre: adminDummy.rol } });
  const datosAdmin = {
    id_rol: rolAdmin.id_rol,
    nombre: adminDummy.nombre,
    password: await bcrypt.hash(adminDummy.password, 10),
    activo: true,
    debe_cambiar_password: false,
    totp_habilitado: false,
    totp_secreto: null,
    totp_ultimo_paso: null,
  };
  await prisma.usuario.upsert({
    where: { email: adminDummy.email },
    update: datosAdmin,
    create: { ...datosAdmin, email: adminDummy.email },
  });

  console.log("Catalogos precargados: rol, tipo_solicitud, estado");
  console.log(`Usuario dummy: ${adminDummy.email} / ${adminDummy.password}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
