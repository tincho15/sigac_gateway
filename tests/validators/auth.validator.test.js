const { validateLogin } = require("../../src/validators/auth.validator");

describe("auth.validator.validateLogin", () => {
  test("normaliza el email", () => {
    expect(validateLogin({ email: "  Ana@Example.COM ", password: "p" })).toEqual({
      errors: [],
      data: { email: "ana@example.com", password: "p" },
    });
  });

  test.each([
    ["sin cuerpo", undefined],
    ["vacio", {}],
    ["con tipos invalidos", { email: 1, password: 2 }],
    ["con contraseña vacia y email invalido", { email: "no-es-email", password: "" }],
    ["con email demasiado largo", { email: `${"a".repeat(140)}@example.com`, password: "" }],
  ])("rechaza un cuerpo %s", (_, body) => {
    expect(validateLogin(body).errors).toEqual([
      "El email debe ser válido",
      "La contraseña es obligatoria",
    ]);
  });
});
