import { randomBytes } from 'crypto';

export function slugify(input: string): string {
  const normalized = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);

  return normalized || 'item';
}

export function uniqueSlug(input: string): string {
  const base = slugify(input);
  const suffix = randomBytes(3).toString('hex');
  return `${base}-${suffix}`;
}
