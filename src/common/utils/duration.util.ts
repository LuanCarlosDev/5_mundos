const UNIT_TO_MS: Record<string, number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

export function parseDurationToMs(input: string): number {
  const match = /^(\d+)([smhd])$/i.exec(input.trim());
  if (!match) {
    throw new Error(`Duração inválida: "${input}". Use formatos como 15m, 7d, 3600s.`);
  }
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  return amount * UNIT_TO_MS[unit];
}

export function parseDurationToSeconds(input: string): number {
  return Math.floor(parseDurationToMs(input) / 1000);
}
