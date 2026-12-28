const {
  validateTransferencia,
  validateExtraccion,
  validateListTransferencias,
  validateTransferenciaId,
} = require("../../src/validators/transferencia.validator");

describe("transferencia.validator", () => {
  describe("validateTransferencia", () => {
    const valida = (overrides = {}) => ({
      id_juzgado: 3,
      usuario_receptor: " Ana Pérez ",
      expedientes: [{ id_expediente: 5 }],
      ...overrides,
    });

    test("normaliza la transferencia y asigna el juzgado a los expedientes con datos", () => {
      const { errors, data } = validateTransferencia(
        valida({
          fecha: "2026-01-15",
          observaciones: " obs ",
          expedientes: [
            { id_expediente: 5, observaciones: " a " },
            { iue: "2-1/2024" },
            { nro_archivo: "1/2020", id_juzgado: 3 },
          ],
        })
      );

      expect(errors).toEqual([]);
      expect(data).toEqual({
        fecha: new Date("2026-01-15T00:00:00-03:00"),
        usuario_receptor: "Ana Pérez",
        observaciones: "obs",
        id_juzgado: 3,
        expedientes: [
          { id_expediente: 5, observaciones: "a" },
          {
            datos: { iue: "2-1/2024", ficha: null, nro_archivo: null, id_juzgado: 3 },
            observaciones: null,
          },
          {
            datos: { iue: null, ficha: null, nro_archivo: "1/2020", id_juzgado: 3 },
            observaciones: null,
          },
        ],
      });
    });

    test("sin fecha queda en null", () => {
      expect(validateTransferencia(valida({ fecha: null })).data.fecha).toBeNull();
    });

    test.each([null, [], "x"])("el cuerpo %p debe ser un objeto", (body) => {
      expect(validateTransferencia(body)).toEqual({
        errors: ["El cuerpo de la transferencia debe ser un objeto"],
        data: null,
      });
    });

    test("informa los campos obligatorios invalidos y los desconocidos", () => {
      const { errors } = validateTransferencia({
        id_juzgado: 0,
        usuario_receptor: "x".repeat(151),
        expedientes: [],
        otro: 1,
      });

      expect(errors).toEqual(
        expect.arrayContaining([
          "id_juzgado es obligatorio y debe ser un entero positivo",
          "usuario_receptor es obligatorio y admite hasta 150 caracteres",
          "expedientes es obligatorio y debe tener al menos un expediente",
        ])
      );
      expect(errors.some((error) => error.includes("otro"))).toBe(true);
    });

    test("usuario_receptor no puede ser solo espacios ni faltar", () => {
      expect(validateTransferencia(valida({ usuario_receptor: "  " })).errors).toEqual([
        "usuario_receptor es obligatorio y admite hasta 150 caracteres",
      ]);
      expect(validateTransferencia(valida({ usuario_receptor: 5 })).errors).toHaveLength(1);
    });

    test("la fecha debe ser valida y no futura", () => {
      expect(validateTransferencia(valida({ fecha: "2026-02-30" })).errors).toEqual([
        "fecha debe ser una fecha valida con formato YYYY-MM-DD",
      ]);
      expect(validateTransferencia(valida({ fecha: "2999-01-01" })).errors).toEqual([
        "fecha no puede ser futura",
      ]);
    });

    test("el juzgado de un expediente debe ser el de la transferencia", () => {
      const { errors } = validateTransferencia(
        valida({ expedientes: [{ iue: "2-1/2024", id_juzgado: 4 }] })
      );

      expect(errors).toEqual([
        "expedientes[0].id_juzgado debe ser el de la transferencia o no indicarse",
      ]);
    });

    test("con un id_juzgado invalido valida el formato de los expedientes sin repetir el error", () => {
      const { errors } = validateTransferencia(
        valida({ id_juzgado: "x", expedientes: [{ iue: "2-1/2024", id_juzgado: 4 }, "x"] })
      );

      expect(errors).toEqual([
        "id_juzgado es obligatorio y debe ser un entero positivo",
        "expedientes[1] debe ser un objeto",
      ]);
    });

    test("expedientes que no es una lista es un error", () => {
      expect(validateTransferencia(valida({ expedientes: "x" })).errors).toEqual([
        "expedientes es obligatorio y debe tener al menos un expediente",
      ]);
    });
  });

  describe("validateExtraccion", () => {
    test.each([undefined, {}, { id_juzgado: "" }])("sin id_juzgado (%p) queda en null", (body) => {
      expect(validateExtraccion(body)).toEqual({ errors: [], data: { id_juzgado: null } });
    });

    test("convierte el id_juzgado enviado como texto", () => {
      expect(validateExtraccion({ id_juzgado: "7" })).toEqual({
        errors: [],
        data: { id_juzgado: 7 },
      });
    });

    test.each(["0", "-1", "1.5", "abc"])("id_juzgado %p es invalido", (id_juzgado) => {
      expect(validateExtraccion({ id_juzgado }).errors).toEqual([
        "id_juzgado debe ser un entero positivo",
      ]);
    });
  });

  describe("validateListTransferencias", () => {
    test("sin parametros: primera pagina de 10 y sin filtros", () => {
      expect(validateListTransferencias({})).toEqual({
        errors: [],
        data: { page: 1, limit: 10, filtros: { id_juzgado: null, desde: null, hastaExclusivo: null } },
      });
      expect(validateListTransferencias(undefined).errors).toEqual([]);
    });

    test("lee el juzgado, el rango de fechas (en hora de Uruguay) y la paginacion", () => {
      const { errors, data } = validateListTransferencias({
        id_juzgado: "286",
        fecha_desde: "2026-11-01",
        fecha_hasta: "2026-11-30",
        page: "2",
        limit: "20",
      });

      expect(errors).toEqual([]);
      expect(data).toEqual({
        page: 2,
        limit: 20,
        filtros: {
          id_juzgado: 286,
          desde: new Date("2026-11-01T00:00:00-03:00"),
          hastaExclusivo: new Date("2026-12-01T00:00:00-03:00"),
        },
      });
    });

    test.each([
      [{ juzgado: "1" }, "Parametros no permitidos: juzgado"],
      [{ id_juzgado: "" }, "id_juzgado debe ser un entero positivo"],
      [{ id_juzgado: "abc" }, "id_juzgado debe ser un entero positivo"],
      [{ fecha_desde: "" }, "fecha_desde debe ser una fecha valida con formato YYYY-MM-DD"],
      [
        { fecha_desde: "2026-12-02", fecha_hasta: "2026-12-01" },
        "fecha_desde no puede ser posterior a fecha_hasta",
      ],
      [{ limit: "101" }, "limit admite hasta 100"],
    ])("%p es invalido", (query, error) => {
      expect(validateListTransferencias(query).errors).toEqual([error]);
    });

    test("un parametro repetido corta la validacion", () => {
      expect(validateListTransferencias({ id_juzgado: ["1", "2"] })).toEqual({
        errors: ["Parametros repetidos: id_juzgado"],
        data: null,
      });
    });
  });

  describe("validateTransferenciaId", () => {
    test("acepta un entero positivo", () => {
      expect(validateTransferenciaId("12")).toEqual({ errors: [], data: { id_transferencia: 12 } });
    });

    test.each(["0", "-1", "1.5", "abc", "99999999999"])("rechaza %p", (id) => {
      expect(validateTransferenciaId(id).errors).toEqual(["id debe ser un entero positivo"]);
    });
  });
});
