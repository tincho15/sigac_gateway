jest.mock("../../src/repositories/historial.repository");

const historialRepository = require("../../src/repositories/historial.repository");
const historialService = require("../../src/services/historial.service");

const tx = { tx: true };

describe("historial.service", () => {
  beforeEach(() => {
    historialRepository.createHistorial.mockResolvedValue({ id_historial: 1 });
  });

  const registrado = () => historialRepository.createHistorial.mock.calls[0];

  describe("registrarCreacion", () => {
    test.each([
      [1, "Solicitud creada en estado Pendiente con 1 expediente"],
      [3, "Solicitud creada en estado Pendiente con 3 expedientes"],
    ])("con %p expedientes", async (cantidad, detalle) => {
      await historialService.registrarCreacion(tx, {
        id_solicitud: 9,
        id_usuario: 2,
        estado: "Pendiente",
        cantidadExpedientes: cantidad,
      });

      expect(registrado()).toEqual([
        tx,
        { id_solicitud: 9, id_usuario: 2, accion: "Creación", detalle },
      ]);
    });

    test("sin usuario (alta automatica) no registra nada", async () => {
      const result = await historialService.registrarCreacion(tx, {
        id_solicitud: 9,
        id_usuario: null,
        estado: "Pendiente",
        cantidadExpedientes: 1,
      });

      expect(result).toBeNull();
      expect(historialRepository.createHistorial).not.toHaveBeenCalled();
    });
  });

  test("registrarCambioEstado muestra el estado anterior y el nuevo", async () => {
    await historialService.registrarCambioEstado(tx, {
      id_solicitud: 9,
      id_usuario: 2,
      anterior: "Pendiente",
      nuevo: "En Proceso",
    });

    expect(registrado()).toEqual([
      tx,
      { id_solicitud: 9, id_usuario: 2, accion: "Cambio de estado", detalle: "Pendiente → En Proceso" },
    ]);
  });

  describe("registrarAsignacion", () => {
    test("sin funcionario anterior es una asignacion", async () => {
      await historialService.registrarAsignacion(tx, {
        id_solicitud: 9,
        id_usuario: 1,
        anterior: null,
        nuevo: "Ana Pérez",
      });

      expect(registrado()[1]).toEqual({
        id_solicitud: 9,
        id_usuario: 1,
        accion: "Asignación",
        detalle: "Asignada a Ana Pérez",
      });
    });

    test("con funcionario anterior es una reasignacion", async () => {
      await historialService.registrarAsignacion(tx, {
        id_solicitud: 9,
        id_usuario: 1,
        anterior: "Ana Pérez",
        nuevo: "Luis Gómez",
      });

      expect(registrado()[1]).toEqual({
        id_solicitud: 9,
        id_usuario: 1,
        accion: "Reasignación",
        detalle: "Reasignada de Ana Pérez a Luis Gómez",
      });
    });
  });

  test("registrarModificacionExpediente detalla solo los datos que cambiaron", async () => {
    const anterior = {
      id_expediente: 5,
      iue: "2-1/2024",
      ficha: null,
      nro_archivo: "1/2020",
      id_juzgado: 1,
      juzgado: { numero: "1", nombre: "Civil" },
    };

    await historialService.registrarModificacionExpediente(tx, {
      id_usuario: 2,
      anterior,
      nuevo: {
        ...anterior,
        iue: null,
        ficha: "F-9",
        id_juzgado: 2,
        juzgado: { numero: "2", nombre: "Penal" },
      },
    });

    expect(historialRepository.createHistorialExpediente).toHaveBeenCalledWith(tx, {
      id_expediente: 5,
      id_usuario: 2,
      accion: "Modificación",
      detalle:
        "IUE: 2-1/2024 → (vacío); ficha: (vacío) → F-9; juzgado: Civil (Nº 1) → Penal (Nº 2)",
    });
  });

  describe("registrarModificacion", () => {
    test.each([
      [["origen"], "Se modificó: origen"],
      [["origen", "id_tipo"], "Se modificó: tipo y origen"],
      [
        ["expedientes", "observaciones", "origen", "id_tipo"],
        "Se modificó: tipo, origen, observaciones y expedientes",
      ],
    ])("con %p", async (campos, detalle) => {
      await historialService.registrarModificacion(tx, { id_solicitud: 9, id_usuario: 2, campos });

      expect(registrado()[1]).toEqual({
        id_solicitud: 9,
        id_usuario: 2,
        accion: "Modificación",
        detalle,
      });
    });
  });
});
