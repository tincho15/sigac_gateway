const express = require("express");
const healthRoutes = require("./routes/health.routes");
const userRoutes = require("./routes/user.routes");
const authRoutes = require("./routes/auth.routes");
const solicitudRoutes = require("./routes/solicitud.routes");
const transferenciaRoutes = require("./routes/transferencia.routes");

const app = express();

// Va antes del parser general, que rechazaria los JSON de mas de 100 KB: estas rutas
// leen el suyo, con un limite mayor, recien despues de autenticar
app.use("/transferencias", transferenciaRoutes);
app.use(express.json());
app.use("/health", healthRoutes);
app.use("/users", userRoutes);
app.use("/auth", authRoutes);
app.use("/solicitudes", solicitudRoutes);

module.exports = app;
