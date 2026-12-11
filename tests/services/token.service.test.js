const jwt = require("jsonwebtoken");
const tokenService = require("../../src/services/token.service");

const SECRET = "test-secret";
const user = { id_usuario: 7, rol: { id_rol: 1, nombre: "Administrador" } };

describe("token.service", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.JWT_SECRET = SECRET;
    delete process.env.JWT_EXPIRES_IN;
    delete process.env.TWO_FACTOR_TOKEN_EXPIRES_IN;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe("generateToken / verifyToken", () => {
    test("genera un token de acceso con rol, sujeto, jti y vencimiento de 1h por defecto", () => {
      const token = tokenService.generateToken(user);
      const payload = tokenService.verifyToken(token);

      expect(payload).toMatchObject({
        role: "Administrador",
        id_rol: 1,
        sub: "7",
        aud: "sigac:access",
      });
      expect(payload.jti).toEqual(expect.any(String));
      expect(payload.exp - payload.iat).toBe(3600);
    });

    test("respeta JWT_EXPIRES_IN", () => {
      process.env.JWT_EXPIRES_IN = "2h";

      const payload = tokenService.verifyToken(tokenService.generateToken(user));

      expect(payload.exp - payload.iat).toBe(7200);
    });

    test("rechaza un token de 2FA como token de acceso", () => {
      const tempToken = tokenService.generateTwoFactorToken(7);

      expect(() => tokenService.verifyToken(tempToken)).toThrow(jwt.JsonWebTokenError);
    });

    test("falla si JWT_SECRET no esta configurado", () => {
      delete process.env.JWT_SECRET;

      expect(() => tokenService.generateToken(user)).toThrow("JWT_SECRET no está configurado");
    });
  });

  describe("generateTwoFactorToken / verifyTwoFactorToken", () => {
    test("genera un token intermedio de 5 minutos por defecto", () => {
      const payload = tokenService.verifyTwoFactorToken(tokenService.generateTwoFactorToken(7));

      expect(payload).toMatchObject({ sub: "7", aud: "sigac:2fa" });
      expect(payload.jti).toEqual(expect.any(String));
      expect(payload.exp - payload.iat).toBe(300);
    });

    test("respeta TWO_FACTOR_TOKEN_EXPIRES_IN", () => {
      process.env.TWO_FACTOR_TOKEN_EXPIRES_IN = "1m";

      const payload = tokenService.verifyTwoFactorToken(tokenService.generateTwoFactorToken(7));

      expect(payload.exp - payload.iat).toBe(60);
    });

    test("rechaza un token de acceso como token de 2FA", () => {
      const token = tokenService.generateToken(user);

      expect(() => tokenService.verifyTwoFactorToken(token)).toThrow(jwt.JsonWebTokenError);
    });
  });
});
