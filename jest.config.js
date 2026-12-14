/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "node",
  // src tambien es root para que el coverage incluya los archivos que ningun test carga
  roots: ["<rootDir>/src", "<rootDir>/tests"],
  testMatch: ["<rootDir>/tests/**/*.test.js"],
  // Cada test arranca con los mocks limpios
  resetMocks: true,
  restoreMocks: true,

  // Se mide todo src, aunque un archivo no tenga tests: asi el codigo nuevo sin
  // tests cuenta como no cubierto en el chequeo de coverage del PR
  collectCoverageFrom: ["src/**/*.js", "!src/server.js"],
  coverageDirectory: "coverage",
  // cobertura: lo usa diff-cover en CI. lcov: reporte HTML local (coverage/lcov-report)
  coverageReporters: ["text-summary", "text", "lcov", "cobertura"],
  // Los servicios (logica de negocio), los repositorios (acceso a la base) y los
  // validators (validacion de la entrada) deben mantenerse cubiertos
  coverageThreshold: Object.fromEntries(
    ["./src/services/", "./src/repositories/", "./src/validators/"].map((dir) => [
      dir,
      { statements: 80, branches: 80, functions: 80, lines: 80 },
    ])
  ),
};
