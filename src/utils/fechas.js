// Fechas de los filtros (query string): dias con formato YYYY-MM-DD en hora de
// Uruguay. Mismo criterio que las metricas de solicitudes.

const FECHA_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Los dias se interpretan en hora de Uruguay (UTC-3, sin horario de verano)
const OFFSET_URUGUAY = "-03:00";
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const OFFSET_URUGUAY_MS = -3 * 60 * 60 * 1000;

// Devuelve el instante en que empieza el dia indicado (YYYY-MM-DD) en hora de
// Uruguay, null si no se envio, o undefined (y agrega un error) si es invalido
function readFechaDia(value, field, errors) {
  if (value === undefined) {
    return null;
  }

  // Descarta fechas con formato correcto pero inexistentes (p. ej. 2026-02-30)
  const esFechaReal =
    typeof value === "string" &&
    FECHA_PATTERN.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

  if (!esFechaReal) {
    errors.push(`${field} debe ser una fecha valida con formato YYYY-MM-DD`);
    return undefined;
  }

  return new Date(`${value}T00:00:00${OFFSET_URUGUAY}`);
}

// Rango de dias [fecha_desde, fecha_hasta], ambos opcionales e inclusivos.
// Devuelve los instantes que lo delimitan: [desde, hastaExclusivo)
function readRangoFechas({ fecha_desde, fecha_hasta }, errors) {
  const desde = readFechaDia(fecha_desde, "fecha_desde", errors);
  const hasta = readFechaDia(fecha_hasta, "fecha_hasta", errors);

  if (desde && hasta && desde > hasta) {
    errors.push("fecha_desde no puede ser posterior a fecha_hasta");
  }

  return {
    desde: desde ?? null,
    // fecha_hasta es inclusiva: el rango termina al empezar el dia siguiente
    hastaExclusivo: hasta ? new Date(hasta.getTime() + MS_POR_DIA) : null,
  };
}

// Dia (YYYY-MM-DD) de un instante en hora de Uruguay: lo inverso de readFechaDia. Una
// transferencia registrada el 10/05 a la noche no debe exportarse como del 11/05 (UTC)
function fechaDiaUruguay(fecha) {
  return new Date(fecha.getTime() + OFFSET_URUGUAY_MS).toISOString().slice(0, 10);
}

module.exports = { readFechaDia, readRangoFechas, fechaDiaUruguay };
