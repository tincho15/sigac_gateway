const { fechaDiaUruguay, readFechaDia } = require("../../src/utils/fechas");

describe("fechaDiaUruguay", () => {
  test("devuelve el dia en hora de Uruguay", () => {
    expect(fechaDiaUruguay(new Date("2026-05-10T15:00:00Z"))).toBe("2026-05-10");
    // 23:30 del 10/05 en Uruguay ya es 11/05 en UTC
    expect(fechaDiaUruguay(new Date("2026-05-11T02:30:00Z"))).toBe("2026-05-10");
  });

  test("es lo inverso de readFechaDia", () => {
    expect(fechaDiaUruguay(readFechaDia("2026-12-01", "fecha", []))).toBe("2026-12-01");
  });
});
