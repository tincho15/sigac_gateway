const { celdaCsv, toCsv } = require("../../src/utils/csv");

describe("csv", () => {
  describe("celdaCsv", () => {
    test.each([
      [null, ""],
      [undefined, ""],
      [12, "12"],
      ["2-1234/2005", "2-1234/2005"],
      ["Juzgado; Civil", '"Juzgado; Civil"'],
      ['Caja "A"', '"Caja ""A"""'],
      ["dos\nlineas", '"dos\nlineas"'],
    ])("%p queda %p", (valor, esperado) => {
      expect(celdaCsv(valor)).toBe(esperado);
    });

    test.each(["=1+1", "+54", "-3", "@SUMA(A1)", "\tx"])(
      "%p se exporta como texto y no como formula",
      (valor) => {
        expect(celdaCsv(valor)).toBe(`'${valor}`);
      }
    );

    test("protege la formula aunque necesite comillas", () => {
      expect(celdaCsv('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    });
  });

  test("toCsv arma el archivo con BOM, punto y coma y CRLF", () => {
    expect(toCsv(["IUE", "Ficha"], [["2-1/2020", null], ["", "F;1"]])).toBe(
      '\uFEFFIUE;Ficha\r\n2-1/2020;\r\n;"F;1"\r\n'
    );
  });

  test("toCsv sin filas deja solo los encabezados", () => {
    expect(toCsv(["IUE"], [])).toBe("\uFEFFIUE\r\n");
  });
});
