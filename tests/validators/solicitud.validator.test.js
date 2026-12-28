const {
  validateSolicitud,
  validateUpdateEstado,
  validateSolicitudId,
  validateMetricasQuery,
  validateUpdateSolicitud,
  validateListSolicitudes,
} = require("../../src/validators/solicitud.validator");

const ID_INVALIDO = "id debe ser un entero positivo";
const FECHA_INVALIDA = (campo) => `${campo} debe ser una fecha valida con formato YYYY-MM-DD`;
const IUE_INVALIDO = (campo) =>
  `${campo} debe tener el formato sede-numero/anio (p. ej. 2-12345/2024)`;

describe("solicitud.validator", () => {
  describe("validateSolicitud", () => {
    const valida = (overrides = {}) => ({
      id_tipo: 1,
      origen: " Juzgado 3 ",
      expedientes: [{ id_expediente: 5 }],
      ...overrides,
    });

    describe("documento", () => {
      const validar = (documento) => validateSolicitud(valida({ documento }));

      test("es opcional", () => {
        expect(validar(undefined).data).not.toHaveProperty("documento");
        expect(validar(null)).toMatchObject({ errors: [] });
      });

      test("normaliza sus campos", () => {
        const { errors, data } = validar({ tipo_documento: " Oficio ", datos_extraidos: "{}" });

        expect(errors).toEqual([]);
        expect(data.documento).toEqual({
          tipo_documento: "Oficio",
          datos_extraidos: "{}",
          confianza_ocr: null,
        });
      });

      test.each([
        ["x", "documento debe ser un objeto"],
        [{}, "documento.tipo_documento es obligatorio"],
        [{ tipo_documento: "x".repeat(51) }, "documento.tipo_documento admite hasta 50 caracteres"],
        [{ tipo_documento: "x", id: 1 }, "documento: Campos no permitidos: id"],
        [
          { tipo_documento: "x", confianza_ocr: 0.9 },
          "documento.confianza_ocr debe ser una cadena de texto",
        ],
      ])("rechaza %p", (documento, error) => {
        expect(validar(documento).errors).toEqual([error]);
      });

      test("no se puede cambiar al editar", () => {
        const { errors } = validateUpdateSolicitud("1", { documento: { tipo_documento: "x" } });

        expect(errors).toContain("Campos no permitidos: documento");
      });
    });

    test("normaliza la solicitud y sus expedientes", () => {
      const { errors, data } = validateSolicitud(
        valida({
          observaciones: "  urgente ",
          expedientes: [
            { id_expediente: 5, observaciones: " obs " },
            { iue: " 0002-012345/2024 ", ficha: " F-1 ", id_juzgado: 1, observaciones: "" },
            { nro_archivo: "1 / 2020", id_juzgado: 1 },
          ],
        })
      );

      expect(errors).toEqual([]);
      expect(data).toEqual({
        id_tipo: 1,
        origen: "Juzgado 3",
        observaciones: "urgente",
        expedientes: [
          { id_expediente: 5, observaciones: "obs" },
          {
            datos: { iue: "2-12345/2024", ficha: "F-1", nro_archivo: null, id_juzgado: 1 },
            observaciones: null,
          },
          {
            datos: { iue: null, ficha: null, nro_archivo: "1/2020", id_juzgado: 1 },
            observaciones: null,
          },
        ],
      });
    });

    test.each([null, [], "x"])("el cuerpo %p debe ser un objeto", (body) => {
      expect(validateSolicitud(body)).toEqual({
        errors: ["El cuerpo de la solicitud debe ser un objeto"],
        data: null,
      });
    });

    test("rechaza campos desconocidos y datos obligatorios invalidos", () => {
      expect(
        validateSolicitud({ extra: 1, id_tipo: "1", origen: "x".repeat(51), observaciones: 3 })
          .errors
      ).toEqual([
        "Campos no permitidos: extra",
        "id_tipo es obligatorio y debe ser un entero positivo",
        "origen es obligatorio y admite hasta 50 caracteres",
        "observaciones debe ser una cadena de texto",
        "expedientes es obligatorio y debe tener al menos un expediente",
      ]);
    });

    test.each([
      ["vacia", []],
      ["que no es una lista", {}],
    ])("rechaza una lista de expedientes %s", (_, expedientes) => {
      expect(validateSolicitud(valida({ expedientes })).errors).toEqual([
        "expedientes es obligatorio y debe tener al menos un expediente",
      ]);
    });

    test("admite hasta 100 expedientes", () => {
      const expedientes = Array.from({ length: 101 }, (_, i) => ({ id_expediente: i + 1 }));

      expect(validateSolicitud(valida({ expedientes })).errors).toEqual([
        "Una solicitud admite hasta 100 expedientes",
      ]);
    });

    test.each([
      [null, "expedientes[0] debe ser un objeto"],
      [{ id_expediente: 0 }, "expedientes[0].id_expediente debe ser un entero positivo"],
      [{ id_expediente: 5, iue: "x" }, "expedientes[0]: Campos no permitidos: iue"],
      [
        { id_expediente: 5, observaciones: "x".repeat(2001) },
        "expedientes[0].observaciones admite hasta 2000 caracteres",
      ],
      [{ id_juzgado: 1 }, "expedientes[0] debe indicar al menos uno de: iue, ficha, nro_archivo"],
      [{ ficha: "F", id_juzgado: 0 }, "expedientes[0].id_juzgado es obligatorio y debe ser un entero positivo"],
      [{ ficha: "F", id_juzgado: 1, extra: 1 }, "expedientes[0]: Campos no permitidos: extra"],
      [{ iue: "2-1", id_juzgado: 1 }, IUE_INVALIDO("expedientes[0].iue")],
      [{ iue: "2-1/1899", id_juzgado: 1 }, IUE_INVALIDO("expedientes[0].iue")],
      [{ iue: "2-1/2999", id_juzgado: 1 }, IUE_INVALIDO("expedientes[0].iue")],
      [{ iue: 5, id_juzgado: 1 }, "expedientes[0].iue debe ser una cadena de texto"],
    ])("rechaza el expediente %p", (expediente, error) => {
      expect(validateSolicitud(valida({ expedientes: [expediente] })).errors).toEqual([error]);
    });

    test.each([
      ["por id", [{ id_expediente: 5 }, { id_expediente: 5 }]],
      [
        "por IUE, aunque cambie el formato",
        [
          { iue: "2-1/2024", id_juzgado: 1 },
          { iue: "02-001/2024", id_juzgado: 1 },
        ],
      ],
      [
        "por sus datos",
        [
          { ficha: "F", id_juzgado: 1 },
          { ficha: "F", id_juzgado: 1 },
        ],
      ],
    ])("rechaza un expediente repetido %s", (_, expedientes) => {
      expect(validateSolicitud(valida({ expedientes })).errors).toEqual([
        "expedientes[1] repite el expediente indicado en expedientes[0]",
      ]);
    });
  });

  describe("validateUpdateEstado", () => {
    test("acepta ids validos", () => {
      expect(validateUpdateEstado("1", { id_estado: 2 })).toEqual({
        errors: [],
        data: { id_solicitud: 1, id_estado: 2 },
      });
    });

    test.each([
      ["0", null],
      ["2147483648", { id_estado: "2" }],
    ])("rechaza id %p y cuerpo %p", (id, body) => {
      expect(validateUpdateEstado(id, body).errors).toEqual([
        ID_INVALIDO,
        "id_estado debe ser un entero positivo",
      ]);
    });
  });

  describe("validateSolicitudId", () => {
    test("acepta un id valido", () => {
      expect(validateSolicitudId("7")).toEqual({ errors: [], data: { id_solicitud: 7 } });
    });

    test.each([7, "07", "-1", "2147483648", "99999999999999999999"])("rechaza %p", (id) => {
      expect(validateSolicitudId(id).errors).toEqual([ID_INVALIDO]);
    });
  });

  describe("validateMetricasQuery", () => {
    test("sin fechas no limita el rango", () => {
      expect(validateMetricasQuery(undefined)).toEqual({
        errors: [],
        data: { fecha_desde: null, fecha_hasta: null, desde: null, hastaExclusivo: null },
      });
    });

    test("interpreta las fechas en hora de Uruguay, con fecha_hasta inclusiva", () => {
      const { errors, data } = validateMetricasQuery({
        fecha_desde: "2026-01-01",
        fecha_hasta: "2026-01-31",
      });

      expect(errors).toEqual([]);
      expect(data.fecha_desde).toBe("2026-01-01");
      expect(data.desde.toISOString()).toBe("2026-01-01T03:00:00.000Z");
      expect(data.hastaExclusivo.toISOString()).toBe("2026-02-01T03:00:00.000Z");
    });

    test.each([
      [{ fecha_desde: "2026-02-30" }, [FECHA_INVALIDA("fecha_desde")]],
      [{ fecha_hasta: "01/01/2026" }, [FECHA_INVALIDA("fecha_hasta")]],
      [
        { fecha_desde: "2026-02-01", fecha_hasta: "2026-01-01" },
        ["fecha_desde no puede ser posterior a fecha_hasta"],
      ],
    ])("rechaza %p", (query, errors) => {
      expect(validateMetricasQuery(query).errors).toEqual(errors);
    });
  });

  describe("validateUpdateSolicitud", () => {
    test("devuelve solo los campos enviados, normalizados", () => {
      expect(
        validateUpdateSolicitud("1", { id_tipo: 2, origen: " Nuevo ", observaciones: null })
      ).toEqual({
        errors: [],
        data: { id_solicitud: 1, cambios: { id_tipo: 2, origen: "Nuevo", observaciones: null } },
      });
    });

    test("los expedientes por id pueden traer datos a corregir", () => {
      const { errors, data } = validateUpdateSolicitud("1", {
        expedientes: [
          { id_expediente: 5, iue: "02-1/2024", ficha: null, nro_archivo: " 1 / 2020 ", id_juzgado: 2 },
          { id_expediente: 6 },
          { ficha: "F-9", id_juzgado: 1 },
        ],
      });

      expect(errors).toEqual([]);
      expect(data.cambios.expedientes).toEqual([
        {
          id_expediente: 5,
          observaciones: null,
          cambios: { iue: "2-1/2024", ficha: null, nro_archivo: "1/2020", id_juzgado: 2 },
        },
        { id_expediente: 6, observaciones: null, cambios: {} },
        {
          datos: { iue: null, ficha: "F-9", nro_archivo: null, id_juzgado: 1 },
          observaciones: null,
        },
      ]);
    });

    test.each([
      [{ id_expediente: "5" }, "expedientes[0].id_expediente debe ser un entero positivo"],
      [{ id_expediente: 5, id_juzgado: "2" }, "expedientes[0].id_juzgado debe ser un entero positivo"],
      [{ id_expediente: 5, extra: 1 }, "expedientes[0]: Campos no permitidos: extra"],
      [{ id_expediente: 5, iue: "mal" }, IUE_INVALIDO("expedientes[0].iue")],
    ])("rechaza el expediente %p", (expediente, error) => {
      expect(validateUpdateSolicitud("1", { expedientes: [expediente] }).errors).toEqual([error]);
    });

    test.each([null, [], "x"])("el cuerpo %p debe ser un objeto", (body) => {
      expect(validateUpdateSolicitud("1", body)).toEqual({
        errors: ["El cuerpo de la solicitud debe ser un objeto"],
        data: { id_solicitud: 1, cambios: {} },
      });
    });

    test("exige al menos un campo conocido", () => {
      expect(validateUpdateSolicitud("x", { estado: 1 }).errors).toEqual([
        ID_INVALIDO,
        "Campos no permitidos: estado",
        "Debe enviarse al menos un campo a modificar: id_tipo, origen, observaciones, expedientes",
      ]);
    });

    test("rechaza valores invalidos", () => {
      const { errors, data } = validateUpdateSolicitud("1", { id_tipo: 0, origen: "  " });

      expect(errors).toEqual([
        "id_tipo debe ser un entero positivo",
        "origen no puede quedar vacio y admite hasta 50 caracteres",
      ]);
      expect(data.cambios).toEqual({});
    });
  });

  describe("validateListSolicitudes", () => {
    test("sin parametros usa la paginacion por defecto y no filtra", () => {
      expect(validateListSolicitudes(undefined)).toEqual({
        errors: [],
        data: {
          page: 1,
          limit: 10,
          filtros: {
            id_solicitud: null,
            estados: null,
            desde: null,
            hastaExclusivo: null,
            id_juzgado: null,
            iue: null,
            nro_archivo: null,
          },
        },
      });
    });

    test("lee todos los filtros", () => {
      const { errors, data } = validateListSolicitudes({
        page: "2",
        limit: "50",
        id_solicitud: "7",
        id_estado: ["1,2", " 2 "],
        fecha_desde: "2026-01-01",
        fecha_hasta: "2026-01-31",
        id_juzgado: "3",
        iue: "02-1/2024",
        nro_archivo: " 1 / 2020 ",
      });

      expect(errors).toEqual([]);
      expect(data.page).toBe(2);
      expect(data.limit).toBe(50);
      expect(data.filtros).toEqual({
        id_solicitud: 7,
        estados: [1, 2],
        desde: new Date("2026-01-01T03:00:00Z"),
        hastaExclusivo: new Date("2026-02-01T03:00:00Z"),
        id_juzgado: 3,
        iue: "2-1/2024",
        nro_archivo: "1/2020",
      });
    });

    test("rechaza parametros desconocidos", () => {
      expect(validateListSolicitudes({ estado: "1" }).errors).toEqual([
        "Parametros no permitidos: estado",
      ]);
    });

    test("solo id_estado puede repetirse", () => {
      expect(validateListSolicitudes({ page: ["1", "2"] })).toEqual({
        errors: ["Parametros repetidos: page"],
        data: null,
      });
    });

    test("rechaza paginacion y filtros invalidos", () => {
      expect(
        validateListSolicitudes({
          page: "0",
          limit: "101",
          id_solicitud: "abc",
          fecha_desde: "2026-13-01",
          id_juzgado: "2147483648",
        }).errors
      ).toEqual([
        "page debe ser un entero positivo",
        "limit admite hasta 100",
        FECHA_INVALIDA("fecha_desde"),
        "id_solicitud debe ser un entero positivo",
        "id_juzgado debe ser un entero positivo",
      ]);
    });

    test("fecha_desde no puede ser posterior a fecha_hasta", () => {
      expect(
        validateListSolicitudes({ fecha_desde: "2026-02-01", fecha_hasta: "2026-01-01" }).errors
      ).toEqual(["fecha_desde no puede ser posterior a fecha_hasta"]);
    });

    test.each([["1,x"], [","], [[]], [[1]]])("rechaza id_estado %p", (id_estado) => {
      expect(validateListSolicitudes({ id_estado }).errors).toEqual([
        "id_estado debe ser uno o varios enteros positivos separados por coma",
      ]);
    });

    test("admite hasta 10 estados", () => {
      expect(validateListSolicitudes({ id_estado: "1,2,3,4,5,6,7,8,9,10,11" }).errors).toEqual([
        "id_estado admite hasta 10 estados",
      ]);
    });

    test.each(["iue", "nro_archivo"])("%s no puede enviarse vacio", (campo) => {
      expect(validateListSolicitudes({ [campo]: " " }).errors).toContain(
        `${campo} no puede estar vacio`
      );
    });
  });
});
