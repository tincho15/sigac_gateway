
class TipoSolicitudNotFoundError extends Error {
  constructor() {
    super("El tipo de solicitud indicado no existe");
    this.name = "TipoSolicitudNotFoundError";
  }
}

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

// Falta un catalogo precargado (ejecutar npm run db:seed)
class EstadoNotFoundError extends Error {
  constructor(nombre) {
    super(`No existe el estado ${nombre}`);
    this.name = "EstadoNotFoundError";
  }
}

class SolicitudNotFoundError extends Error {
  constructor() {
    super("La solicitud indicada no existe");
    this.name = "SolicitudNotFoundError";
  }
}

// El usuario no es administrador y la solicitud no esta asignada a el
class SolicitudNoAsignadaError extends Error {
  constructor() {
    super("No tenés permisos para modificar esta solicitud");
    this.name = "SolicitudNoAsignadaError";
  }
}

// El usuario no tiene permisos para consultar el detalle de la solicitud
class SolicitudAccessDeniedError extends Error {
  constructor() {
    super("No tenés permisos para ver esta solicitud");
    this.name = "SolicitudAccessDeniedError";
  }
}

class EstadoInvalidoError extends Error {
  constructor() {
    super("El estado indicado no existe");
    this.name = "EstadoInvalidoError";
  }
}

module.exports = {
  TipoSolicitudNotFoundError,
  JuzgadoNotFoundError,
  ExpedienteNotFoundError,
  ExpedienteInconsistenteError,
  EstadoNotFoundError,
  SolicitudNotFoundError,
  SolicitudNoAsignadaError,
  SolicitudAccessDeniedError,
  EstadoInvalidoError,
};
