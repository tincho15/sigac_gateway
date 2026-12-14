jest.mock("../../src/config/prisma", () => require("../helpers/prisma.mock").createPrismaMock());

const prisma = require("../../src/config/prisma");
const { prismaError } = require("../helpers/prisma.mock");
const userRepository = require("../../src/repositories/user.repository");
const {
  EmailAlreadyInUseError,
  RoleNotFoundError,
  UserNotFoundError,
} = require("../../src/errors/user.errors");

describe("user.repository", () => {
  describe("createUser", () => {
    test("crea el usuario sin devolver la contraseña", async () => {
      prisma.usuario.create.mockResolvedValue({ id_usuario: 1 });

      await expect(userRepository.createUser({ email: "a@example.com" })).resolves.toEqual({
        id_usuario: 1,
      });
      expect(prisma.usuario.create).toHaveBeenCalledWith({
        data: { email: "a@example.com" },
        omit: { password: true },
      });
    });

    test.each([
      ["P2002", EmailAlreadyInUseError],
      ["P2003", RoleNotFoundError],
    ])("traduce %s", async (code, ErrorEsperado) => {
      prisma.usuario.create.mockRejectedValue(prismaError(code));

      await expect(userRepository.createUser({})).rejects.toThrow(ErrorEsperado);
    });

    test("propaga otros errores", async () => {
      prisma.usuario.create.mockRejectedValue(new Error("db"));

      await expect(userRepository.createUser({})).rejects.toThrow("db");
    });
  });

  describe("updatePasswordByEmail", () => {
    test("guarda el hash y obliga a cambiarla", async () => {
      prisma.usuario.update.mockResolvedValue({ id_usuario: 1 });

      await userRepository.updatePasswordByEmail("a@example.com", "hash");

      expect(prisma.usuario.update).toHaveBeenCalledWith({
        where: { email: "a@example.com" },
        data: { password: "hash", debe_cambiar_password: true },
        omit: { password: true },
      });
    });

    test("P2025 es un usuario inexistente", async () => {
      prisma.usuario.update.mockRejectedValue(prismaError("P2025"));

      await expect(userRepository.updatePasswordByEmail("x", "h")).rejects.toThrow(
        UserNotFoundError
      );
    });

    test("propaga otros errores", async () => {
      prisma.usuario.update.mockRejectedValue(new Error("db"));

      await expect(userRepository.updatePasswordByEmail("x", "h")).rejects.toThrow("db");
    });
  });

  describe("findPasswordById", () => {
    test("devuelve el hash", async () => {
      prisma.usuario.findUnique.mockResolvedValue({ password: "hash" });

      await expect(userRepository.findPasswordById(1)).resolves.toBe("hash");
    });

    test("devuelve null si el usuario no existe", async () => {
      prisma.usuario.findUnique.mockResolvedValue(null);

      await expect(userRepository.findPasswordById(1)).resolves.toBeNull();
    });
  });

  describe("updatePasswordById", () => {
    test("guarda el hash y quita la obligacion de cambiarla", async () => {
      prisma.usuario.update.mockResolvedValue({ id_usuario: 1 });

      await userRepository.updatePasswordById(1, "hash");

      expect(prisma.usuario.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id_usuario: 1 },
          data: { password: "hash", debe_cambiar_password: false },
        })
      );
    });

    test("P2025 es un usuario inexistente", async () => {
      prisma.usuario.update.mockRejectedValue(prismaError("P2025"));

      await expect(userRepository.updatePasswordById(1, "h")).rejects.toThrow(UserNotFoundError);
    });

    test("propaga otros errores", async () => {
      prisma.usuario.update.mockRejectedValue(new Error("db"));

      await expect(userRepository.updatePasswordById(1, "h")).rejects.toThrow("db");
    });
  });

  test("findAllUsers no selecciona la contraseña", async () => {
    prisma.usuario.findMany.mockResolvedValue([]);

    await userRepository.findAllUsers();

    expect(prisma.usuario.findMany.mock.calls[0][0].select).not.toHaveProperty("password");
  });

  describe("updateUser", () => {
    test("actualiza los campos indicados", async () => {
      prisma.usuario.update.mockResolvedValue({ id_usuario: 1 });

      await userRepository.updateUser(1, { activo: false });

      expect(prisma.usuario.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id_usuario: 1 }, data: { activo: false } })
      );
    });

    test.each([
      ["P2002", EmailAlreadyInUseError],
      ["P2003", RoleNotFoundError],
      ["P2025", UserNotFoundError],
    ])("traduce %s", async (code, ErrorEsperado) => {
      prisma.usuario.update.mockRejectedValue(prismaError(code));

      await expect(userRepository.updateUser(1, {})).rejects.toThrow(ErrorEsperado);
    });

    test("propaga otros errores", async () => {
      prisma.usuario.update.mockRejectedValue(new Error("db"));

      await expect(userRepository.updateUser(1, {})).rejects.toThrow("db");
    });
  });

  test.each([
    [{ id_usuario: 1 }, true],
    [null, false],
  ])("existsById con %p devuelve %p", async (fila, esperado) => {
    prisma.usuario.findUnique.mockResolvedValue(fila);

    await expect(userRepository.existsById(1)).resolves.toBe(esperado);
  });

  describe("countSolicitudesAsignadasByEstado", () => {
    beforeEach(() => {
      prisma.estado.findMany.mockResolvedValue([{ id_estado: 1 }]);
      prisma.solicitud.groupBy.mockResolvedValue([{ id_estado: 1, _count: { _all: 2 } }]);
    });

    test("filtra por la asignacion vigente y el rango de fechas", async () => {
      const desde = new Date("2026-01-01");
      const hastaExclusivo = new Date("2026-02-01");

      const result = await userRepository.countSolicitudesAsignadasByEstado(3, {
        desde,
        hastaExclusivo,
      });

      expect(prisma.solicitud.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            asignaciones: { some: { id_asignado: 3, fecha_fin: null } },
            fecha_inicio: { gte: desde, lt: hastaExclusivo },
          },
        })
      );
      expect(result).toEqual({
        estados: [{ id_estado: 1 }],
        conteos: [{ id_estado: 1, _count: { _all: 2 } }],
      });
    });

    test("sin fechas no limita el rango", async () => {
      await userRepository.countSolicitudesAsignadasByEstado(3, {
        desde: null,
        hastaExclusivo: null,
      });

      expect(prisma.solicitud.groupBy.mock.calls[0][0].where.fecha_inicio).toEqual({});
    });
  });
});
