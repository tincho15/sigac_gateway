const { validateUpdateExpediente } = require("../../src/validators/expediente.validator");

describe("validateUpdateExpediente", () => {
  test("normaliza los campos enviados y convierte el id", () => {
    expect(
      validateUpdateExpediente("5", {
        iue: "0002-012345/2024",
        ficha: " F-1 ",
        nro_archivo: null,
        id_juzgado: 3,
      })
    ).toEqual({
      errors: [],
      data: {
        id_expediente: 5,
        cambios: { iue: "2-12345/2024", ficha: "F-1", nro_archivo: null, id_juzgado: 3 },
      },
    });
  });

  test("guarda el numero de archivo sin espacios junto a la barra", () => {
    expect(validateUpdateExpediente("5", { nro_archivo: " 5 / 1999 " }).data.cambios).toEqual({
      nro_archivo: "5/1999",
    });
  });

  test("solo devuelve los campos enviados", () => {
    expect(validateUpdateExpediente("5", { ficha: "F-1" }).data.cambios).toEqual({ ficha: "F-1" });
  });

  test.each(["0", "abc", "1.5", "-1", "2147483648"])("rechaza el id %p", (id) => {
    expect(validateUpdateExpediente(id, { ficha: "F-1" }).errors).toEqual([
      "id debe ser un entero positivo",
    ]);
  });

  test.each([
    [undefined, "El cuerpo de la solicitud debe ser un objeto"],
    [[], "El cuerpo de la solicitud debe ser un objeto"],
    [{}, "Debe enviarse al menos un campo a modificar: iue, ficha, nro_archivo, id_juzgado"],
    [{ ficha: "F-1", id_ubicacion: 1 }, "Campos no permitidos: id_ubicacion"],
    [{ iue: "123" }, "iue debe tener el formato sede-numero/anio (p. ej. 2-12345/2024)"],
    [{ ficha: 1 }, "ficha debe ser una cadena de texto"],
    [{ nro_archivo: "x".repeat(51) }, "nro_archivo admite hasta 50 caracteres"],
    [{ id_juzgado: null }, "id_juzgado debe ser un entero positivo"],
  ])("rechaza el cuerpo %p", (body, error) => {
    expect(validateUpdateExpediente("5", body).errors).toEqual([error]);
  });
});
