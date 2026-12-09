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

// Juzgados ({ numero, nombre }; numero es el codigo de juzgado) y sus ubicaciones en
// el archivo ({ juzgado, anio, localizacion, materia, observaciones }),
// exportados de la planilla Juzgados_con_ubicaciones.xlsx
const juzgados = require("./data/juzgados.json");
const ubicaciones = require("./data/ubicaciones.json");

const UBICACION_CAMPOS = [
  "id_juzgado",
  "anio",
  "localizacion",
  "materia",
  "observaciones",
];

function ubicacionKey(ubicacion) {
  return JSON.stringify(UBICACION_CAMPOS.map((campo) => ubicacion[campo] ?? null));
}

// ubicacion no tiene campo unico: solo se agregan las que todavia no estan, para
// que el seed se pueda ejecutar varias veces sin duplicarlas. No borra ni modifica
// las existentes. Devuelve cuantas agrego.
async function seedUbicaciones() {
  const registrados = await prisma.juzgado.findMany({ select: { id_juzgado: true, numero: true } });
  const idPorNumero = new Map(registrados.map((juzgado) => [juzgado.numero, juzgado.id_juzgado]));

  const existentes = await prisma.ubicacion.findMany();
  const claves = new Set(existentes.map(ubicacionKey));

  const nuevas = [];
  for (const { juzgado, ...datos } of ubicaciones) {
    const ubicacion = { ...datos, id_juzgado: idPorNumero.get(juzgado) };
    if (ubicacion.id_juzgado === undefined) {
      throw new Error(`ubicaciones.json referencia un juzgado inexistente: ${juzgado}`);
    }

    const clave = ubicacionKey(ubicacion);
    if (!claves.has(clave)) {
      claves.add(clave);
      nuevas.push(ubicacion);
    }
  }

  await prisma.ubicacion.createMany({ data: nuevas });
  return nuevas.length;
}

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

  // juzgado no tiene campo unico: se busca por numero para no duplicar
  const juzgadosExistentes = new Map(
    (await prisma.juzgado.findMany()).map((juzgado) => [juzgado.numero, juzgado])
  );
  for (const juzgado of juzgados) {
    const existente = juzgadosExistentes.get(juzgado.numero);
    if (existente && existente.nombre !== juzgado.nombre) {
      await prisma.juzgado.update({ where: { id_juzgado: existente.id_juzgado }, data: juzgado });
    }
  }
  await prisma.juzgado.createMany({
    data: juzgados.filter((juzgado) => !juzgadosExistentes.has(juzgado.numero)),
  });

  const ubicacionesAgregadas = await seedUbicaciones();

  const rolAdmin =await prisma.rol.findUnique({ where: { nombre: adminDummy.rol } });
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

  console.log("Catalogos precargados: rol, tipo_solicitud, estado, juzgado, ubicacion");
  console.log(`Juzgados: ${juzgados.length}. Ubicaciones agregadas: ${ubicacionesAgregadas} de ${ubicaciones.length}`);
  console.log(`Usuario dummy: ${adminDummy.email} / ${adminDummy.password}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
