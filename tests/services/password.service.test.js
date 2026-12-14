const passwordService = require("../../src/services/password.service");

describe("password.service", () => {
  describe("generatePassword", () => {
    test("genera 8 caracteres sin caracteres ambiguos", () => {
      for (let i = 0; i < 50; i++) {
        const password = passwordService.generatePassword();
        expect(password).toHaveLength(8);
        expect(password).toMatch(/^[a-km-zA-HJ-NP-Z2-9]+$/);
      }
    });
  });

  test("createPassword devuelve la contraseña en claro y su hash", async () => {
    const { password, hash } = await passwordService.createPassword();

    expect(password).toHaveLength(8);
    await expect(passwordService.comparePassword(password, hash)).resolves.toBe(true);
  });

  test("comparePassword rechaza una contraseña incorrecta", async () => {
    const hash = await passwordService.hashPassword("correcta");

    await expect(passwordService.comparePassword("incorrecta", hash)).resolves.toBe(false);
  });
});
