// Fuso fixo do produto: America/Sao_Paulo, que usa -03:00 o ano todo (sem horário de verão desde 2019).
const OFFSET = "-03:00";
const OFFSET_MS = -3 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, "0");

/** Partes de data e hora no fuso do produto. */
function localParts(date: Date) {
  const shifted = new Date(date.getTime() + OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: pad(shifted.getUTCMonth() + 1),
    day: pad(shifted.getUTCDate()),
    hour: pad(shifted.getUTCHours()),
    minute: pad(shifted.getUTCMinutes()),
    second: pad(shifted.getUTCSeconds()),
  };
}

/**
 * Converte o valor de um <input type="datetime-local"> ("2026-12-05T21:00") em Date,
 * interpretando no fuso do produto. Devolve null para formato ou data inválidos.
 */
export function parseLocalDateTime(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s = "00"] = match;
  const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${OFFSET}`);
  if (Number.isNaN(date.getTime())) return null;
  // Rejeita datas que o Date "normalizaria" (ex.: 2026-02-30).
  const p = localParts(date);
  if (`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` !== `${y}-${mo}-${d}T${h}:${mi}`) return null;
  return date;
}

/** ISO 8601 com o offset do produto, ex.: "2026-12-05T21:00:00-03:00". */
export function toIsoWithOffset(date: Date): string {
  const p = localParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${OFFSET}`;
}

/** Valor para preencher um <input type="datetime-local">, ex.: "2026-12-05T21:00". */
export function toLocalInputValue(date: Date): string {
  const p = localParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
