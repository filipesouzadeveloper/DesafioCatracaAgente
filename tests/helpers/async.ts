// Sincronização explícita para testes concorrentes e do worker (sem `sleep` curto como mecanismo).

/** Sinal explícito: `reached` resolve quando `signal()` é chamado. */
export function createSignal() {
  let signal!: () => void;
  const reached = new Promise<void>((resolve) => {
    signal = resolve;
  });
  return { signal, reached };
}

/**
 * Espera até `condition()` devolver um valor verdadeiro (polling da condição observada).
 * Devolve esse valor; falha com mensagem clara se o prazo estourar.
 */
export async function waitFor<T>(
  condition: () => T | Promise<T>,
  { timeoutMs = 10_000, intervalMs = 25, message }: { timeoutMs?: number; intervalMs?: number; message?: string } = {},
): Promise<NonNullable<T>> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  for (;;) {
    try {
      const value = await condition();
      if (value) return value as NonNullable<T>;
    } catch (err) {
      lastError = err;
    }
    if (Date.now() >= deadline) {
      const detail = lastError instanceof Error ? ` (último erro: ${lastError.message})` : "";
      throw new Error(`waitFor: condição não atendida em ${timeoutMs} ms${message ? `: ${message}` : ""}${detail}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
