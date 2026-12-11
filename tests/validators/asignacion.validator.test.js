const { validateCreateAsignacion } = require("../../src/validators/asignacion.validator");

describe("asignacion.validator.validateCreateAsignacion", () => {
  test("acepta ids validos", () => {
    expect(validateCreateAsignacion("10", { id_asignado: 2 })).toEqual({
      errors: [],
      data: { id_solicitud: 10, id_asignado: 2 },
    });
  });

  test.each(["0", "01", "abc", "1.5", "2147483648"])("rechaza el id %p", (id) => {
    expect(validateCreateAsignacion(id, { id_asignado: 2 }).errors).toEqual([
      "id debe ser un entero positivo",
    ]);
  });

  test.each([null, [], "2", {}, { id_asignado: "2" }, { id_asignado: 0 }])(
    "rechaza el cuerpo %p",
    (body) => {
      expect(validateCreateAsignacion("10", body).errors).toEqual([
        "id_asignado debe ser un entero positivo",
      ]);
    }
  );
});
