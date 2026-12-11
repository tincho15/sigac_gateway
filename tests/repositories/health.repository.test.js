jest.mock("../../src/config/prisma", () => require("../helpers/prisma.mock").createPrismaMock());

const prisma = require("../../src/config/prisma");
const healthRepository = require("../../src/repositories/health.repository");

describe("health.repository", () => {
  test("checkDatabaseConnection consulta la base", async () => {
    prisma.$queryRaw.mockResolvedValue([{ 1: 1 }]);

    await healthRepository.checkDatabaseConnection();

    expect(prisma.$queryRaw).toHaveBeenCalled();
  });
});
