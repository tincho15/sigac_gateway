jest.mock("../../src/repositories/health.repository");

const healthService = require("../../src/services/health.service");

describe("health.service", () => {
  test("getHealthStatus devuelve status ok", async () => {
    await expect(healthService.getHealthStatus()).resolves.toEqual({ status: "ok" });
  });
});
