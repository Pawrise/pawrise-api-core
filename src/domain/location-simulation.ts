/**
 * Position simulée du collier (E2, en attendant TimescaleDB / DATA-INGESTION, D10), sur le modèle de la santé
 * simulée : déterministe, dérivée de l'état en base.
 * - Chien sorti d'une zone (alerte `zone_exit` non acquittée) : à l'est de la zone, juste hors du cercle.
 * - Sinon : près du centre de sa première zone (la maison), ou d'un point par défaut sans zone.
 */

export interface Point {
  latitude: number;
  longitude: number;
}

export interface ZoneCircle extends Point {
  radiusM: number;
}

export interface TrailPoint extends Point {
  recordedAt: string;
}

/** Centre de Paris : position par défaut d'un chien sans zone. */
export const DEFAULT_POINT: Point = { latitude: 48.856613, longitude: 2.352222 };
/** Distance au-delà du cercle quand le chien en est sorti (maquette : 78 unités ≈ 78 m). */
export const OUTSIDE_MARGIN_M = 80;
/** Écart entre deux points du trajet simulé. */
export const TRAIL_STEP_S = 30;

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Point décalé de `northM` mètres vers le nord et `eastM` vers l'est (approximation locale, < 2 km). */
export function offset(from: Point, northM: number, eastM: number): Point {
  const latitude = from.latitude + toDeg(northM / EARTH_RADIUS_M);
  const longitude = from.longitude + toDeg(eastM / (EARTH_RADIUS_M * Math.cos(toRad(from.latitude))));
  return { latitude: round6(latitude), longitude: round6(longitude) };
}

/** Distance en mètres (haversine). */
export function distanceM(a: Point, b: Point): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function isInside(point: Point, zone: ZoneCircle): boolean {
  return distanceM(point, zone) <= zone.radiusM;
}

/** Position actuelle : hors de `escapedFrom` s'il y en a une, sinon près du centre de `home`. */
export function simulatedPosition(home: ZoneCircle | null, escapedFrom: ZoneCircle | null): Point {
  if (escapedFrom) return offset(escapedFrom, 0, escapedFrom.radiusM + OUTSIDE_MARGIN_M);
  if (home) return offset(home, 6, -4);
  return DEFAULT_POINT;
}

/**
 * Trajet récent, du plus ancien au plus récent, se terminant sur la position actuelle.
 * Sortie de zone : ligne droite du centre de la zone vers la position. Sinon : petite boucle autour.
 */
export function simulatedTrail(
  current: Point,
  escapedFrom: ZoneCircle | null,
  limit: number,
  now: Date,
): TrailPoint[] {
  const end = Math.floor(now.getTime() / 1000) * 1000;
  return Array.from({ length: limit }, (_, i) => {
    const t = limit === 1 ? 1 : i / (limit - 1);
    const point = escapedFrom
      ? {
          latitude: round6(escapedFrom.latitude + (current.latitude - escapedFrom.latitude) * t),
          longitude: round6(escapedFrom.longitude + (current.longitude - escapedFrom.longitude) * t),
        }
      : offset(current, 25 * Math.sin(t * Math.PI * 2) * (1 - t), 35 * Math.cos(t * Math.PI) * (1 - t));
    return { ...point, recordedAt: isoSeconds(new Date(end - (limit - 1 - i) * TRAIL_STEP_S * 1000)) };
  });
}

export function isoSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
