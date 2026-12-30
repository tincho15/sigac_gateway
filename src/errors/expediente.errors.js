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

// Los cambios pedidos dejarian un expediente con datos invalidos
class ExpedienteInvalidoError extends Error {
  constructor(message) {
    super(message);
    this.name = "ExpedienteInvalidoError";
  }
}

// El usuario no es administrador y no tiene asignada una solicitud abierta con el expediente
class ExpedienteAccessDeniedError extends Error {
  constructor() {
    super("No tenés permisos para modificar este expediente");
    this.name = "ExpedienteAccessDeniedError";
  }
}

module.exports = {
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
  ExpedienteInvalidoError,
  ExpedienteAccessDeniedError,
};
