/** Erro de domínio com um código estável, usado para mapear mensagens e respostas HTTP. */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class EventNotFoundError extends DomainError {
  constructor(eventId: string) {
    super("event_not_found", `Evento não encontrado: ${eventId}`);
  }
}

/** Erro de validação com a primeira mensagem por campo (ex.: { email: "Informe um e-mail válido" }). */
export class ValidationError extends DomainError {
  constructor(public readonly fields: Record<string, string>) {
    super("validation", Object.values(fields)[0] ?? "Dados inválidos");
  }
}

export class InvalidCredentialsError extends DomainError {
  constructor() {
    super("credenciais", "E-mail ou senha inválidos");
  }
}

export class EmailInUseError extends DomainError {
  constructor() {
    super("email_em_uso", "E-mail já cadastrado");
  }
}
