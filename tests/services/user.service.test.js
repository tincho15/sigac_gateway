jest.mock("../../src/repositories/user.repository");
jest.mock("../../src/services/password.service");

const userRepository = require("../../src/repositories/user.repository");
const passwordService = require("../../src/services/password.service");
const userService = require("../../src/services/user.service");
const {
  InvalidCurrentPasswordError,
  UserNotFoundError,
} = require("../../src/errors/user.errors");

describe("user.service", () => {
  beforeEach(() => {
    passwordService.createPassword.mockResolvedValue({ password: "Abc23456", hash: "hash" });
    passwordService.hashPassword.mockResolvedValue("nuevo-hash");
  });

  describe("createUser", () => {
    test("crea el usuario con una contraseña generada que debe cambiar", async () => {
      userRepository.createUser.mockResolvedValue({ id_usuario: 1, email: "a@example.com" });

      const result = await userService.createUser({
        email: "a@example.com",
        nombre: "Ana",
        id_rol: 2,
      });

      expect(userRepository.createUser).toHaveBeenCalledWith({
        email: "a@example.com",
        nombre: "Ana",
        id_rol: 2,
        password: "hash",
        debe_cambiar_password: true,
      });
      expect(result).toEqual({ id_usuario: 1, email: "a@example.com", password: "Abc23456" });
    });
  });

  describe("resetPassword", () => {
    test("guarda el hash de una contraseña nueva y la devuelve en claro", async () => {
      userRepository.updatePasswordByEmail.mockResolvedValue({ id_usuario: 1 });

      const result = await userService.resetPassword({ email: "a@example.com" });

      expect(userRepository.updatePasswordByEmail).toHaveBeenCalledWith("a@example.com", "hash");
      expect(result).toEqual({ id_usuario: 1, password: "Abc23456" });
    });
  });

  describe("changePassword", () => {
    test("si debe cambiarla, no pide la contraseña actual", async () => {
      userRepository.updatePasswordById.mockResolvedValue({ id_usuario: 1 });

      const result = await userService.changePassword({
        id_usuario: 1,
        newPassword: "nueva",
        debe_cambiar_password: true,
      });

      expect(userRepository.findPasswordById).not.toHaveBeenCalled();
      expect(passwordService.hashPassword).toHaveBeenCalledWith("nueva");
      expect(userRepository.updatePasswordById).toHaveBeenCalledWith(1, "nuevo-hash");
      expect(result).toEqual({ id_usuario: 1 });
    });

    test("exige la contraseña actual si no debe cambiarla", async () => {
      await expect(
        userService.changePassword({
          id_usuario: 1,
          newPassword: "nueva",
          debe_cambiar_password: false,
        })
      ).rejects.toThrow(InvalidCurrentPasswordError);
      expect(userRepository.updatePasswordById).not.toHaveBeenCalled();
    });

    test("falla si el usuario no existe", async () => {
      userRepository.findPasswordById.mockResolvedValue(null);

      await expect(
        userService.changePassword({
          id_usuario: 1,
          currentPassword: "actual",
          newPassword: "nueva",
          debe_cambiar_password: false,
        })
      ).rejects.toThrow(UserNotFoundError);
    });

    test("rechaza una contraseña actual incorrecta", async () => {
      userRepository.findPasswordById.mockResolvedValue("hash-actual");
      passwordService.comparePassword.mockResolvedValue(false);

      await expect(
        userService.changePassword({
          id_usuario: 1,
          currentPassword: "mala",
          newPassword: "nueva",
          debe_cambiar_password: false,
        })
      ).rejects.toThrow(InvalidCurrentPasswordError);
      expect(passwordService.comparePassword).toHaveBeenCalledWith("mala", "hash-actual");
      expect(userRepository.updatePasswordById).not.toHaveBeenCalled();
    });

    test("cambia la contraseña si la actual es correcta", async () => {
      userRepository.findPasswordById.mockResolvedValue("hash-actual");
      passwordService.comparePassword.mockResolvedValue(true);
      userRepository.updatePasswordById.mockResolvedValue({ id_usuario: 1 });

      await userService.changePassword({
        id_usuario: 1,
        currentPassword: "actual",
        newPassword: "nueva",
        debe_cambiar_password: false,
      });

      expect(userRepository.updatePasswordById).toHaveBeenCalledWith(1, "nuevo-hash");
    });
  });

  describe("listUsers", () => {
    test("ordena activos primero y por nombre en español, y expone solo el nombre del rol", async () => {
      const usuario = (id_usuario, nombre, activo) => ({
        id_usuario,
        nombre,
        activo,
        email: `${id_usuario}@example.com`,
        password: "hash",
        rol: { id_rol: 2, nombre: "Funcionario" },
      });
      userRepository.findAllUsers.mockResolvedValue([
        usuario(1, "Zoe", true),
        usuario(2, "Álvaro", false),
        usuario(3, "ana", true),
        usuario(4, "Beatriz", true),
        usuario(5, "Ángela", true),
      ]);

      const result = await userService.listUsers();

      expect(result.map((u) => u.nombre)).toEqual(["ana", "Ángela", "Beatriz", "Zoe", "Álvaro"]);
      expect(result[0]).toEqual({
        id_usuario: 3,
        nombre: "ana",
        email: "3@example.com",
        activo: true,
        rol: "Funcionario",
      });
    });
  });

  describe("updateUser", () => {
    test("delega en el repositorio", async () => {
      userRepository.updateUser.mockResolvedValue({ id_usuario: 1, activo: false });

      const result = await userService.updateUser({ id_usuario: 1, updates: { activo: false } });

      expect(userRepository.updateUser).toHaveBeenCalledWith(1, { activo: false });
      expect(result).toEqual({ id_usuario: 1, activo: false });
    });
  });

  describe("getUserMetrics", () => {
    test("falla si el usuario no existe", async () => {
      userRepository.existsById.mockResolvedValue(false);

      await expect(userService.getUserMetrics({ id_usuario: 9 })).rejects.toThrow(
        UserNotFoundError
      );
      expect(userRepository.countSolicitudesAsignadasByEstado).not.toHaveBeenCalled();
    });

    test("cuenta por estado, incluyendo los estados sin solicitudes", async () => {
      const desde = new Date("2026-01-01T03:00:00Z");
      const hastaExclusivo = new Date("2026-02-01T03:00:00Z");
      userRepository.existsById.mockResolvedValue(true);
      userRepository.countSolicitudesAsignadasByEstado.mockResolvedValue({
        estados: [
          { id_estado: 1, nombre: "Pendiente" },
          { id_estado: 2, nombre: "En Proceso" },
          { id_estado: 3, nombre: "Finalizada" },
        ],
        conteos: [
          { id_estado: 1, _count: { _all: 4 } },
          { id_estado: 3, _count: { _all: 2 } },
        ],
      });

      const result = await userService.getUserMetrics({ id_usuario: 1, desde, hastaExclusivo });

      expect(userRepository.countSolicitudesAsignadasByEstado).toHaveBeenCalledWith(1, {
        desde,
        hastaExclusivo,
      });
      expect(result).toEqual({
        total: 6,
        solicitudes: [
          { id_estado: 1, nombre: "Pendiente", cantidad: 4 },
          { id_estado: 2, nombre: "En Proceso", cantidad: 0 },
          { id_estado: 3, nombre: "Finalizada", cantidad: 2 },
        ],
      });
    });
  });
});
