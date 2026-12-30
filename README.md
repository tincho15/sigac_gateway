# SIGAC Gateway

Backend inicial con Express.js y Prisma para PostgreSQL.

## Estructura

```text
Dockerfile        Imagen del backend
compose.yaml      Servicios del backend y PostgreSQL
.dockerignore     Archivos excluidos del contexto de Docker
src/
  config/          Configuracion compartida (Prisma)
  controllers/     Manejo de solicitudes HTTP
  errors/          Errores de dominio
  repositories/    Acceso a datos
  routes/          Definicion de rutas
  services/        Logica de aplicacion
  validators/      Validacion de datos de entrada
  app.js           Configuracion de Express
  server.js        Inicio y cierre del servidor
```

Las capas de cada funcionalidad se ubican directamente en estas carpetas dentro de `src`.

## Requisitos

- Node.js 24.9 o superior (lo requieren los tests con Jest, ver [Tests](#tests))
- PostgreSQL

## Configuracion

1. Instalar dependencias:

   ```sh
   npm install
   ```

2. Copiar `.env.example` a `.env` y configurar `DATABASE_URL` para que Prisma pueda conectarse desde el entorno local. Por ejemplo:

   ```env
   DATABASE_URL="postgresql://sigac_user:postgres@localhost:5432/sigac?schema=public"
   ```

3. Levantar PostgreSQL (opcional si ya tienes uno instalado; requiere Docker):

   ```sh
   docker compose up -d db
   ```

4. Crear las tablas y precargar los catalogos (`rol`, `tipo_solicitud`, `estado`):

   ```sh
   npm run db:setup
   ```

   `npm install` ya genera el cliente de Prisma; si cambia el schema, ejecutar `npm run prisma:generate`.

5. Iniciar el servidor:

   ```sh
   npm run dev
   ```

## Docker

La configuracion de Docker incluye:

- `Dockerfile`: construye la imagen del backend con Node.js 24, instala las dependencias, genera el cliente de Prisma y expone el puerto `3000`.
- `compose.yaml`: define el backend y PostgreSQL 17 Alpine. El backend espera a que la base de datos pase su comprobacion de salud.
- `.dockerignore`: excluye dependencias locales, archivos de Git y `.env` de la imagen.

Para construir y levantar ambos servicios:

```sh
docker compose up --build
```

Compose usa los valores predeterminados de `.env.example` para la base de datos (`sigac_user`, `postgres`, `sigac`) y expone el backend en `http://localhost:3000` y PostgreSQL en `localhost:5432`. Los datos de PostgreSQL se guardan en el volumen `sigac_db_data`. Si un puerto ya esta ocupado, se puede cambiar con `BACKEND_PORT` o `POSTGRES_PORT` en `.env`.

El contenedor del backend no ejecuta las migraciones ni el seed automaticamente. Con los servicios levantados y `DATABASE_URL` configurada para `localhost`, ejecuta:

```sh
npm run db:setup
```

Para detener los servicios sin borrar los datos:

```sh
docker compose down
```

## Tests

Tests unitarios con Jest en `tests/`, uno por modulo de `src/services`,
`src/repositories` y `src/validators`. Los servicios mockean los repositorios y los
repositorios mockean el cliente de Prisma (`tests/helpers/prisma.mock.js`): no hace
falta una base de datos, pero si el cliente de Prisma generado
(`npm run prisma:generate`).

Requieren Node.js 24.9 o superior: `otplib` (usado en `src/services/totp.service.js`)
carga dependencias que solo se publican como ES Modules (`@noble/hashes`), y Jest 30
solo puede hacer `require()` de ES Modules a partir de Node 24.9 (de ahi el flag
`--experimental-vm-modules` en los scripts `test` y `test:coverage`). Con una version
anterior los tests fallan con `ERR_REQUIRE_ESM`.

```sh
npm test                # corre los tests
npm run test:coverage   # con reporte de coverage (HTML en coverage/lcov-report)
```

`npm run test:coverage` falla si el coverage de `src/services`, `src/repositories` o
`src/validators` baja del 80%.

En cada pull request a `develop` o `main`, GitHub Actions (`.github/workflows/tests.yml`)
corre los tests y verifica con [diff-cover](https://github.com/Bachmann1234/diff_cover)
que las lineas de `src` que agrega o modifica el PR tengan al menos 80% de coverage.
El detalle queda en el resumen del job. Para verlo localmente (requiere Python):

```sh
pip install diff-cover
npm run test:coverage
diff-cover coverage/cobertura-coverage.xml --compare-branch=origin/develop --fail-under=80
```

## Base de datos

El modelo esta en `prisma/schema.prisma` y las migraciones versionadas en `prisma/migrations`. Todos los `id` son enteros autoincrementales asignados por la base.

| Script               | Uso                                                                 |
| -------------------- | ------------------------------------------------------------------- |
| `npm run db:up`      | Levanta el backend y PostgreSQL con Docker Compose                  |
| `npm run db:down`    | Detiene los servicios (los datos se conservan en el volumen)        |
| `npm run db:setup`   | Aplica las migraciones pendientes y ejecuta el seed                 |
| `npm run db:migrate` | Crea una migracion nueva despues de cambiar el schema (desarrollo)  |
| `npm run db:seed`    | Vuelve a ejecutar las precargas (no duplica datos)                  |
| `npm run db:reset`   | Borra la base, reaplica migraciones y seed                          |
| `npm run db:studio`  | Abre Prisma Studio para ver los datos                               |

Al cambiar el schema, ejecutar `npm run db:migrate -- --name descripcion_del_cambio` y commitear la carpeta generada en `prisma/migrations`. Los demas aplican el cambio con `npm run db:setup`.

El seed precarga los juzgados y sus ubicaciones en el archivo desde `prisma/data/juzgados.json` y `prisma/data/ubicaciones.json`, exportados de la planilla `Juzgados_con_ubicaciones.xlsx`. En `juzgado`, `numero` es el codigo de juzgado de la planilla. Cada ubicacion corresponde a un juzgado y a un solo año de archivo (los rangos de años de la planilla se cargan como una fila por año); al volver a ejecutar el seed solo se agregan las que falten, sin borrar ni modificar las existentes.

## Endpoints

- `GET /health`: comprueba que el servidor responde y que Prisma puede consultar la base de datos. Devuelve `200` si esta conectada y `503` si no lo esta.
- `GET /users`: devuelve todos los usuarios con `id_usuario`, `nombre`, `email`, `activo` y `rol` (nombre del rol). Primero los activos y despues los inactivos, cada grupo ordenado alfabeticamente por nombre (sin distinguir mayusculas ni tildes).
- `GET /users/funcionarios`: devuelve `id_usuario` y `nombre` de los usuarios activos con rol `Funcionario`, ordenados por nombre. Requiere autenticacion y rol `Administrador` o `Funcionario`.
- `POST /users`: crea un usuario a partir de `email`, `nombre` e `id_rol`. Devuelve `201` con los datos del usuario y la contraseña generada, `400` si los datos son invalidos o el rol no existe y `409` si el email ya esta registrado. La contraseña se guarda hasheada con bcrypt, por lo que esta respuesta es la unica vez que puede verse en claro.
- `PATCH /users/:id`: actualiza parcialmente `email`, `nombre`, `id_rol` o `activo`. Debe enviarse al menos un campo; los campos provistos se validan y el email se normaliza a minusculas. Devuelve `200` con los datos actualizados, `400` si la solicitud es invalida o el rol no existe, `404` si el usuario no existe y `409` si el email ya esta registrado. Requiere autenticacion y rol `Administrador`.
- `GET /users/:id/metricas`: devuelve la cantidad de solicitudes asignadas actualmente al usuario (una `asignacion` sin `fecha_fin` con su `id_asignado`) agrupadas por el estado de la solicitud. Acepta un rango de fechas opcional con los mismos parametros, formato y criterio que las metricas generales de solicitudes: `fecha_desde` y `fecha_hasta` con formato `YYYY-MM-DD` (p. ej. `?fecha_desde=2026-12-01&fecha_hasta=2026-12-31`). Ambos extremos son opcionales e inclusivos, se aplican sobre la fecha de creacion de la solicitud (`fecha_inicio`) y los dias se interpretan en hora de Uruguay (UTC-3). Sin fechas, cuenta todas las solicitudes asignadas al usuario. Cualquier otro parametro devuelve `400`. La respuesta incluye todos los estados del catalogo, tambien los que no tienen solicitudes: `{ status, id_usuario, fecha_desde, fecha_hasta, total, solicitudes: [{ id_estado, nombre, cantidad }] }`. Devuelve `200` con las metricas, `400` si el id no es un entero positivo, alguna fecha es invalida, `fecha_desde` es posterior a `fecha_hasta` o se envia un parametro desconocido, `403` si el usuario no es `Administrador` y `404` si el usuario no existe. Requiere autenticacion y rol `Administrador`.
- `GET /solicitudes`: lista las solicitudes, de la mas reciente a la mas antigua. Un `Administrador` ve todas; cualquier otro usuario, solo las que tiene asignadas actualmente. Pagina con `page` (por defecto `1`) y `limit` (por defecto `10`, maximo `100`) y acepta filtros opcionales que se combinan entre si (la solicitud debe cumplir todos): `id_solicitud` (numero exacto), `id_estado` (uno o varios, separados por coma o repitiendo el parametro: `?id_estado=1,2`), `fecha_desde` y `fecha_hasta` (rango de `fecha_inicio`, formato `YYYY-MM-DD`, ambos inclusivos y en hora de Uruguay), y `id_juzgado`, `iue` y `nro_archivo`, que buscan solicitudes que contengan un expediente que cumpla todos los enviados (p. ej. `?id_juzgado=3&nro_archivo=A-77`; como el numero de archivo se repite entre juzgados, sin `id_juzgado` busca en todos). El `iue` se normaliza igual que en el alta y `nro_archivo` no distingue mayusculas. Responde `200` con `total`, `page`, `limit`, `totalPages` y `solicitudes` (lista vacia si no hay coincidencias); `400` con `errors` si algun parametro es invalido, se repite (salvo `id_estado`), se envia vacio o es desconocido, o si `fecha_desde` es posterior a `fecha_hasta`; y `500` si falla la consulta. Requiere autenticacion y rol `Administrador` o `Funcionario`.
- `POST /solicitudes`: registra una solicitud y sus expedientes desde el formulario. Ver [Registro de solicitudes](#registro-de-solicitudes).
- `POST /solicitudes/extraccion`: lee el documento de una solicitud (ODT, PDF o fotos) y devuelve un borrador para revisar. No guarda nada. Ver [Solicitudes desde un documento](#solicitudes-desde-un-documento).
- `GET /solicitudes/:id`: devuelve el detalle de una solicitud: datos generales (incluidas `fecha_inicio` y `fecha_fin`), `tipo`, `estado`, `usuario`, `email` de origen, la `asignacion` vigente (asignado y asignador), los `expedientes` vinculados (con juzgado y ubicacion), los `documentos` y el `historial` (del mas reciente al mas antiguo; ver [Historial de solicitudes](#historial-de-solicitudes)). Un `Administrador` puede ver cualquier solicitud; cualquier otro usuario solo las que tiene asignadas actualmente (una `asignacion` sin `fecha_fin` con su `id_asignado`). Devuelve `200` con el detalle, `400` si el id no es un entero positivo, `403` si el usuario no tiene permiso y `404` si la solicitud no existe. Requiere autenticacion.
- `PATCH /solicitudes/:id`: modifica los datos de una solicitud: `id_tipo`, `origen`, `observaciones` y/o `expedientes`. Debe enviarse al menos un campo y solo cambian los enviados (`observaciones: null` las borra). El estado no se modifica aca (ver `PATCH /solicitudes/:id/estado`). Si se envia `expedientes`, es la lista completa de la solicitud: los vinculados que no esten se desvinculan y las observaciones de cada vinculo se reemplazan por las enviadas. Cada expediente es `{ id_expediente, observaciones?, iue?, ficha?, nro_archivo?, id_juzgado? }` para uno ya registrado (los datos enviados se corrigen en el expediente, por lo que el cambio se ve en todas las solicitudes que lo incluyan; `null` borra un identificador) o `{ iue?, ficha?, nro_archivo?, id_juzgado, observaciones? }` para agregar uno por sus datos, igual que en el alta. Un `Administrador` puede modificar cualquier solicitud; un `Funcionario`, solo las que tiene asignadas actualmente. Las solicitudes `Finalizada` o `Cancelada` no se pueden modificar. El cambio se hace en una transaccion: si falla, la solicitud conserva sus datos originales. Devuelve `200` con el detalle actualizado (mismo formato que `GET /solicitudes/:id`); `400` si los datos son invalidos o el tipo, juzgado o expediente indicado no existe; `403` si el usuario no tiene permiso; `404` si la solicitud no existe; `409` si la solicitud esta finalizada o cancelada, o si los datos de un expediente contradicen otro ya registrado (p. ej. un IUE que ya pertenece a otro expediente); y `500` con el mensaje "No se pudieron guardar los cambios. Por favor, intente nuevamente". Requiere autenticacion y rol `Administrador` o `Funcionario`.
- `PATCH /solicitudes/:id/estado`: cambia el estado de una solicitud. Recibe `{ "id_estado": <id> }`. Un `Administrador` puede cambiar cualquier solicitud; un `Funcionario`, solo las que tiene asignadas actualmente. Se puede pasar de cualquier estado a cualquier otro. Al pasar a `Finalizada` o `Cancelada` se registra `fecha_fin` en la solicitud; si despues se pasa a otro estado, `fecha_fin` vuelve a `null`. El cambio se hace en una transaccion: si falla, la solicitud conserva su estado anterior. Devuelve `200` con `id_solicitud`, `fecha_fin` y el nuevo `estado`; `400` si el id o `id_estado` no son enteros positivos o el estado no existe; `403` si el usuario no tiene permiso; `404` si la solicitud no existe; y `500` con el mensaje "No se pudo actualizar el estado de la solicitud. Por favor, intente nuevamente". Requiere autenticacion y rol `Administrador` o `Funcionario`.
- `GET /solicitudes/:id/testigos`: genera un testigo por cada expediente de la solicitud (el placeholder que ocupa su lugar mientras esta desarchivado). No guarda nada: devuelve los datos para que el frontend los muestre, permita corregirlos e imprima. Cada elemento de `testigos` tiene `expediente` (`id_expediente`, `iue`, `ficha`, `nro_archivo`), `juzgado` (`id_juzgado`, `numero`, `nombre`), `anio_archivo` (el año del `nro_archivo`, que tiene la forma `ordinal/año`, p. ej. `1/2016`; `null` si el expediente no tiene `nro_archivo` o no tiene esa forma), `ubicaciones` (todas las del juzgado del expediente para `anio_archivo`, cada una con `id_ubicacion`, `localizacion`, `sector`, `anio`, `materia` y `observaciones`; `materia` y `observaciones` indican que hay en esa ubicacion; `sector` es `Planta Baja`, `Piso 1`, `SubSuelo` o `Deposito Remates` segun el prefijo `PB`, `P1`, `SS` o `DR` de la localizacion, o `null` si no tiene uno; la lista queda vacia si no se conoce el año o el juzgado no tiene ubicaciones para ese año), `solicitud` (`id_solicitud`, `tipo`, `origen`, `fecha_inicio`), `generado_por` (`id_usuario`, `nombre`) y `fecha_generacion`. La solicitud debe estar `En Proceso`. Un `Administrador` puede generarlos para cualquier solicitud; un `Funcionario`, solo para las que tiene asignadas actualmente. Devuelve `200` con `{ status, testigos }`; `400` si el id no es un entero positivo; `403` si el usuario no tiene permiso; `404` si la solicitud no existe; y `409` si la solicitud no esta `En Proceso`. Requiere autenticacion y rol `Administrador` o `Funcionario`.
- `PATCH /expedientes/:id`: corrige los datos de un expediente ya registrado: `iue`, `ficha`, `nro_archivo` y/o `id_juzgado`. Debe enviarse al menos un campo y solo cambian los enviados; `null` borra un identificador, pero debe conservar al menos uno. El cambio se ve en todas las solicitudes y transferencias que lo incluyan, tambien en las solicitudes cerradas. Un `Administrador` puede editar cualquiera; un `Funcionario`, solo los que esten en una solicitud abierta (ni `Finalizada` ni `Cancelada`) que tenga asignada actualmente. Devuelve `200` con `id_expediente`, `iue`, `ficha`, `nro_archivo`, `juzgado` y `ubicacion`; `400` si los datos son invalidos, el juzgado no existe o quedaria sin identificadores; `403` si el usuario no tiene permiso; `404` si el expediente no existe; `409` si el IUE ya pertenece a otro expediente o si tiene una ubicacion asignada en otro juzgado; y `500` con el mensaje "No se pudieron guardar los cambios. Por favor, intente nuevamente". Cada cambio queda registrado (ver [Historial de expedientes](#historial-de-expedientes)). Requiere autenticacion y rol `Administrador` o `Funcionario`.
- `GET /juzgados`: devuelve el catalogo completo de juzgados con `id_juzgado`, `numero` y `nombre`, ordenado por nombre. Requiere autenticacion y rol `Administrador` o `Funcionario`.
- `GET /expedientes`: lista los expedientes registrados, con filtros opcionales por IUE, numero de archivo, ficha y juzgado. Ver [Listado de expedientes](#listado-de-expedientes).
- `GET /transferencias`: lista las transferencias registradas, con filtros opcionales por juzgado y fecha. Ver [Listado de transferencias](#listado-de-transferencias).
- `POST /transferencias/extraccion`: lee un relacionado de transferencia y devuelve un borrador para revisar. No guarda nada. Ver [Carga de transferencias](#carga-de-transferencias).
- `POST /transferencias`: registra una transferencia ya revisada, con sus expedientes. Ver [Carga de transferencias](#carga-de-transferencias).
- `GET /transferencias/:id/exportacion`: descarga los datos de una transferencia en un archivo CSV. Ver [Exportacion de transferencias](#exportacion-de-transferencias).

## Autenticacion y control de roles

La autenticacion se realiza con tokens JWT y los permisos se verifican mediante los middlewares `authenticate` y `authorizeRoles`.

### Inicio de sesion

`POST /auth/login` es publico. Recibe las credenciales en formato JSON:

```json
{
  "email": "usuario@example.com",
  "password": "contraseña"
}
```

Si las credenciales son validas y el usuario esta activo, responde `200` con los datos del usuario y un token JWT. Si el usuario tiene activada la verificacion en dos pasos, en lugar del token responde `{ "status": "2fa_required", "tempToken": "..." }` y el login se completa en `POST /auth/2fa/login` (ver [Autenticacion de dos factores](#autenticacion-de-dos-factores-google-authenticator)). El token no se almacena en el servidor; se debe enviar en las solicitudes protegidas. El email se normaliza a minusculas. Una solicitud invalida devuelve `400` y las credenciales incorrectas o un usuario inactivo devuelven `401`.

Configura `JWT_SECRET` en el entorno del servidor con un valor secreto. `JWT_EXPIRES_IN` define la duracion del token y es opcional; si no se configura, el token vence en una hora.

Cada token incluye un identificador unico (`jti`), que se usa para poder revocarlo al cerrar sesion.

### Cierre de sesion

`POST /auth/logout` requiere `Authorization: Bearer <token>` y no recibe cuerpo. Revoca el token con el que se hace la solicitud y responde `200`:

```json
{
  "status": "success",
  "message": "Sesión cerrada"
}
```

Solo se cierra la sesion de ese token; otras sesiones del mismo usuario siguen activas. Despues del logout, cualquier solicitud con ese token responde `401`. Sin token, o con un token invalido, vencido o ya revocado, el endpoint responde `401`.

Los tokens revocados se guardan en la tabla `token_revocado` (`jti`, `id_usuario`, `expira_en`, `revocado_en`) hasta que vencen. Una vez vencido, `jwt.verify` ya rechaza el token, por lo que su fila deja de ser necesaria: cada logout borra los registros con `expira_en` anterior a la fecha actual.

### Proteccion de rutas

1. `authenticate` requiere el encabezado `Authorization: Bearer <token>`, verifica la firma y vencimiento del JWT, comprueba que el token tenga `jti` y no haya sido revocado, y vuelve a buscar al usuario en la base de datos. Si el token no es valido o fue revocado, o si el usuario no existe o esta desactivado, responde `401`. Si la verificacion es exitosa, adjunta el usuario actual a `req.user`, los datos del token (`jti`, `exp`) a `req.auth` y continua.
2. `authorizeRoles(...rolesPermitidos)` debe ejecutarse despues de `authenticate`. Comprueba el nombre del rol de `req.user`; si el usuario no esta autenticado responde `401` y si su rol no esta permitido responde `403`.

Por ejemplo, `POST /users` requiere un token valido y el rol `Administrador`. Para permitir mas de un rol, se pueden indicar varios nombres, por ejemplo `authorizeRoles("Administrador", "Funcionario")`. Los roles iniciales precargados son `Administrador` y `Funcionario`.

Ejemplo de solicitud a una ruta protegida:

```http
POST /users
Authorization: Bearer <token>
Content-Type: application/json
```

Al agregar proteccion a otra ruta, importa ambos middlewares y colocalos antes del controlador:

```js
router.post("/", authenticate, authorizeRoles("Administrador"), controller);
```

## Autenticacion de dos factores (Google Authenticator)

El JWT se complementa con un segundo factor TOTP (RFC 6238): un codigo de 6 digitos que cambia cada 30 segundos y que genera Google Authenticator (o cualquier app compatible: Microsoft Authenticator, Authy, 1Password, etc.) en el celular del usuario. **Es obligatoria**: en su primer inicio de sesion cada usuario tiene que activarla antes de poder usar el sistema. Una vez activa, la contraseña sola ya no alcanza para iniciar sesion.

### Como funciona

```text
Primer login (2FA todavia no activado)
  POST /auth/login       -> { status: "success", user: { ..., debe_activar_2fa: true }, token }
  Con ese token solo se puede usar: /auth/me, /auth/logout, /auth/2fa/status|setup|enable
  y /users/change-password. El resto de las rutas protegidas responde 403
  { code: "TWO_FACTOR_SETUP_REQUIRED" } hasta que se active el 2FA.

Activacion
  POST /auth/2fa/setup   -> el backend genera un secreto y devuelve un QR
  (el usuario escanea el QR con Google Authenticator)
  POST /auth/2fa/enable  -> el usuario envia un codigo de la app; si es valido, el 2FA queda activo
                            y el mismo token pasa a tener acceso completo
  POST /auth/2fa/setup   -> el backend genera un secreto y devuelve un QR
  (el usuario escanea el QR con Google Authenticator)
  POST /auth/2fa/enable  -> el usuario envia un codigo de la app; si es valido, el 2FA queda activo

Login con 2FA activo
  POST /auth/login       -> email + contraseña correctos => { status: "2fa_required", tempToken }
  POST /auth/2fa/login   -> tempToken + codigo de la app  => { status: "success", user, token }
```

- El secreto TOTP se guarda **cifrado** (AES-256-GCM) en `usuario.totp_secreto` con la clave `TOTP_ENCRYPTION_KEY`. Si se filtra la base, sin esa clave no se pueden generar codigos.
- El `tempToken` es un JWT de 5 minutos con una audiencia distinta a la del token de acceso: no sirve para entrar a rutas protegidas, se usa una sola vez y admite 5 codigos incorrectos; despues hay que volver a ingresar la contraseña.
- Un mismo codigo no se acepta dos veces (`usuario.totp_ultimo_paso`) y se tolera ±30 s de diferencia de reloj entre el servidor y el celular.
- Los tokens de acceso ahora llevan la audiencia `sigac:access`; los emitidos antes de esta version dejan de ser validos y hay que volver a iniciar sesion.

### 2FA obligatoria en el primer login

- El login y `GET /auth/me` devuelven `user.debe_activar_2fa`. Es `true` mientras el usuario no haya activado el 2FA (incluye a los usuarios que ya existian antes de este cambio y a los que un administrador les reseteo el 2FA).
- La regla se aplica en el backend, no solo en la pantalla: el middleware `authenticate` (`src/middlewares/auth.middleware.js`) rechaza con `403` y `code: "TWO_FACTOR_SETUP_REQUIRED"` a quien todavia no lo activo. Las rutas necesarias para activarlo usan `authenticateAllowingTwoFactorSetup`.
- Orden en el primer login de un usuario nuevo: primero cambia la contraseña temporal (`debe_cambiar_password`) y despues activa el 2FA. El frontend lo resuelve en `lib/auth/redirects.ts`: `/change-password` → `/activar-2fa` → `/solicitudes`.
- Si un usuario desactiva su 2FA desde **Seguridad**, vuelve a quedar pendiente y el sistema le pide activarlo otra vez (sirve para pasar la cuenta a un celular nuevo).
- `TWO_FACTOR_REQUIRED=false` en el `.env` lo vuelve opcional (por ejemplo en desarrollo). Por defecto es obligatoria.

Para proteger una ruta nueva no hace falta nada extra: `authenticate` ya exige el 2FA. Solo si la ruta tiene que funcionar antes de activarlo, usar `authenticateAllowingTwoFactorSetup`.

### Paso a paso: configuracion

#### Backend (este repositorio)

1. Instalar las dependencias nuevas (`otplib` y `qrcode`):

   ```sh
   npm install
   ```

2. Generar una clave de cifrado de 32 bytes:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. Agregar las variables al `.env` (ver `.env.example`):

   ```env
   TOTP_ENCRYPTION_KEY=<los 64 caracteres hexadecimales del paso 2>
   TOTP_ISSUER=SIGAC
   TWO_FACTOR_TOKEN_EXPIRES_IN=5m
   TWO_FACTOR_REQUIRED=true
   ```

   `TOTP_ISSUER` es el nombre que muestra Google Authenticator junto a la cuenta, `TWO_FACTOR_TOKEN_EXPIRES_IN` la vigencia del paso intermedio y `TWO_FACTOR_REQUIRED` si la 2FA es obligatoria (`true` por defecto). Las tres son opcionales.

   > **Importante:** usar la misma `TOTP_ENCRYPTION_KEY` en todos los entornos que compartan la base y no cambiarla. Si se pierde o se cambia, los secretos guardados no se pueden descifrar y cada usuario con 2FA debera ser reseteado (`POST /users/reset-2fa`) y volver a activarlo. No commitear el `.env`.

   Con Docker, `compose.yaml` toma estas variables del `.env` y se las pasa al contenedor del backend.

4. Aplicar la migracion `20261118000000_usuario_totp`, que agrega `totp_habilitado`, `totp_secreto` y `totp_ultimo_paso` a la tabla `usuario`:

   ```sh
   npm run db:deploy
   ```

   `npm install` regenera el cliente de Prisma; si no se ejecuto, correr `npm run prisma:generate`.

5. Reiniciar el backend (`npm run dev`, o `docker compose up --build` con Docker).

#### Frontend (`sigac_front`)

1. Verificar que `BACKEND_URL` en el `.env` del frontend apunte a la URL donde escucha el backend.
2. Levantar el frontend (`npm run dev`). No hace falta instalar dependencias nuevas.

El frontend no guarda los JWT en `localStorage`: los Route Handlers de Next (`app/api/auth/...`) los guardan en cookies `httpOnly` (`sigac_session` para la sesion y `sigac_2fa` para el paso intermedio), asi el JavaScript del navegador nunca accede a ellos.

### Paso a paso: uso

#### Activar la verificacion en dos pasos (primer login)

1. Instalar **Google Authenticator** en el celular (Google Play o App Store).
2. Iniciar sesion en SIGAC. Si es un usuario nuevo, primero se pide cambiar la contraseña temporal. Despues el sistema lleva automaticamente a **Activá la verificación en dos pasos** (`/activar-2fa`) y no deja ir a otra pantalla hasta completarlo.
3. Tocar **Activar verificacion en dos pasos**. Se muestra un codigo QR y una clave de texto.
4. En Google Authenticator tocar **+** → **Escanear un codigo QR** y apuntar al QR. Si no se puede escanear, elegir **Ingresar una clave de configuracion**, escribir la clave mostrada y seleccionar **Basada en el tiempo**.
5. La app agrega la cuenta `SIGAC (email)` y muestra un codigo de 6 digitos. Escribirlo en el campo y tocar **Confirmar y activar**.
6. El 2FA queda activo y el sistema redirige a la pantalla de inicio. Desde ese momento el login pide el codigo de la app.

El estado se puede consultar despues en **Seguridad**, en el menu lateral (`/cuenta/seguridad`).

#### Iniciar sesion con 2FA

1. Ingresar email y contraseña como siempre.
2. El formulario pasa a **Verificacion en dos pasos**: abrir Google Authenticator y escribir el codigo actual de la cuenta SIGAC.
3. Si el codigo vence mientras se escribe, usar el siguiente. Tras 5 codigos incorrectos o 5 minutos hay que volver a ingresar la contraseña.

#### Desactivar la verificacion en dos pasos

En **Seguridad**, ingresar la contraseña y un codigo actual de la app y tocar **Desactivar verificacion en dos pasos**. Se piden ambos para que alguien con una sesion abierta ajena no pueda quitarla. Como la 2FA es obligatoria, despues de desactivarla el sistema pide activarla de nuevo; se usa para pasar la cuenta a otro celular.

#### Perdida del celular

Si el usuario ya no tiene acceso a la app, un administrador puede desactivarle el 2FA:

```http
POST /users/reset-2fa
Authorization: Bearer <token de un Administrador>
Content-Type: application/json

{ "email": "usuario@example.com" }
```

En el proximo login el usuario entra con la contraseña y el sistema le exige activar el 2FA con su nuevo celular.

### Endpoints

| Metodo y ruta            | Autenticacion          | Body                  | Respuestas                                                                                                               |
| ------------------------ | ---------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `POST /auth/login`       | Publica                | `{ email, password }` | `200` `{ status: "success", user, token }` (`user.debe_activar_2fa` indica si falta activarlo) o `{ status: "2fa_required", tempToken }`; `401` credenciales invalidas |
| `POST /auth/2fa/login`   | Publica (tempToken)    | `{ tempToken, code }` | `200` `{ status: "success", user, token }`; `401` codigo incorrecto o tempToken vencido/usado; `429` demasiados intentos |
| `GET /auth/2fa/status`   | Bearer                 | -                     | `200` `{ status: "success", enabled }`                                                                                   |
| `POST /auth/2fa/setup`   | Bearer                 | -                     | `200` `{ secret, otpauthUrl, qrCode }` (`qrCode` es un data URL PNG); `409` si ya esta activo                            |
| `POST /auth/2fa/enable`  | Bearer                 | `{ code }`            | `200` `{ enabled: true }`; `400` codigo incorrecto o sin `setup` previo; `409` si ya esta activo                         |
| `POST /auth/2fa/disable` | Bearer                 | `{ password, code }`  | `200` `{ enabled: false }`; `400` contraseña o codigo incorrectos, o 2FA no activo                                       |
| `POST /users/reset-2fa`  | Bearer + Administrador | `{ email }`           | `200` `{ email, totp_habilitado: false }`; `404` si el usuario no existe                                                 |

`GET /auth/2fa/status`, `setup` y `enable` funcionan aunque el 2FA todavia no este activo. Cualquier otra ruta protegida responde `403` `{ code: "TWO_FACTOR_SETUP_REQUIRED" }` en ese caso, incluido `POST /auth/2fa/disable`.

`code` acepta 6 digitos con o sin espacio (`"123456"` o `"123 456"`). En las rutas autenticadas un codigo incorrecto responde `400` (no `401`) para no confundirse con un token de acceso vencido.

### Probar con curl

Los ejemplos usan el puerto por defecto del backend (`3000`); ajustarlo si se configuro otro.

```sh
# 1. Login (todavia sin 2FA): copiar el "token" de la respuesta
curl -s -X POST http://localhost:3000/auth/login -H "Content-Type: application/json" \
  -d '{"email":"usuario@example.com","password":"<contraseña>"}'

# 2. Generar el QR: pegar el valor de "qrCode" en la barra del navegador y escanearlo, o cargar "secret" a mano
curl -s -X POST http://localhost:3000/auth/2fa/setup -H "Authorization: Bearer <token>"

# 3. Confirmar con el codigo que muestra la app
curl -s -X POST http://localhost:3000/auth/2fa/enable -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" -d '{"code":"123456"}'

# 4. Repetir el paso 1: ahora responde "2fa_required" con un "tempToken"

# 5. Completar el login con el codigo actual de la app
curl -s -X POST http://localhost:3000/auth/2fa/login -H "Content-Type: application/json" \
  -d '{"tempToken":"<tempToken>","code":"654321"}'
```

### Archivos involucrados

- `src/services/totp.service.js`: genera el secreto, la URI `otpauth://`, el QR y verifica codigos (`otplib`, `qrcode`).
- `src/services/crypto.service.js`: cifra y descifra el secreto con `TOTP_ENCRYPTION_KEY`.
- `src/services/two-factor.service.js`: activacion, desactivacion, login en dos pasos, limite de intentos y reseteo administrativo.
- `src/services/token.service.js`: token de acceso (`sigac:access`) y token intermedio de 2FA (`sigac:2fa`).
- `src/config/two-factor.js` y `src/middlewares/auth.middleware.js`: 2FA obligatoria (`TWO_FACTOR_REQUIRED`) y bloqueo de rutas hasta activarla.
- `src/controllers/two-factor.controller.js`, `src/validators/two-factor.validator.js`, `src/repositories/two-factor.repository.js`, `src/errors/two-factor.errors.js`.

### Limitaciones conocidas

- El contador de intentos fallidos del paso intermedio vive en memoria: funciona con una sola instancia del backend. Si se escalan varias replicas, hay que moverlo a Redis o a la base.
- Mientras el 2FA no esta activo, el token del primer login sirve para activarlo con solo la contraseña. Si alguien conoce la contraseña de un usuario que todavia no lo activo, podria registrar su propio celular; por eso conviene que cada usuario lo active apenas recibe su cuenta.

## Historial de solicitudes

Cada cambio de una solicitud queda registrado en `historial_solicitud` (RF09), con la fecha, el usuario responsable, la `accion` y un `detalle` legible. El registro se guarda en la misma transaccion que el cambio: si el cambio falla, tampoco queda el registro. Lo devuelve `GET /solicitudes/:id` en `historial`.

| Accion             | Cuando                                                  | Ejemplo de `detalle`                                    |
| ------------------ | ------------------------------------------------------- | ------------------------------------------------------- |
| `Creación`         | `POST /solicitudes`                                     | `Solicitud creada en estado Pendiente con 3 expedientes` |
| `Cambio de estado` | `PATCH /solicitudes/:id/estado`                         | `Pendiente → En Proceso`                                |
| `Asignación`       | Asignacion de una solicitud que no estaba asignada      | `Asignada a Ana Pérez`                                  |
| `Reasignación`     | Asignacion de una solicitud que ya estaba asignada      | `Reasignada de Ana Pérez a Luis Gómez`                  |
| `Modificación`     | `PATCH /solicitudes/:id`                                | `Se modificó: tipo, observaciones y expedientes`        |

No se registra lo que no cambia nada: pasar al mismo estado, asignar al mismo funcionario o guardar una edicion con los mismos valores. En una modificacion, `expedientes` cuenta si se agrega o quita alguno, cambia la observacion de alguno en la solicitud o se corrige algun dato de un expediente.

Las solicitudes creadas automaticamente (sin `id_usuario`) no registran su creacion, porque el historial exige el usuario responsable. Los cambios anteriores a este registro no figuran en el historial.

## Historial de expedientes

Cada correccion de los datos de un expediente queda registrada en `historial_expediente`, con la fecha, el usuario responsable, la accion `Modificación` y un `detalle` con el valor anterior y el nuevo de cada dato que cambio, p. ej. `IUE: 2-1/2024 → 2-10/2024; ficha: (vacío) → F-9`. Se registra tanto si se corrige con `PATCH /expedientes/:id` como con `PATCH /solicitudes/:id` (que ademas lo registra en el historial de la solicitud), en la misma transaccion que el cambio. Guardar los mismos valores no se registra. Por ahora ningun endpoint devuelve este historial.

## Registro de solicitudes

`POST /solicitudes` registra una solicitud con sus expedientes en una unica transaccion: si algo falla no queda nada guardado (ni la solicitud ni expedientes nuevos). Requiere autenticacion y rol `Administrador`.

```json
{
  "id_tipo": 2,
  "origen": "Juzgado 3",
  "observaciones": "Texto libre",
  "expedientes": [
    { "id_expediente": 15, "observaciones": "Expediente ya registrado" },
    { "iue": "2-12345/2024", "ficha": "F-9", "nro_archivo": "A-77", "id_juzgado": 3 }
  ]
}
```

| Campo            | Reglas                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------- |
| `id_tipo`        | Obligatorio. Entero positivo de un `tipo_solicitud` existente                            |
| `origen`         | Obligatorio. Hasta 50 caracteres: quien pide la solicitud (p. ej. `Juzgado 3`)           |
| `observaciones`  | Opcional. Hasta 2000 caracteres                                                          |
| `expedientes`    | Obligatorio. Entre 1 y 100 expedientes, sin repetir                                      |
| `documento`      | Opcional. El que devuelve `POST /solicitudes/extraccion`, si se cargo desde un archivo   |

Cada expediente se indica de una de dos formas:

- **Ya registrado**: `{ "id_expediente", "observaciones"? }`. El expediente debe existir.
- **Por sus datos**: `id_juzgado` obligatorio (debe existir) y al menos uno de `iue`, `ficha` o `nro_archivo` (hasta 50 caracteres cada uno). El `iue` debe tener el formato `sede-numero/anio` y se guarda normalizado (`0002-012345/2024` → `2-12345/2024`); el `nro_archivo`, sin espacios junto a la barra (`5 / 1999` → `5/1999`). Si ya existe un expediente con ese IUE se reutiliza, siempre que el juzgado coincida y que `ficha` y `nro_archivo` no contradigan los valores guardados; si no existe, se crea.

`observaciones` dentro de cada expediente se guarda en `solicitud_expediente`. `id_usuario` no se acepta en el cuerpo: se toma del usuario autenticado. Una solicitud sin `id_usuario` es una creada automaticamente por el sistema; las de este endpoint siempre tienen usuario.

La solicitud queda en estado `Pendiente`, sin asignaciones, con `fecha_inicio` en la fecha de creacion y `fecha_fin` en `null` hasta que se finalice. El estado y las fechas pertenecen a la solicitud, no a cada expediente. Respuestas:

- `201`: la solicitud creada, con `fecha_inicio`, `fecha_fin`, `id_usuario` del usuario autenticado, `tipo`, `estado`, `pendiente_asignacion: true` y la lista de `expedientes`.
- `400`: datos invalidos (`errors` con todos los problemas encontrados) o un tipo, juzgado o expediente inexistente (`message`).
- `409`: un expediente contradice los datos de uno registrado, o el mismo expediente aparece por id y por IUE.

## Solicitudes desde un documento

Una solicitud se puede cargar a partir del documento que la pide, en dos pasos. Ambos requieren autenticacion y rol `Administrador`. Los datos los lee la API Python `sigac_extractor` (variables `PDF_EXTRACTOR_*` y `EXTRACTOR_TOKEN`).

| Documento                                                   | Formato           | Tipo propuesto       |
| ----------------------------------------------------------- | ----------------- | -------------------- |
| Formulario de reintegro o de transferencia de archivalias   | Fotos o PDF       | `Archivo`            |
| Oficio o formulario de desarchivo                           | ODT, fotos o PDF  | `Desarchivo`         |
| Reporte Pedido a Sala                                       | PDF               | `Desarchivo interno` |

### 1. `POST /solicitudes/extraccion`

`multipart/form-data` con:

- `archivos`: un PDF, un ODT, o hasta 10 fotos JPG o PNG (una por hoja del formulario), de hasta 10 MB cada uno. El formato se reconoce por su contenido.
- `id_juzgado` (opcional): el juzgado elegido por el usuario, si el de la cabecera no se pudo identificar. No cambia el de los expedientes que tienen el suyo (Reporte Pedido a Sala).

Devuelve `200` con:

- `borrador`: los datos con la forma de `POST /solicitudes`. Los expedientes ya registrados (por IUE o, sin IUE, por numero de archivo en su juzgado) van por `id_expediente`, para no duplicarlos.
- `documento`: se reenvia tal cual en `POST /solicitudes`.
- `errores`: lo que impediria confirmar el borrador tal como esta.
- `advertencias`: lo que conviene revisar (lecturas dudosas, expedientes nuevos o que podrian estar repetidos, hojas sin listado).
- `juzgados`: cada juzgado que nombra el documento (`texto`, `cantidad_expedientes`), con su `id_juzgado` si coincide exactamente con uno registrado o hasta 5 `sugeridos`. Nunca se elige uno parecido sin que lo confirme el usuario.
- `expedientes`: en el orden del borrador, lo que se leyo de cada uno, su `confianza` (0 a 1) y su `id_expediente` si ya esta registrado.
- `metodo` (`odt`, `texto` u `ocr`), `fecha_extraida`, `juzgado_extraido` y `departamento_extraido`.

Caratula, fojas, caja, materia, secuencial y numero de pedido a sala no se guardan. Una lectura de OCR puede tener un digito equivocado sin que se note: el borrador siempre se debe comparar con el original.

Errores: `400` sin archivos, con varios que no son todos fotos o con un `id_juzgado` invalido o inexistente; `413` si un archivo supera el tamaño; `415` si el formato no se admite; `422` si no se pudo leer; `502`, `503` o `504` si falla el extractor. El tiempo maximo es `PDF_EXTRACTOR_TIMEOUT_MS` por cada 3 fotos.

### 2. `POST /solicitudes`

Recibe el `borrador` corregido y `documento` (ver [Registro de solicitudes](#registro-de-solicitudes)). En la misma transaccion se guarda una fila en `documento` con el tipo, los datos tal como se leyeron y la confianza promedio del OCR, que se ve en el detalle de la solicitud. El archivo original no se conserva, y como `documento` lo reenvia el cliente, sirve como referencia y no como prueba.

## Carga de transferencias

Un relacionado de transferencia es el listado de expedientes que un juzgado envia al Archivo. Se carga en dos pasos; ambos requieren autenticacion y rol `Administrador` o `Funcionario`. Los datos del archivo los lee la API Python `sigac_extractor` (variables `PDF_EXTRACTOR_*` y `EXTRACTOR_TOKEN`).

### 1. `POST /transferencias/extraccion`

`multipart/form-data` con:

- `archivo`: el PDF o la planilla ODS, de hasta 10 MB. El formato se reconoce por su contenido.
- `id_juzgado` (opcional): el juzgado elegido por el usuario. Sin el, solo se reconocen por IUE los expedientes ya registrados; conviene repetir la extraccion cuando el usuario elige el juzgado.

Devuelve `200` con:

- `borrador`: los datos con la forma de `POST /transferencias`.
- `errores`: lo que impediria confirmar el borrador tal como esta. `usuario_receptor` es obligatorio y los formularios no suelen traerlo: lo completa siempre el usuario.
- `advertencias`: lo que conviene revisar (lecturas dudosas, cantidad de expedientes nuevos, numeros de archivo que ya tiene otro expediente, expedientes que ya figuran en otra transferencia).
- `juzgados_sugeridos`: hasta 5 juzgados (`id_juzgado`, `numero`, `nombre`) para que el usuario elija, si el del archivo no coincide exactamente con uno registrado. Primero va el de la sede de la mayoria de los IUE y despues los de nombre parecido, teniendo en cuenta el departamento.
- `juzgado_extraido`, `departamento_extraido`, `metodo` (`texto`, `ocr` u `ods`), `confianza` y `expedientes` (en el orden del borrador, con `id_expediente` si ya esta registrado).

Errores: `400` sin archivo o con un `id_juzgado` invalido o inexistente; `413` si supera el tamaño; `415` si no es PDF ni ODS; `422` si no se pudo leer; `502`, `503` o `504` si falla el extractor.

### 2. `POST /transferencias`

Recibe `id_juzgado`, `usuario_receptor`, `expedientes` y, opcionales, `fecha` (`YYYY-MM-DD`; si falta, la actual) y `observaciones`. Todo se registra en una transaccion.

Los expedientes ya registrados se reutilizan en vez de duplicarse:

- Por IUE, si sus datos coinciden (si no, `409`).
- Sin IUE, por numero de archivo dentro del juzgado, si la ficha es la misma o falta en uno de los dos. `001/1997` y `1/1997` se consideran iguales. Si la ficha es otra, o hay varios posibles, se registra uno nuevo.

Devuelve `201` con la transferencia; `400` si los datos son invalidos; `409` si contradicen un expediente registrado.

## Listado de transferencias

`GET /transferencias` devuelve las transferencias registradas, de la mas reciente a la mas antigua. Lo pueden usar el `Administrador` y el `Funcionario`: las transferencias no se asignan, asi que los dos ven todas. Requiere autenticacion.

Parametros opcionales (query string), que se combinan entre si:

| Parametro                    | Descripcion                                                                 |
| ---------------------------- | --------------------------------------------------------------------------- |
| `id_juzgado`                 | Solo las transferencias de ese juzgado                                      |
| `fecha_desde`, `fecha_hasta` | Rango de la fecha de la transferencia (`YYYY-MM-DD`, inclusivo, hora de Uruguay) |
| `page`, `limit`              | Paginacion. Por defecto `page=1` y `limit=10`; `limit` admite hasta 100     |

Un parametro desconocido, repetido o vacio devuelve `400`: un nombre mal escrito no debe devolver el listado sin filtrar como si estuviera filtrado.

Devuelve `200` con `total`, `page`, `limit`, `totalPages` y `transferencias`. Cada una tiene `id_transferencia`, `fecha`, `usuario_receptor`, `juzgado` (`id_juzgado`, `numero`, `nombre`), `registrada_por` (`id_usuario`, `nombre`) y `cantidad_expedientes`; no incluye la lista de expedientes, que puede tener cientos. Errores: `400` si un parametro es invalido y `500` si no se pudo consultar.

```
GET /transferencias?id_juzgado=286&fecha_desde=2026-11-01&fecha_hasta=2026-11-30&page=1&limit=20
```

## Exportacion de transferencias

`GET /transferencias/:id/exportacion` descarga los datos de una transferencia registrada en un archivo CSV (CU-16, RF13), pensado para importarlos en el sistema de gestion de expedientes del Archivo. Lo pueden usar el `Administrador` y el `Funcionario`. Requiere autenticacion.

El archivo se llama `transferencia-<id>.csv` y tiene una fila por expediente, con los datos de la transferencia repetidos en cada una:

| Columna         | Contenido                                                        |
| --------------- | ---------------------------------------------------------------- |
| `Transferencia` | `id_transferencia`                                               |
| `Fecha`         | Fecha de la transferencia (`YYYY-MM-DD`, en hora de Uruguay)     |
| `Nº juzgado`    | Numero del juzgado que la envio                                  |
| `Juzgado`       | Nombre del juzgado                                               |
| `Recibió`       | `usuario_receptor`                                               |
| `IUE`, `Ficha`, `Nº archivo` | Identificadores del expediente (vacios si no los tiene) |
| `Observaciones` | Las del expediente en esta transferencia                         |

Para que se abra bien en Excel y LibreOffice con la configuracion en español, usa `;` como separador, UTF-8 con BOM y fin de linea CRLF. Un valor que empieza con `=`, `+`, `-` o `@` se exporta con un apostrofo adelante, para que la planilla lo muestre como texto y no lo ejecute como formula (los datos vienen de archivos de los juzgados).

Devuelve `200` con el archivo (`Content-Type: text/csv; charset=utf-8` y `Content-Disposition: attachment`); `400` si el id no es un entero positivo; `403` si el usuario no tiene permiso; `404` si la transferencia no existe; y `500` con el mensaje "Error al exportar archivo, intente nuevamente".
## Listado de expedientes

`GET /expedientes` devuelve los expedientes registrados, del ultimo registrado al primero. Lo pueden usar el `Administrador` y el `Funcionario`, y los dos ven todos. Requiere autenticacion.

Parametros opcionales (query string), que se combinan entre si:

| Parametro       | Descripcion                                                             |
| --------------- | ----------------------------------------------------------------------- |
| `iue`           | IUE completo o una parte                                                |
| `nro_archivo`   | Numero de archivo completo o una parte                                  |
| `ficha`         | Numero de ficha completo o una parte                                    |
| `id_juzgado`    | Solo los expedientes de ese juzgado (exacto)                            |
| `page`, `limit` | Paginacion. Por defecto `page=1` y `limit=10`; `limit` admite hasta 100 |

Se ignoran los ceros del comienzo (`001/1997` encuentra `1/1997`); en `nro_archivo`, tambien los espacios junto a la barra, y en `iue`, todos los espacios y los ceros que siguen al guion. `iue`, `nro_archivo` y `ficha` buscan los expedientes que incluyan el texto en cualquier posicion, sin distinguir mayusculas: `?iue=123` encuentra `2-12345/2024` y `2-9123/2020`. Un parametro desconocido, repetido o vacio devuelve `400`: si un filtro no se usa, no hay que enviarlo.

Devuelve `200` con `total`, `page`, `limit`, `totalPages` y `expedientes`. Cada uno tiene `id_expediente`, `iue`, `ficha`, `nro_archivo` (cualquiera de los tres puede ser `null`) y `juzgado` (`id_juzgado`, `numero`, `nombre`). Errores: `400` si un parametro es invalido y `500` si no se pudo consultar.

```
GET /expedientes?iue=2-123&id_juzgado=286&page=1&limit=20
```

## Pendiente de validar con el equipo

- **Expedientes duplicados al registrar o editar solicitudes.** Las transferencias reconocen un expediente sin IUE por su numero de archivo dentro del juzgado (ver [Carga de transferencias](#carga-de-transferencias)), pero `POST /solicitudes` y `PATCH /solicitudes/:id` solo lo buscan por IUE. Si se pide por sus datos un expediente sin IUE que ya llego en una transferencia, se registra uno nuevo en vez de vincular el existente. Propuesta: usar la misma deteccion en solicitudes (opcion `porNroArchivo` de `resolveExpedientes`, en `src/services/expediente.service.js`, que hoy admite un solo juzgado por llamada y habria que adaptar, porque una solicitud puede tener expedientes de varios).
