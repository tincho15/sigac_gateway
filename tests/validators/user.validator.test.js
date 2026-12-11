const {
  validateCreateUser,
  validateResetPassword,
  validateChangePassword,
  validateUpdateUser,
  validateUserMetrics,
} = require("../../src/validators/user.validator");

const EMAIL_INVALIDO = "email debe ser valido y tener hasta 150 caracteres";
const NOMBRE_INVALIDO = "nombre es obligatorio y admite hasta 100 caracteres";
const ROL_INVALIDO = "id_rol debe ser un entero positivo";
const ID_INVALIDO = "id debe ser un entero positivo";

describe("user.validator", () => {
  describe("validateCreateUser", () => {
    test("normaliza email y nombre", () => {
      expect(
        validateCreateUser({ email: " Ana@Example.com ", nombre: "  Ana ", id_rol: 2 })
      ).toEqual({
        errors: [],
        data: { email: "ana@example.com", nombre: "Ana", id_rol: 2 },
      });
    });

    test.each([
      ["sin cuerpo", undefined],
      ["con tipos invalidos", { email: 1, nombre: 2, id_rol: "2" }],
      ["con valores fuera de rango", { email: "a@b", nombre: "x".repeat(101), id_rol: 0 }],
    ])("rechaza un cuerpo %s", (_, body) => {
      expect(validateCreateUser(body).errors).toEqual([
        EMAIL_INVALIDO,
        NOMBRE_INVALIDO,
        ROL_INVALIDO,
      ]);
    });
  });

  describe("validateResetPassword", () => {
    test("normaliza el email", () => {
      expect(validateResetPassword({ email: "A@B.com" })).toEqual({
        errors: [],
        data: { email: "a@b.com" },
      });
    });

    test("rechaza un email invalido o ausente", () => {
      expect(validateResetPassword(undefined).errors).toEqual([EMAIL_INVALIDO]);
    });
  });

  describe("validateChangePassword", () => {
    test("acepta una contraseña segura, con o sin la actual", () => {
      expect(validateChangePassword({ newPassword: "Segura123" }).errors).toEqual([]);
      expect(
        validateChangePassword({ currentPassword: "vieja", newPassword: "Segura123" })
      ).toEqual({ errors: [], data: { currentPassword: "vieja", newPassword: "Segura123" } });
    });

    test.each([undefined, {}, { newPassword: "   " }, { newPassword: 1 }])(
      "exige la contraseña nueva en %p",
      (body) => {
        expect(validateChangePassword(body).errors).toEqual(["La contraseña es obligatoria"]);
      }
    );

    test.each([
      ["corta", "Ab1", "La contraseña debe tener al menos 8 caracteres"],
      ["de mas de 72 bytes", `Ab1${"ñ".repeat(35)}`, "La contraseña no puede superar los 72 bytes"],
      [
        "sin mayusculas",
        "minuscula1",
        "La contraseña debe contener al menos una mayúscula, una minúscula y un número",
      ],
    ])("rechaza una contraseña %s", (_, newPassword, error) => {
      expect(validateChangePassword({ newPassword }).errors).toEqual([error]);
    });

    test("currentPassword debe ser texto", () => {
      expect(
        validateChangePassword({ currentPassword: 1, newPassword: "Segura123" }).errors
      ).toEqual(["currentPassword debe ser una cadena de texto"]);
    });
  });

  describe("validateUpdateUser", () => {
    test("normaliza y devuelve solo los campos enviados", () => {
      expect(
        validateUpdateUser("1", {
          email: " A@B.com ",
          nombre: " Ana ",
          id_rol: 2,
          activo: false,
        })
      ).toEqual({
        errors: [],
        data: {
          id_usuario: 1,
          updates: { email: "a@b.com", nombre: "Ana", id_rol: 2, activo: false },
        },
      });
    });

    test.each(["0", "abc", "2147483648", "99999999999999999999"])("rechaza el id %p", (id) => {
      expect(validateUpdateUser(id, { activo: true }).errors).toEqual([ID_INVALIDO]);
    });

    test.each([null, [], "x"])("el cuerpo %p debe ser un objeto", (body) => {
      expect(validateUpdateUser("1", body)).toEqual({
        errors: ["El cuerpo de la solicitud debe ser un objeto"],
        data: { id_usuario: 1, updates: {} },
      });
    });

    test("exige al menos un campo", () => {
      expect(validateUpdateUser("1", {}).errors).toEqual([
        "Debe indicar al menos un campo para actualizar",
      ]);
    });

    test("rechaza campos desconocidos y valores invalidos", () => {
      const { errors, data } = validateUpdateUser("1", {
        password: "x",
        email: 1,
        nombre: "",
        id_rol: -1,
        activo: "si",
      });

      expect(errors).toEqual([
        "Campos no permitidos: password",
        EMAIL_INVALIDO,
        NOMBRE_INVALIDO,
        ROL_INVALIDO,
        "activo debe ser un valor booleano",
      ]);
      expect(data.updates).toEqual({});
    });
  });

  describe("validateUserMetrics", () => {
    test("sin fechas no limita el rango", () => {
      expect(validateUserMetrics("1", undefined)).toEqual({
        errors: [],
        data: {
          id_usuario: 1,
          fecha_desde: null,
          fecha_hasta: null,
          desde: null,
          hastaExclusivo: null,
        },
      });
    });

    test("interpreta las fechas en hora de Uruguay, con fecha_hasta inclusiva", () => {
      const { errors, data } = validateUserMetrics("1", {
        fecha_desde: "2026-01-01",
        fecha_hasta: "2026-01-31",
      });

      expect(errors).toEqual([]);
      expect(data.desde.toISOString()).toBe("2026-01-01T03:00:00.000Z");
      expect(data.hastaExclusivo.toISOString()).toBe("2026-02-01T03:00:00.000Z");
    });

    test("rechaza id, parametros y fechas invalidos", () => {
      expect(
        validateUserMetrics("x", { desde: "2026-01-01", fecha_desde: "2026-02-30", fecha_hasta: 5 })
          .errors
      ).toEqual([
        ID_INVALIDO,
        "Parametros no permitidos: desde",
        "fecha_desde debe ser una fecha valida con formato YYYY-MM-DD",
        "fecha_hasta debe ser una fecha valida con formato YYYY-MM-DD",
      ]);
    });

    test("fecha_desde no puede ser posterior a fecha_hasta", () => {
      expect(
        validateUserMetrics("1", { fecha_desde: "2026-02-01", fecha_hasta: "2026-01-01" }).errors
      ).toEqual(["fecha_desde no puede ser posterior a fecha_hasta"]);
    });
  });
});
