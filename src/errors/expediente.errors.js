// Errores de expedientes y juzgados: los comparten solicitudes y transferencias

class JuzgadoNotFoundError extends Error {
  constructor(ids) {
    super(`No existen los juzgados indicados: ${ids.join(", ")}`);
    this.name = "JuzgadoNotFoundError";
  }
}

class ExpedienteNotFoundError extends Error {
  constructor(ids) {
    super(`No existen los expedientes indicados: ${ids.join(", ")}`);
    this.name = "ExpedienteNotFoundError";
  }
}

// Los datos enviados contradicen un expediente ya registrado
class ExpedienteInconsistenteError extends Error {
  constructor(message) {
    super(message);
    this.name = "ExpedienteInconsistenteError";
  }
}

module.exports = {
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
};
