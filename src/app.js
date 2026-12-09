const express = require("express");
const healthRoutes = require("./routes/health.routes");
const userRoutes = require("./routes/user.routes");
const authRoutes = require("./routes/auth.routes");
const solicitudRoutes = require("./routes/solicitud.routes");
const transferenciaRoutes = require("./routes/transferencia.routes");

const app = express();

// Una transferencia no tiene limite de expedientes: su JSON puede superar los 100 KB
// del limite por defecto. Va antes del parser general, que ya no vuelve a leer el body
app.use("/transferencias", express.json({ limit: "10mb" }));
app.use(express.json());
app.use("/health", healthRoutes);
app.use("/users", userRoutes);
app.use("/auth", authRoutes);
app.use("/solicitudes", solicitudRoutes);
app.use("/transferencias", transferenciaRoutes);

module.exports = app;
