-- El numero de archivo se guarda sin espacios junto a la barra ("5 / 1999" -> "5/1999"),
-- igual que lo normaliza expediente.validator, para poder encontrarlo en las busquedas
UPDATE "expediente"
SET "nro_archivo" = regexp_replace("nro_archivo", '\s*/\s*', '/', 'g')
WHERE "nro_archivo" ~ '\s/|/\s';
