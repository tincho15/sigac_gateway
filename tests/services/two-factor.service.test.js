jest.mock("../../src/repositories/two-factor.repository");
jest.mock("../../src/services/crypto.service");
jest.mock("../../src/services/password.service");
jest.mock("../../src/services/token.service");
jest.mock("../../src/services/totp.service");

const twoFactorRepository = require("../../src/repositories/two-factor.repository");
const cryptoService = require("../../src/services/crypto.service");
const passwordService = require("../../src/services/password.service");
const tokenService = require("../../src/services/token.service");
const totpService = require("../../src/services/totp.service");
const twoFactorService = require("../../src/services/two-factor.service");
const { InvalidCredentialsError } = require("../../src/errors/auth.errors");
const { UserNotFoundError } = require("../../src/errors/user.errors");
const {
  TwoFactorAlreadyEnabledError,
  TwoFactorNotInitializedError,
  TwoFactorNotEnabledError,
  InvalidTwoFactorCodeError,
  InvalidTwoFactorSessionError,
  TooManyTwoFactorAttemptsError,
} = require("../../src/errors/two-factor.errors");

const usuario = {
  id_usuario: 1,
  nombre: "Ana",
  email: "ana@example.com",
  password: "hash",
  activo: true,
  debe_cambiar_password: false,
  totp_habilitado: false,
  totp_secreto: null,
  totp_ultimo_paso: null,
  rol: { id_rol: 1, nombre: "Administrador" },
};
const usuarioCon2fa = {
  ...usuario,
  totp_habilitado: true,
  totp_secreto: "cifrado",
  totp_ultimo_paso: 100,
};

// El estado de los intentos vive en el modulo: cada test usa su propio jti
let jtiSeq = 0;
const nuevoJti = () => `jti-${++jtiSeq}`;
const enUnMinuto = () => Math.floor(Date.now() / 1000) + 60;

