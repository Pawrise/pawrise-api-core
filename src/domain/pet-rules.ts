/** Règles pures sur le chien et le collier (sans NestJS ni base). */

export const SEXES = ['male', 'female', 'unknown'] as const;
export type Sex = (typeof SEXES)[number];

export const SAMPLE_PHOTOS = ['sample_1', 'sample_2', 'sample_3', 'sample_4'] as const;
export type SamplePhoto = (typeof SAMPLE_PHOTOS)[number];

export function isSamplePhoto(value: unknown): value is SamplePhoto {
  return typeof value === 'string' && (SAMPLE_PHOTOS as readonly string[]).includes(value);
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Convertit `YYYY-MM-DD` en date UTC à minuit ; `null` si la date n'existe pas (2023-02-30). */
export function parseCalendarDate(value: string): Date | null {
  const m = DATE.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
    ? date
    : null;
}

export function formatCalendarDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Code d'erreur d'une date de naissance (`INVALID_DATE`, `BIRTH_DATE_IN_FUTURE`) ou `null` si elle est valide. */
export function birthDateProblem(value: unknown, now: Date): string | null {
  if (typeof value !== 'string') return 'INVALID_DATE';
  const date = parseCalendarDate(value);
  if (!date) return 'INVALID_DATE';
  // Comparaison en jours calendaires : « aujourd'hui » est accepté quel que soit le fuseau du téléphone (UTC+14 au plus).
  const latest = formatCalendarDate(new Date(now.getTime() + 14 * 3600_000));
  return value > latest ? 'BIRTH_DATE_IN_FUTURE' : null;
}

/** Âge en années, à 0,1 près (RG7 : calculé, jamais stocké). */
export function ageInYears(birthDate: Date, now: Date): number {
  const years = (now.getTime() - birthDate.getTime()) / (365.25 * 24 * 3600_000);
  return Math.max(0, Math.round(years * 10) / 10);
}

/** Code collier saisi ou scanné : majuscules, sans espaces (D9). */
export function normalizeCollarCode(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, '');
}

/** Format imprimé sous le collier : `PW-` + 6 caractères (US-12). */
export function isValidCollarCode(code: string): boolean {
  return /^PW-[A-Z0-9]{6}$/.test(code);
}

/** Recherche sans casse ni accents (`GET /breeds?q=`). */
export function searchKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}
