const { generate } = require("otplib");
const totpService = require("../../src/services/totp.service");

describe("totp.service", () => {
  const originalIssuer = process.env.TOTP_ISSUER;

  afterEach(() => {
    if (originalIssuer === undefined) {
      delete process.env.TOTP_ISSUER;
    } else {
      process.env.TOTP_ISSUER = originalIssuer;
    }
  });

  test("createSecret genera un secreto base32", () => {
    expect(totpService.createSecret()).toMatch(/^[A-Z2-7]+=*$/);
  });

  describe("buildEnrollment", () => {
    test("arma la URI otpauth con el issuer SIGAC por defecto y su QR", async () => {
      delete process.env.TOTP_ISSUER;
      const secret = totpService.createSecret();

      const { otpauthUrl, qrCode } = await totpService.buildEnrollment({
        secret,
        email: "ana@example.com",
      });

      expect(otpauthUrl).toMatch(/^otpauth:\/\/totp\/SIGAC:ana%40example\.com\?/);
      expect(otpauthUrl).toContain(`secret=${secret}`);
      expect(otpauthUrl).toContain("issuer=SIGAC");
      expect(qrCode).toMatch(/^data:image\/png;base64,/);
    });

    test("usa TOTP_ISSUER si esta configurado", async () => {
      process.env.TOTP_ISSUER = "SIGAC-Test";

      const { otpauthUrl } = await totpService.buildEnrollment({
        secret: totpService.createSecret(),
        email: "ana@example.com",
      });

      expect(otpauthUrl).toContain("issuer=SIGAC-Test");
    });
  });

  describe("verifyCode", () => {
    test("devuelve el paso de tiempo de un codigo valido", async () => {
      const secret = totpService.createSecret();
      const code = await generate({ secret });

      await expect(totpService.verifyCode({ secret, code })).resolves.toEqual(
        expect.any(Number)
      );
    });

    test("devuelve null para un codigo incorrecto", async () => {
      const secret = totpService.createSecret();
      const code = await generate({ secret });
      const incorrecto = String((Number(code) + 1) % 1_000_000).padStart(6, "0");

      await expect(totpService.verifyCode({ secret, code: incorrecto })).resolves.toBeNull();
    });

    test("rechaza un codigo de un paso ya usado (replay)", async () => {
      const secret = totpService.createSecret();
      const code = await generate({ secret });
      const timeStep = await totpService.verifyCode({ secret, code });

      await expect(
        totpService.verifyCode({ secret, code, afterTimeStep: timeStep })
      ).resolves.toBeNull();
    });
  });
});
