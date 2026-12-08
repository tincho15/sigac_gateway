-- Ubicacion: pasa a describir donde estan los expedientes de un juzgado para un año
-- de archivo, como en la planilla del archivo: cada fila es de un solo año. "piso" y
-- "nro_estanteria" se reemplazan por "localizacion" (p. ej. "SS.7.83") y "anio" pasa
-- de texto a numero. La tabla no tenia datos cargados por la aplicacion.
DROP INDEX "ubicacion_id_juzgado_idx";

ALTER TABLE "ubicacion" DROP COLUMN "piso",
DROP COLUMN "nro_estanteria",
DROP COLUMN "anio",
ADD COLUMN "localizacion" VARCHAR(50),
ADD COLUMN "anio" INTEGER NOT NULL,
ADD COLUMN "materia" VARCHAR(50),
ADD COLUMN "observaciones" VARCHAR(255);

CREATE INDEX "ubicacion_id_juzgado_anio_idx" ON "ubicacion"("id_juzgado", "anio");
