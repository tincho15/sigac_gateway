const {
  validateListExpedientes,
} = require("../../src/validators/expediente-listado.validator");

const SIN_FILTROS = { iue: null, nro_archivo: null, ficha: null, id_juzgado: null };

describe("validateListExpedientes", () => {
  test("sin parametros: primera pagina de 10 y sin filtros", () => {
    expect(validateListExpedientes({})).toEqual({
      errors: [],
      data: { page: 1, limit: 10, filtros: SIN_FILTROS },
    });
    expect(validateListExpedientes(undefined).errors).toEqual([]);
  });

  test("lee los filtros, aunque esten incompletos, y la paginacion", () => {
    expect(
      validateListExpedientes({
        iue: "2-123",
        nro_archivo: " 77 ",
        ficha: "45",
        id_juzgado: "3",
        page: "2",
        limit: "20",
      })
    ).toEqual({
      errors: [],
      data: {
        page: 2,
        limit: 20,
        filtros: { iue: "2-123", nro_archivo: "77", ficha: "45", id_juzgado: 3 },
      },
    });
  });

  test.each([
    ["0002-012345/2024", "2-12345/2024"],
    ["2 - 123 / 2024", "2-123/2024"],
    ["2-00123", "2-123"],
    ["-012", "-12"],
    ["0002", "2"],
    ["012345/2024", "12345/2024"],
    ["100/2024", "100/2024"],
    ["10-200/2024", "10-200/2024"],
    ["2-0", "2-0"],
  ])("iue %j se busca como %j", (iue, esperado) => {
    const { errors, data } = validateListExpedientes({ iue });

    expect(errors).toEqual([]);
    expect(data.filtros.iue).toBe(esperado);
  });

  test.each([
    ["001/1997", "1/1997"],
    ["100/2016 BIS", "100/2016 BIS"],
    ["0", "0"],
    ["F-001", "F-001"],
  ])("nro_archivo y ficha %j se buscan como %j", (texto, esperado) => {
    const { errors, data } = validateListExpedientes({ nro_archivo: texto, ficha: texto });

    expect(errors).toEqual([]);
    expect(data.filtros).toEqual({ ...SIN_FILTROS, nro_archivo: esperado, ficha: esperado });
  });

  test("solo al numero de archivo se le quitan los espacios junto a la barra", () => {
    const { data } = validateListExpedientes({ nro_archivo: "05 / 1999", ficha: "5 / 1999" });

    expect(data.filtros).toEqual({ ...SIN_FILTROS, nro_archivo: "5/1999", ficha: "5 / 1999" });
  });

  test.each([
    [{ juzgado: "1" }, "Parametros no permitidos: juzgado"],
    [{ iue: ["1", "2"] }, "Parametros repetidos: iue"],
    [{ iue: "" }, "iue no puede estar vacio"],
    [{ nro_archivo: "  " }, "nro_archivo no puede estar vacio"],
    [{ ficha: "" }, "ficha no puede estar vacio"],
    [{ iue: "\0" }, "iue contiene caracteres no permitidos"],
    [{ ficha: "1\0" }, "ficha contiene caracteres no permitidos"],
    [{ ficha: "1".repeat(51) }, "ficha admite hasta 50 caracteres"],
    [{ id_juzgado: "abc" }, "id_juzgado debe ser un entero positivo"],
    [{ id_juzgado: "" }, "id_juzgado debe ser un entero positivo"],
    [{ page: "0" }, "page debe ser un entero positivo"],
    [{ limit: "101" }, "limit admite hasta 100"],
  ])("rechaza %j", (query, error) => {
    expect(validateListExpedientes(query).errors).toEqual([error]);
  });
});
