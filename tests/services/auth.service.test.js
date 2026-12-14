jest.mock("../../src/repositories/auth.repository");
jest.mock("../../src/repositories/token.repository");
jest.mock("../../src/services/password.service");
jest.mock("../../src/services/token.service");

const authRepository = require("../../src/repositories/auth.repository");
const tokenRepository = require("../../src/repositories/token.repository");
const passwordService = require("../../src/services/password.service");
const tokenService = require("../../src/services/token.service");
const authService = require("../../src/services/auth.service");
const { InvalidCredentialsError } = require("../../src/errors/auth.errors");

const usuario = {
  id_usuario: 1,
  nombre: "Ana",
  email: "ana@example.com",
  password: "hash",
  activo: true,
  debe_cambiar_password: false,
  totp_habilitado: false,
  rol: { id_rol: 1, nombre: "Administrador" },
};

describe("auth.service", () => {
  const originalRequired = process.env.TWO_FACTOR_REQUIRED;

  beforeEach(() => {
    process.env.TWO_FACTOR_REQUIRED = "false";
  });

  afterAll(() => {
    if (originalRequired === undefined) {
      delete process.env.TWO_FACTOR_REQUIRED;
    } else {
      process.env.TWO_FACTOR_REQUIRED = originalRequired;
    }
  });

  describe("login", () => {
    test("rechaza un email que no existe", async () => {
      authRepository.findByEmail.mockResolvedValue(null);

      await expect(
        authService.login({ email: "x@example.com", password: "p" })
      ).rejects.toThrow(InvalidCredentialsError);
      expect(passwordService.comparePassword).not.toHaveBeenCalled();
    });

    test("rechaza un usuario inactivo", async () => {
      authRepository.findByEmail.mockResolvedValue({ ...usuario, activo: false });

      await expect(
        authService.login({ email: usuario.email, password: "p" })
      ).rejects.toThrow(InvalidCredentialsError);
    });

    test("rechaza una contraseña incorrecta", async () => {
      authRepository.findByEmail.mockResolvedValue(usuario);
      passwordService.comparePassword.mockResolvedValue(false);

      await expect(
        authService.login({ email: usuario.email, password: "mala" })
      ).rejects.toThrow(InvalidCredentialsError);
      expect(passwordService.comparePassword).toHaveBeenCalledWith("mala", "hash");
    });

    test("con 2FA activo devuelve solo el token intermedio", async () => {
      authRepository.findByEmail.mockResolvedValue({ ...usuario, totp_habilitado: true });
      passwordService.comparePassword.mockResolvedValue(true);
      tokenService.generateTwoFactorToken.mockReturnValue("temp-token");

      const result = await authService.login({ email: usuario.email, password: "ok" });

      expect(result).toEqual({ twoFactorRequired: true, tempToken: "temp-token" });
      expect(tokenService.generateTwoFactorToken).toHaveBeenCalledWith(1);
      expect(tokenService.generateToken).not.toHaveBeenCalled();
    });

    test("sin 2FA devuelve el usuario y el token de acceso", async () => {
      authRepository.findByEmail.mockResolvedValue(usuario);
      passwordService.comparePassword.mockResolvedValue(true);
      tokenService.generateToken.mockReturnValue("access-token");

      const result = await authService.login({ email: usuario.email, password: "ok" });

      expect(result).toEqual({
        twoFactorRequired: false,
        token: "access-token",
        user: {
          id_usuario: 1,
          nombre: "Ana",
          email: "ana@example.com",
          debe_cambiar_password: false,
          debe_activar_2fa: false,
          rol: usuario.rol,
        },
      });
      expect(result.user).not.toHaveProperty("password");
    });
  });

  describe("logout", () => {
    test("revoca el token con su vencimiento y limpia los vencidos", async () => {
      tokenRepository.revoke.mockResolvedValue();
      tokenRepository.deleteExpired.mockResolvedValue();

      await authService.logout({ jti: "abc", exp: 1_700_000_000, id_usuario: 1 });

      expect(tokenRepository.revoke).toHaveBeenCalledWith({
        jti: "abc",
        id_usuario: 1,
        expira_en: new Date(1_700_000_000_000),
      });
      expect(tokenRepository.deleteExpired).toHaveBeenCalled();
    });

    test("un fallo en la limpieza no impide el logout", async () => {
      const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
      tokenRepository.revoke.mockResolvedValue();
      tokenRepository.deleteExpired.mockRejectedValue(new TypeError("db"));

      await expect(
        authService.logout({ jti: "abc", exp: 1, id_usuario: 1 })
      ).resolves.toBeUndefined();
      expect(consoleError).toHaveBeenCalledWith("Expired token cleanup failed:", "TypeError");
    });

    test("informa Unknown error si lo lanzado no es un Error", async () => {
      const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
      tokenRepository.revoke.mockResolvedValue();
      tokenRepository.deleteExpired.mockRejectedValue("fallo");

      await authService.logout({ jti: "abc", exp: 1, id_usuario: 1 });

      expect(consoleError).toHaveBeenCalledWith(
        "Expired token cleanup failed:",
        "Unknown error"
      );
    });

    test("si falla la revocacion, el error se propaga", async () => {
      tokenRepository.revoke.mockRejectedValue(new Error("db caida"));

      await expect(
        authService.logout({ jti: "abc", exp: 1, id_usuario: 1 })
      ).rejects.toThrow("db caida");
      expect(tokenRepository.deleteExpired).not.toHaveBeenCalled();
    });
  });
});
