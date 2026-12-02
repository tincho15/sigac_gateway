-- Expediente: se quita "numero" porque "nro_archivo" cumple la misma funcion.
-- Si un expediente solo tenia "numero", se conserva su valor en "nro_archivo".
UPDATE "expediente" SET "nro_archivo" = "numero"
WHERE "nro_archivo" IS NULL AND "numero" IS NOT NULL;

ALTER TABLE "expediente" DROP COLUMN "numero";

-- Solicitud: "fecha" (creacion) pasa a llamarse "fecha_inicio" y se agrega "fecha_fin".
ALTER TABLE "solicitud" RENAME COLUMN "fecha" TO "fecha_inicio";
ALTER TABLE "solicitud" ADD COLUMN "fecha_fin" TIMESTAMP(3);

-- Una solicitud cuyos expedientes ya estaban todos finalizados se considera
-- finalizada en la ultima de esas fechas.
UPDATE "solicitud" s SET "fecha_fin" = se."fecha_fin"
FROM (
    SELECT "id_solicitud", MAX("fecha_fin") AS "fecha_fin"
    FROM "solicitud_expediente"
    GROUP BY "id_solicitud"
    HAVING COUNT(*) = COUNT("fecha_fin")
) se
WHERE s."id_solicitud" = se."id_solicitud";

-- SolicitudExpediente: las fechas y el estado pertenecen a la solicitud.
ALTER TABLE "solicitud_expediente" DROP CONSTRAINT "solicitud_expediente_id_estado_fkey";
DROP INDEX "solicitud_expediente_id_estado_idx";
ALTER TABLE "solicitud_expediente" DROP COLUMN "id_estado",
DROP COLUMN "fecha_inicio",
DROP COLUMN "fecha_fin";
