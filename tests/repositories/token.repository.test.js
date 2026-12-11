jest.mock("../../src/config/prisma", () => require("../helpers/prisma.mock").createPrismaMock());

const prisma = require("../../src/config/prisma");
const tokenRepository = require("../../src/repositories/token.repository");

describe("token.repository", () => {
  test.each([
    [{ jti: "abc" }, true],
    [null, false],
  ])("isRevoked con %p devuelve %p", async (fila, esperado) => {
    prisma.tokenRevocado.findUnique.mockResolvedValue(fila);

    await expect(tokenRepository.isRevoked("abc")).resolves.toBe(esperado);
    expect(prisma.tokenRevocado.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { jti: "abc" } })
    );
  });

  test("revoke no falla si el token ya estaba revocado", async () => {
    const expira_en = new Date();

    await tokenRepository.revoke({ jti: "abc", id_usuario: 1, expira_en });

    expect(prisma.tokenRevocado.createMany).toHaveBeenCalledWith({
      data: [{ jti: "abc", id_usuario: 1, expira_en }],
      skipDuplicates: true,
    });
  });

  test("deleteExpired borra los vencidos a la fecha indicada y devuelve cuantos", async () => {
    const now = new Date("2026-01-01");
    prisma.tokenRevocado.deleteMany.mockResolvedValue({ count: 3 });

    await expect(tokenRepository.deleteExpired(now)).resolves.toBe(3);
    expect(prisma.tokenRevocado.deleteMany).toHaveBeenCalledWith({
      where: { expira_en: { lt: now } },
    });
  });

  test("deleteExpired usa la fecha actual por defecto", async () => {
    prisma.tokenRevocado.deleteMany.mockResolvedValue({ count: 0 });

    await tokenRepository.deleteExpired();

    expect(prisma.tokenRevocado.deleteMany.mock.calls[0][0].where.expira_en.lt).toBeInstanceOf(
      Date
    );
  });
});
