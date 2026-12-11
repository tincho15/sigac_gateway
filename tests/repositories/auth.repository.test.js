jest.mock("../../src/config/prisma", () => require("../helpers/prisma.mock").createPrismaMock());

const prisma = require("../../src/config/prisma");
const authRepository = require("../../src/repositories/auth.repository");

describe("auth.repository", () => {
  test("findByEmail incluye el hash para verificar la contraseña", async () => {
    prisma.usuario.findUnique.mockResolvedValue({ id_usuario: 1 });

    await expect(authRepository.findByEmail("a@example.com")).resolves.toEqual({ id_usuario: 1 });

    const [args] = prisma.usuario.findUnique.mock.calls[0];
    expect(args.where).toEqual({ email: "a@example.com" });
    expect(args.select.password).toBe(true);
  });

  test("findById no expone el hash", async () => {
    prisma.usuario.findUnique.mockResolvedValue(null);

    await expect(authRepository.findById(1)).resolves.toBeNull();

    const [args] = prisma.usuario.findUnique.mock.calls[0];
    expect(args.where).toEqual({ id_usuario: 1 });
    expect(args.select).not.toHaveProperty("password");
  });
});
