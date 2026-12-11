const cryptoService = require("../../src/services/crypto.service");

const KEY = "a".repeat(64);

describe("crypto.service", () => {
  const originalKey = process.env.TOTP_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.TOTP_ENCRYPTION_KEY = KEY;
  });

  afterAll(() => {
    if (originalKey === undefined) {
      delete process.env.TOTP_ENCRYPTION_KEY;
    } else {
      process.env.TOTP_ENCRYPTION_KEY = originalKey;
    }
  });

  test("decrypt recupera el texto cifrado con encrypt", () => {
    const cifrado = cryptoService.encrypt("JBSWY3DPEHPK3PXP");

    expect(cifrado).not.toContain("JBSWY3DPEHPK3PXP");
    expect(cifrado.split(":")).toHaveLength(3);
    expect(cryptoService.decrypt(cifrado)).toBe("JBSWY3DPEHPK3PXP");
  });

  test("usa un IV distinto en cada cifrado", () => {
    expect(cryptoService.encrypt("x")).not.toBe(cryptoService.encrypt("x"));
  });

  test("rechaza un texto cifrado alterado", () => {
    const [iv, tag, data] = cryptoService.encrypt("secreto").split(":");
    const alterado = Buffer.from(data, "base64");
    alterado[0] ^= 0xff;

    expect(() =>
      cryptoService.decrypt([iv, tag, alterado.toString("base64")].join(":"))
    ).toThrow();
  });

  test.each([
    ["no configurada", undefined],
    ["corta", "abc"],
    ["no hexadecimal", "z".repeat(64)],
  ])("falla si la clave esta %s", (_, key) => {
    if (key === undefined) {
      delete process.env.TOTP_ENCRYPTION_KEY;
    } else {
      process.env.TOTP_ENCRYPTION_KEY = key;
    }

    expect(() => cryptoService.encrypt("x")).toThrow(/TOTP_ENCRYPTION_KEY/);
  });
});
