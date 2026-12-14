const {
  readIdParam,
  checkQueryParams,
  readPaginacion,
} = require("../../src/validators/query.validator");

describe("query.validator", () => {
  describe("readIdParam", () => {
    test("sin valor devuelve null sin error", () => {
      const errors = [];
      expect(readIdParam(undefined, "id", errors)).toBeNull();
      expect(errors).toEqual([]);
    });

    test("convierte un entero positivo enviado como texto", () => {
      const errors = [];
      expect(readIdParam("42", "id", errors)).toBe(42);
      expect(errors).toEqual([]);
    });

    test.each(["0", "-1", "1.5", "abc", "", "01", "2147483648", 5])("%p es invalido", (valor) => {
      const errors = [];
      expect(readIdParam(valor, "id", errors)).toBeNull();
      expect(errors).toEqual(["id debe ser un entero positivo"]);
    });
  });

  describe("checkQueryParams", () => {
    const permitidos = new Set(["a", "b"]);

    test("acepta los parametros permitidos", () => {
      const errors = [];
      expect(checkQueryParams({ a: "1", b: "2" }, permitidos, errors)).toBe(true);
      expect(errors).toEqual([]);
    });

    test("informa los desconocidos y sigue", () => {
      const errors = [];
      expect(checkQueryParams({ a: "1", c: "2", d: "3" }, permitidos, errors)).toBe(true);
      expect(errors).toEqual(["Parametros no permitidos: c, d"]);
    });

    test("informa los repetidos y corta", () => {
      const errors = [];
      expect(checkQueryParams({ a: ["1", "2"] }, permitidos, errors)).toBe(false);
      expect(errors).toEqual(["Parametros repetidos: a"]);
    });

    test("admite repetir los indicados como repetibles", () => {
      const errors = [];
      expect(
        checkQueryParams({ a: ["1", "2"] }, permitidos, errors, { repetibles: ["a"] })
      ).toBe(true);
      expect(errors).toEqual([]);
    });
  });

  describe("readPaginacion", () => {
    test("por defecto la primera pagina de 10", () => {
      const errors = [];
      expect(readPaginacion({}, errors)).toEqual({ page: 1, limit: 10 });
      expect(errors).toEqual([]);
    });

    test("lee page y limit", () => {
      const errors = [];
      expect(readPaginacion({ page: "3", limit: "100" }, errors)).toEqual({ page: 3, limit: 100 });
      expect(errors).toEqual([]);
    });

    test("limit admite hasta 100", () => {
      const errors = [];
      readPaginacion({ limit: "101" }, errors);
      expect(errors).toEqual(["limit admite hasta 100"]);
    });

    test("page invalido", () => {
      const errors = [];
      expect(readPaginacion({ page: "0" }, errors).page).toBeNull();
      expect(errors).toEqual(["page debe ser un entero positivo"]);
    });
  });
});
