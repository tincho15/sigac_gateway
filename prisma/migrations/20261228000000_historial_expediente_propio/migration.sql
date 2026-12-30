-- Historial de expedientes: registra los cambios de los datos de un expediente, este o no
-- en una solicitud. Deja de depender de la solicitud y su estado y pasa a referenciar
-- directamente al expediente. La aplicacion todavia no guardaba datos en esta tabla.
ALTER TABLE "historial_expediente" DROP CONSTRAINT "historial_expediente_id_solicitud_id_expediente_fkey";
ALTER TABLE "historial_expediente" DROP CONSTRAINT "historial_expediente_id_estado_fkey";

DROP INDEX "historial_expediente_id_solicitud_id_expediente_idx";
DROP INDEX "historial_expediente_id_estado_idx";

ALTER TABLE "historial_expediente" DROP COLUMN "id_solicitud",
DROP COLUMN "id_estado";

CREATE INDEX "historial_expediente_id_expediente_idx" ON "historial_expediente"("id_expediente");

ALTER TABLE "historial_expediente" ADD CONSTRAINT "historial_expediente_id_expediente_fkey" FOREIGN KEY ("id_expediente") REFERENCES "expediente"("id_expediente") ON DELETE RESTRICT ON UPDATE CASCADE;
