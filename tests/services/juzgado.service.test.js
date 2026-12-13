jest.mock("../../src/config/prisma", () => ({ prisma: true }));
jest.mock("../../src/repositories/expediente.repository");

const prisma = require("../../src/config/prisma");
const expedienteRepository = require("../../src/repositories/expediente.repository");
const juzgadoService = require("../../src/services/juzgado.service");

describe("juzgado.service", () => {
  test("listJuzgados ordena por nombre con los numeros en orden natural", async () => {
    expedienteRepository.findAllJuzgados.mockResolvedValue([
      { id_juzgado: 1, nombre: "Civil 10 T" },
      { id_juzgado: 2, nombre: "Civil 2 T" },
      { id_juzgado: 3, nombre: "Arbitraje" },
    ]);

    const result = await juzgadoService.listJuzgados();

    expect(expedienteRepository.findAllJuzgados).toHaveBeenCalledWith(prisma);
    expect(result.map((juzgado) => juzgado.nombre)).toEqual([
      "Arbitraje",
      "Civil 2 T",
      "Civil 10 T",
    ]);
  });
});
