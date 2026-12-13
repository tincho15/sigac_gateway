const {
  validateEnableTwoFactor,
  validateDisableTwoFactor,
  validateTwoFactorLogin,
} = require("../../src/validators/two-factor.validator");

const CODIGO_INVALIDO = "El codigo debe tener 6 digitos";

describe("two-factor.validator", () => {
  describe("validateEnableTwoFactor", () => {
    test.each([
      ["123456", "123456"],
      ["123 456", "123456"],
      [123456, "123456"],
      [1234, "001234"],
    ])("acepta el codigo %p como %p", (code, esperado) => {
      expect(validateEnableTwoFactor({ code })).toEqual({ errors: [], data: { code: esperado } });
    });

    test.each([undefined, "12345", "abcdef", 1234567, null])("rechaza el codigo %p", (code) => {
      expect(validateEnableTwoFactor({ code }).errors).toEqual([CODIGO_INVALIDO]);
    });

    test("rechaza un cuerpo vacio", () => {
      expect(validateEnableTwoFactor(undefined).errors).toEqual([CODIGO_INVALIDO]);
    });
  });

  describe("validateDisableTwoFactor", () => {
    test("acepta contraseña y codigo", () => {
      expect(validateDisableTwoFactor({ password: "p", code: "123456" })).toEqual({
        errors: [],
        data: { password: "p", code: "123456" },
      });
    });

    test.each([undefined, {}, { password: "" }, { password: 1 }])("rechaza %p", (body) => {
      expect(validateDisableTwoFactor(body).errors).toEqual([
        "La contraseña es obligatoria",
        CODIGO_INVALIDO,
      ]);
    });
  });

  describe("validateTwoFactorLogin", () => {
    test("acepta el token intermedio y el codigo", () => {
      expect(validateTwoFactorLogin({ tempToken: "t", code: "123456" })).toEqual({
        errors: [],
        data: { tempToken: "t", code: "123456" },
      });
    });

    test.each([undefined, {}, { tempToken: "" }, { tempToken: 1 }, { tempToken: "x".repeat(2049) }])(
      "rechaza %p",
      (body) => {
        expect(validateTwoFactorLogin(body).errors).toEqual([
          "tempToken es obligatorio",
          CODIGO_INVALIDO,
        ]);
      }
    );
  });
});