describe("two-factor.service", () => {
  beforeEach(() => {
    cryptoService.decrypt.mockReturnValue("secreto");
    cryptoService.encrypt.mockReturnValue("secreto-cifrado");
  });

  describe("getStatus", () => {
    test("falla si el usuario no existe", async () => {
      twoFactorRepository.findById.mockResolvedValue(null);

      await expect(twoFactorService.getStatus(1)).rejects.toThrow(UserNotFoundError);
    });

    test("indica si el 2FA esta activo", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);

      await expect(twoFactorService.getStatus(1)).resolves.toEqual({ enabled: true });
      expect(twoFactorRepository.findById).toHaveBeenCalledWith(1);
    });
  });

  describe("setup", () => {
    test("falla si el 2FA ya esta activo", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);

      await expect(twoFactorService.setup(1)).rejects.toThrow(TwoFactorAlreadyEnabledError);
      expect(twoFactorRepository.savePendingSecret).not.toHaveBeenCalled();
    });

    test("guarda el secreto cifrado y devuelve el QR", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuario);
      totpService.createSecret.mockReturnValue("secreto");
      totpService.buildEnrollment.mockResolvedValue({
        otpauthUrl: "otpauth://totp/x",
        qrCode: "data:image/png;base64,x",
      });

      const result = await twoFactorService.setup(1);

      expect(cryptoService.encrypt).toHaveBeenCalledWith("secreto");
      expect(twoFactorRepository.savePendingSecret).toHaveBeenCalledWith(1, "secreto-cifrado");
      expect(totpService.buildEnrollment).toHaveBeenCalledWith({
        secret: "secreto",
        email: "ana@example.com",
      });
      expect(result).toEqual({
        secret: "secreto",
        otpauthUrl: "otpauth://totp/x",
        qrCode: "data:image/png;base64,x",
      });
    });
  });

  describe("enable", () => {
    test("falla si el 2FA ya esta activo", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);

      await expect(twoFactorService.enable(1, { code: "123456" })).rejects.toThrow(
        TwoFactorAlreadyEnabledError
      );
    });

    test("falla si no se genero el secreto", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuario);

      await expect(twoFactorService.enable(1, { code: "123456" })).rejects.toThrow(
        TwoFactorNotInitializedError
      );
    });

    test("rechaza un codigo incorrecto", async () => {
      twoFactorRepository.findById.mockResolvedValue({ ...usuario, totp_secreto: "cifrado" });
      totpService.verifyCode.mockResolvedValue(null);

      await expect(twoFactorService.enable(1, { code: "000000" })).rejects.toThrow(
        InvalidTwoFactorCodeError
      );
      expect(twoFactorRepository.enable).not.toHaveBeenCalled();
    });

    test("activa el 2FA registrando el paso usado", async () => {
      twoFactorRepository.findById.mockResolvedValue({ ...usuario, totp_secreto: "cifrado" });
      totpService.verifyCode.mockResolvedValue(555);

      await expect(twoFactorService.enable(1, { code: "123456" })).resolves.toEqual({
        enabled: true,
      });
      expect(cryptoService.decrypt).toHaveBeenCalledWith("cifrado");
      expect(totpService.verifyCode).toHaveBeenCalledWith({ secret: "secreto", code: "123456" });
      expect(twoFactorRepository.enable).toHaveBeenCalledWith(1, 555);
    });
  });

  describe("disable", () => {
    test("falla si el 2FA no esta activo", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuario);

      await expect(
        twoFactorService.disable(1, { password: "p", code: "123456" })
      ).rejects.toThrow(TwoFactorNotEnabledError);
    });

    test("rechaza una contraseña incorrecta", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);
      passwordService.comparePassword.mockResolvedValue(false);

      await expect(
        twoFactorService.disable(1, { password: "mala", code: "123456" })
      ).rejects.toThrow(InvalidCredentialsError);
      expect(totpService.verifyCode).not.toHaveBeenCalled();
    });

    test("rechaza un codigo incorrecto", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);
      passwordService.comparePassword.mockResolvedValue(true);
      totpService.verifyCode.mockResolvedValue(null);

      await expect(
        twoFactorService.disable(1, { password: "ok", code: "000000" })
      ).rejects.toThrow(InvalidTwoFactorCodeError);
      expect(twoFactorRepository.disable).not.toHaveBeenCalled();
    });

    test("rechaza un codigo ya usado", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);
      passwordService.comparePassword.mockResolvedValue(true);
      totpService.verifyCode.mockResolvedValue(101);
      twoFactorRepository.consumeTimeStep.mockResolvedValue(false);

      await expect(
        twoFactorService.disable(1, { password: "ok", code: "123456" })
      ).rejects.toThrow(InvalidTwoFactorCodeError);
    });

    test("desactiva el 2FA con contraseña y codigo validos", async () => {
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);
      passwordService.comparePassword.mockResolvedValue(true);
      totpService.verifyCode.mockResolvedValue(101);
      twoFactorRepository.consumeTimeStep.mockResolvedValue(true);

      await expect(
        twoFactorService.disable(1, { password: "ok", code: "123456" })
      ).resolves.toEqual({ enabled: false });
      expect(totpService.verifyCode).toHaveBeenCalledWith({
        secret: "secreto",
        code: "123456",
        afterTimeStep: 100,
      });
      expect(twoFactorRepository.consumeTimeStep).toHaveBeenCalledWith(1, 101);
      expect(twoFactorRepository.disable).toHaveBeenCalledWith(1);
    });
  });

  describe("verifyLogin", () => {
    const payload = (overrides = {}) => ({
      sub: "1",
      jti: nuevoJti(),
      exp: enUnMinuto(),
      ...overrides,
    });

    test.each(["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"])(
      "un token intermedio invalido (%s) es una sesion invalida",
      async (name) => {
        tokenService.verifyTwoFactorToken.mockImplementation(() => {
          const error = new Error("jwt");
          error.name = name;
          throw error;
        });

        await expect(
          twoFactorService.verifyLogin({ tempToken: "x", code: "123456" })
        ).rejects.toThrow(InvalidTwoFactorSessionError);
      }
    );

    test("propaga otros errores al verificar el token", async () => {
      tokenService.verifyTwoFactorToken.mockImplementation(() => {
        throw new Error("JWT_SECRET no está configurado");
      });

      await expect(
        twoFactorService.verifyLogin({ tempToken: "x", code: "123456" })
      ).rejects.toThrow("JWT_SECRET no está configurado");
    });

    test.each([
      ["no existe", null],
      ["esta inactivo", { ...usuarioCon2fa, activo: false }],
      ["no tiene 2FA activo", { ...usuarioCon2fa, totp_habilitado: false }],
      ["no tiene secreto", { ...usuarioCon2fa, totp_secreto: null }],
    ])("es una sesion invalida si el usuario %s", async (_, user) => {
      tokenService.verifyTwoFactorToken.mockReturnValue(payload());
      twoFactorRepository.findById.mockResolvedValue(user);

      await expect(
        twoFactorService.verifyLogin({ tempToken: "x", code: "123456" })
      ).rejects.toThrow(InvalidTwoFactorSessionError);
    });

    test("con un codigo valido entrega el token de acceso y el usuario", async () => {
      tokenService.verifyTwoFactorToken.mockReturnValue(payload());
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);
      totpService.verifyCode.mockResolvedValue(101);
      twoFactorRepository.consumeTimeStep.mockResolvedValue(true);
      tokenService.generateToken.mockReturnValue("access-token");

      const result = await twoFactorService.verifyLogin({ tempToken: "x", code: "123456" });

      expect(twoFactorRepository.findById).toHaveBeenCalledWith(1);
      expect(result.token).toBe("access-token");
      expect(result.user).toMatchObject({ id_usuario: 1, email: "ana@example.com" });
      expect(result.user).not.toHaveProperty("totp_secreto");
    });

    test("el token intermedio es de un solo uso", async () => {
      const mismo = payload();
      tokenService.verifyTwoFactorToken.mockReturnValue(mismo);
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);
      totpService.verifyCode.mockResolvedValue(101);
      twoFactorRepository.consumeTimeStep.mockResolvedValue(true);

      await twoFactorService.verifyLogin({ tempToken: "x", code: "123456" });

      await expect(
        twoFactorService.verifyLogin({ tempToken: "x", code: "123456" })
      ).rejects.toThrow(InvalidTwoFactorSessionError);
    });

    test("bloquea el token intermedio tras 5 codigos incorrectos", async () => {
      tokenService.verifyTwoFactorToken.mockReturnValue(payload());
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);
      totpService.verifyCode.mockResolvedValue(null);

      for (let intento = 1; intento <= 4; intento++) {
        await expect(
          twoFactorService.verifyLogin({ tempToken: "x", code: "000000" })
        ).rejects.toThrow(InvalidTwoFactorCodeError);
      }
      await expect(
        twoFactorService.verifyLogin({ tempToken: "x", code: "000000" })
      ).rejects.toThrow(TooManyTwoFactorAttemptsError);

      // Ya bloqueado: ni siquiera se busca al usuario
      twoFactorRepository.findById.mockClear();
      await expect(
        twoFactorService.verifyLogin({ tempToken: "x", code: "123456" })
      ).rejects.toThrow(TooManyTwoFactorAttemptsError);
      expect(twoFactorRepository.findById).not.toHaveBeenCalled();
    });

    test("descarta los intentos de tokens intermedios vencidos", async () => {
      // Token ya vencido segun su exp: su registro de intentos se descarta en cada llamada
      tokenService.verifyTwoFactorToken.mockReturnValue(
        payload({ exp: Math.floor(Date.now() / 1000) - 1 })
      );
      twoFactorRepository.findById.mockResolvedValue(usuarioCon2fa);
      totpService.verifyCode.mockResolvedValue(null);

      for (let intento = 1; intento <= 6; intento++) {
        await expect(
          twoFactorService.verifyLogin({ tempToken: "x", code: "000000" })
        ).rejects.toThrow(InvalidTwoFactorCodeError);
      }
    });
  });

  describe("resetByEmail", () => {
    test("desactiva el 2FA del usuario indicado", async () => {
      twoFactorRepository.disableByEmail.mockResolvedValue({ id_usuario: 1 });

      await expect(twoFactorService.resetByEmail("ana@example.com")).resolves.toEqual({
        id_usuario: 1,
      });
      expect(twoFactorRepository.disableByEmail).toHaveBeenCalledWith("ana@example.com");
    });
  });
});
