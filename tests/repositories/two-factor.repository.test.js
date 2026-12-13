jest.mock("../../src/config/prisma", () => require("../helpers/prisma.mock").createPrismaMock());

const prisma = require("../../src/config/prisma");
const { prismaError } = require("../helpers/prisma.mock");
const twoFactorRepository = require("../../src/repositories/two-factor.repository");
const { UserNotFoundError } = require("../../src/errors/user.errors");

describe("two-factor.repository", () => {
  test("findById incluye los datos del 2FA", async () => {
    prisma.usuario.findUnique.mockResolvedValue({ id_usuario: 1 });

    await expect(twoFactorRepository.findById(1)).resolves.toEqual({ id_usuario: 1 });

    const [args] = prisma.usuario.findUnique.mock.calls[0];
    expect(args.where).toEqual({ id_usuario: 1 });
    expect(args.select).toMatchObject({ totp_secreto: true, totp_ultimo_paso: true });
  });

  test("savePendingSecret guarda el secreto sin activar el 2FA", async () => {
    await twoFactorRepository.savePendingSecret(1, "cifrado");

    expect(prisma.usuario.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_usuario: 1 },
        data: { totp_secreto: "cifrado", totp_habilitado: false, totp_ultimo_paso: null },
      })
    );
  });

  test("enable activa el 2FA con el paso usado", async () => {
    await twoFactorRepository.enable(1, 555);

    expect(prisma.usuario.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_usuario: 1 },
        data: { totp_habilitado: true, totp_ultimo_paso: 555 },
      })
    );
  });

  test("disable borra el secreto", async () => {
    await twoFactorRepository.disable(1);

    expect(prisma.usuario.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_usuario: 1 },
        data: { totp_habilitado: false, totp_secreto: null, totp_ultimo_paso: null },
      })
    );
  });

  describe("consumeTimeStep", () => {
    test("solo registra un paso posterior al ultimo", async () => {
      prisma.usuario.updateMany.mockResolvedValue({ count: 1 });

      await expect(twoFactorRepository.consumeTimeStep(1, 101)).resolves.toBe(true);
      expect(prisma.usuario.updateMany).toHaveBeenCalledWith({
        where: {
          id_usuario: 1,
          OR: [{ totp_ultimo_paso: null }, { totp_ultimo_paso: { lt: 101 } }],
        },
        data: { totp_ultimo_paso: 101 },
      });
    });

    test("devuelve false si el paso ya se uso", async () => {
      prisma.usuario.updateMany.mockResolvedValue({ count: 0 });

      await expect(twoFactorRepository.consumeTimeStep(1, 100)).resolves.toBe(false);
    });
  });

  describe("disableByEmail", () => {
    test("desactiva el 2FA del usuario", async () => {
      prisma.usuario.update.mockResolvedValue({ email: "a@example.com" });

      await expect(twoFactorRepository.disableByEmail("a@example.com")).resolves.toEqual({
        email: "a@example.com",
      });
      expect(prisma.usuario.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: "a@example.com" } })
      );
    });

    test("P2025 es un usuario inexistente", async () => {
      prisma.usuario.update.mockRejectedValue(prismaError("P2025"));

      await expect(twoFactorRepository.disableByEmail("x")).rejects.toThrow(UserNotFoundError);
    });

    test("propaga otros errores", async () => {
      prisma.usuario.update.mockRejectedValue(new Error("db"));

      await expect(twoFactorRepository.disableByEmail("x")).rejects.toThrow("db");
    });
  });
});
