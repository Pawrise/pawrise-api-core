/**
 * Données de santé simulées d'un chien, en attendant les vraies mesures (TimescaleDB, D10) et le score
 * de l'IA-ENGINE (I5). Valeurs, séries et textes repris de la maquette, à l'identique des apps :
 * iOS `Data/HealthRepository.swift` et Android `feature/home/.../HealthRepository.kt`
 * (eux-mêmes tirés de pawrise-figma/src/data/health.ts). Deux scénarios : `normal` et `anomaly`.
 *
 * Une seule source pour tout ce qui est dérivé : tableau de bord, détail des indicateurs (`/v1`) et
 * résumé de télémétrie + alertes du chatbot (`/internal`) lisent le même objet, donc le même chien
 * dans le même scénario donne les mêmes chiffres partout.
 *
 * Mise en forme pour le contrat :
 * - `hourly` : 24 valeurs, indice = heure UTC du jour (série `today`) ; `null` = pas de mesure.
 * - `daily` : 30 valeurs journalières, la dernière = aujourd'hui = valeur affichée (`current`).
 *   Les 7 derniers jours viennent de la série « 7 jours » du scénario (sa dernière valeur est remplacée
 *   par `current`) ; les 23 précédents sont les habitudes du chien, la série « 30 jours » du scénario
 *   normal, dans les deux scénarios : l'anomalie est récente. Sans cela, la série « 30 jours » de
 *   l'anomalie (dérive vers le bas) donnerait une baseline d'activité de 74 min, plus basse que la
 *   semaine, alors que la maquette dit « contre 95 min en moyenne ».
 * - Sommeil en minutes (convention 8 : `sleepMin`), la maquette l'exprime en heures.
 */

export const SCENARIOS = ['normal', 'anomaly'] as const;
export type Scenario = (typeof SCENARIOS)[number];

export type HealthState = 'good' | 'watch' | 'alert';

export const INDICATORS = ['heart_rate', 'atrial_fibrillation', 'activity', 'sleep', 'temperature'] as const;
export type IndicatorCode = (typeof INDICATORS)[number];

export const PERIODS = ['today', '7d', '30d'] as const;
export type Period = (typeof PERIODS)[number];

export type Unit = 'bpm' | 'count' | 'min' | 'celsius';

export interface SimulatedIndicator {
  code: IndicatorCode;
  unit: Unit;
  state: HealthState;
  current: number;
  message: string;
  detail: string;
  normalRange: { min: number; max: number } | null;
  hourly: (number | null)[];
  daily: number[];
}

export interface SimulatedHealth {
  scenario: Scenario;
  score: number;
  state: HealthState;
  summary: string;
  indicators: Record<IndicatorCode, SimulatedIndicator>;
}

/** Même seuil que les apps (`HealthState.forScore`). */
export function stateForScore(score: number): HealthState {
  return score >= 80 ? 'good' : score >= 55 ? 'watch' : 'alert';
}

export function simulateHealth(name: string, scenario: Scenario): SimulatedHealth {
  const anomaly = scenario === 'anomaly';
  const score = anomaly ? 64 : 87;
  return {
    scenario,
    score,
    state: stateForScore(score),
    summary: anomaly
      ? "Des indicateurs méritent votre attention aujourd'hui."
      : 'Tout semble normal. Rien à signaler pour le moment.',
    indicators: {
      heart_rate: heart(name, anomaly),
      atrial_fibrillation: afib(name, anomaly),
      activity: activity(name, anomaly),
      sleep: sleep(name, anomaly),
      temperature: temperature(name, anomaly),
    },
  };
}

// — Indicateurs —

function heart(name: string, anomaly: boolean): SimulatedIndicator {
  const current = anomaly ? 128 : 78;
  return {
    code: 'heart_rate',
    unit: 'bpm',
    state: anomaly ? 'watch' : 'good',
    current,
    message: anomaly
      ? `Le rythme cardiaque de ${name} est inhabituellement élevé depuis 45 minutes.`
      : `Le rythme cardiaque de ${name} est dans ses valeurs habituelles.`,
    detail: `Moyenne de ${current} bpm sur la journée, avec des variations normales pendant le repos et l'activité.`,
    normalRange: { min: 60, max: 100 },
    hourly: anomaly
      ? hourly(6, 1, [76, 78, 74, 80, 79, 77, 82, 81, 79, 84, 88, 96, 108, 118, 124, 128, 127, 126])
      : hourly(6, 1, wave(78, 9, 18, 2)),
    daily: anomaly
      ? daily(wave(78, 6, 30, 1), [77, 79, 78, 80, 82, 90, 112], current)
      : daily(wave(78, 6, 30, 1), wave(78, 5, 7, 3), current),
  };
}

function afib(name: string, anomaly: boolean): SimulatedIndicator {
  // 0 = battement régulier, 1 = intervalle irrégulier détecté (nombre d'épisodes dans l'heure).
  const irregular = [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0];
  const today = anomaly ? irregular : zeros(24);
  const current = sum(today);
  return {
    code: 'atrial_fibrillation',
    unit: 'count',
    state: anomaly ? 'alert' : 'good',
    current,
    message: anomaly
      ? `Des battements irréguliers ont été détectés chez ${name}.`
      : `Aucun signe de rythme irrégulier détecté chez ${name}.`,
    detail: anomaly
      ? 'Plusieurs intervalles irréguliers repérés sur la dernière heure. À faire vérifier par un vétérinaire.'
      : 'Le collier analyse le rythme en continu. Les intervalles entre battements sont réguliers.',
    normalRange: null,
    hourly: hourly(0, 1, today),
    daily: daily(zeros(30), anomaly ? [0, 0, 0, 0, 1, 0, 1] : zeros(7), current),
  };
}

function activity(name: string, anomaly: boolean): SimulatedIndicator {
  const current = anomaly ? 31 : 94;
  return {
    code: 'activity',
    unit: 'min',
    state: anomaly ? 'watch' : 'good',
    current,
    message: anomaly
      ? `${name} bouge nettement moins que d'habitude aujourd'hui.`
      : `${name} a bougé autant que d'habitude aujourd'hui.`,
    detail: anomaly
      ? 'Seulement 31 minutes actives, contre 95 min en moyenne. À surveiller.'
      : '94 minutes actives, réparties sur ses trois promenades.',
    normalRange: null,
    hourly: anomaly
      ? hourly(6, 1.5, [2, 6, 4, 3, 2, 5, 3, 1, 1, 2, 1, 1])
      : hourly(6, 1.5, [4, 22, 12, 8, 6, 18, 10, 6, 4, 14, 20, 8]),
    daily: anomaly
      ? daily(wave(95, 20, 30, 5), [92, 98, 88, 96, 90, 70, 31], current)
      : daily(wave(95, 20, 30, 5), [88, 102, 76, 94, 110, 130, 96], current),
  };
}

function sleep(name: string, anomaly: boolean): SimulatedIndicator {
  const hours = anomaly ? 7 : 11;
  const current = hours * 60;
  const toMin = (values: number[]) => values.map((h) => Math.round(h * 60));
  // La maquette montre, pour « Aujourd'hui », la répartition des phases de la nuit (profond / léger / éveillé),
  // pas une courbe. Le contrat veut 24 points horaires : minutes de sommeil par heure, dont la somme = `current`.
  const night = anomaly
    ? { 0: 55, 1: 40, 2: 60, 3: 45, 4: 60, 5: 50, 6: 40, 22: 10, 23: 60 }
    : { 0: 60, 1: 60, 2: 60, 3: 60, 4: 60, 5: 60, 6: 60, 7: 60, 21: 60, 22: 60, 23: 60 };
  return {
    code: 'sleep',
    unit: 'min',
    state: anomaly ? 'watch' : 'good',
    current,
    message: anomaly ? `Le sommeil de ${name} a été agité cette nuit.` : `${name} a bien dormi cette nuit.`,
    detail: anomaly
      ? '7 h · agité, dont 6 h de sommeil profond. Peu de réveils.'
      : '11 h de sommeil, dont 6 h de sommeil profond. Peu de réveils.',
    normalRange: null,
    hourly: range(24).map((h) => (night as Record<number, number>)[h] ?? 0),
    daily: daily(
      toMin(wave(11, 1, 30, 2)),
      toMin(anomaly ? [11, 10, 11, 10, 9, 8, 7] : [11, 10, 12, 11, 10, 11, 11]),
      current,
    ),
  };
}

function temperature(name: string, anomaly: boolean): SimulatedIndicator {
  const tenth = (values: number[]) => values.map((v) => v / 10);
  const current = anomaly ? 39.8 : 38.5;
  return {
    code: 'temperature',
    unit: 'celsius',
    state: anomaly ? 'alert' : 'good',
    current,
    message: anomaly
      ? `La température de ${name} est plus élevée que la normale.`
      : `La température de ${name} est normale.`,
    detail: `Stable autour de ${frenchNumber(current)} °C sur la journée.`,
    normalRange: { min: 38, max: 39.2 },
    hourly: anomaly
      ? hourly(6, 1.5, tenth([385, 386, 387, 388, 389, 391, 393, 395, 396, 397, 398, 398]))
      : hourly(6, 1.5, tenth([385, 384, 386, 385, 387, 386, 385, 384, 386, 385, 387, 386])),
    daily: anomaly
      ? daily(tenth(wave(385, 3, 30, 1)), tenth([385, 386, 385, 387, 388, 391, 398]), current)
      : daily(tenth(wave(385, 3, 30, 1)), tenth([385, 386, 384, 385, 387, 386, 385]), current),
  };
}

// — Séries du contrat —

export interface SeriesPoint {
  at: string;
  value: number | null;
}

/** `today` = 24 points horaires, `7d` = 7 points journaliers, `30d` = 30 ; début de l'heure ou du jour (UTC). */
export function seriesFor(indicator: SimulatedIndicator, period: Period, now: Date): SeriesPoint[] {
  const values = period === 'today' ? indicator.hourly : indicator.daily.slice(30 - pointCount(period));
  return timestamps(period, now).map((at, i) => ({ at, value: values[i] }));
}

/** Série sans aucune mesure (chien sans collier) : les mêmes instants, toutes les valeurs à `null`. */
export function emptySeries(period: Period, now: Date): SeriesPoint[] {
  return timestamps(period, now).map((at) => ({ at, value: null }));
}

function pointCount(period: Period): number {
  return period === 'today' ? 24 : period === '7d' ? 7 : 30;
}

function timestamps(period: Period, now: Date): string[] {
  const day0 = startOfUtcDay(now);
  const step = period === 'today' ? 3600_000 : 24 * 3600_000;
  const count = pointCount(period);
  const first = period === 'today' ? day0 : day0 - (count - 1) * step;
  return range(count).map((i) => iso(first + i * step));
}

// — Télémétrie et alertes pour le chatbot (modèles pydantic de pawrise-assistant) —

export interface TelemetrySummary {
  periodDays: number;
  activityDeltaPct: number;
  sleepDeltaPct: number;
  restingHrBpm: number;
  nightHrPeakBpm: number;
  baselineReady: boolean;
}

/** Jours récents comparés à la baseline : les jours 7 à 29 avant aujourd'hui (même découpage que le faux Core API). */
export const BASELINE_FROM_DAY = 7;
export const MAX_TELEMETRY_DAYS = 7;

export function telemetrySummary(health: SimulatedHealth, periodDays: number): TelemetrySummary {
  const p = Math.max(1, Math.min(Math.trunc(periodDays), MAX_TELEMETRY_DAYS));
  const { activity: act, sleep: slp, heart_rate: hr } = health.indicators;
  const recent = range(p);
  const baseline = range(30 - BASELINE_FROM_DAY).map((i) => i + BASELINE_FROM_DAY);
  const delta = (ind: SimulatedIndicator) =>
    round1((mean(recent.map((i) => daysAgo(ind, i))) / mean(baseline.map((i) => daysAgo(ind, i))) - 1) * 100);
  return {
    periodDays: p,
    activityDeltaPct: delta(act),
    sleepDeltaPct: delta(slp),
    restingHrBpm: Math.round(mean(recent.map((i) => daysAgo(hr, i)))),
    nightHrPeakBpm: Math.max(...recent.map((i) => nightHeartRatePeak(hr, i))),
    baselineReady: baseline.length >= 7,
  };
}

/**
 * Pic nocturne de fréquence cardiaque, `i` jours avant aujourd'hui. Aujourd'hui : maximum de la courbe horaire
 * affichée sur les heures de nuit (22 h – 7 h) ; avant : moyenne du jour + 12 bpm (pas de courbe horaire).
 */
export function nightHeartRatePeak(heartRate: SimulatedIndicator, i: number): number {
  if (i === 0) {
    const night = [0, 1, 2, 3, 4, 5, 6, 22, 23]
      .map((h) => heartRate.hourly[h])
      .filter((v): v is number => v !== null);
    if (night.length > 0) return Math.max(...night);
  }
  return Math.round(daysAgo(heartRate, i)) + 12;
}

export type AlertKind = 'activity_drop' | 'night_heart_rate' | 'geofence_exit' | 'other';
export type AlertLevel = 'info' | 'vigilance' | 'action';

export interface SimulatedAlert {
  key: string;
  kind: AlertKind;
  level: AlertLevel;
  daysAgo: number;
  summary: string;
}

/** Alertes du jour, déduites des indicateurs qui ne sont pas « Tout va bien » (scénario `anomaly`). */
export function alertsFor(health: SimulatedHealth): SimulatedAlert[] {
  const {
    activity: act,
    heart_rate: hr,
    atrial_fibrillation: af,
    temperature: temp,
    sleep: slp,
  } = health.indicators;
  const alerts: SimulatedAlert[] = [];
  if (af.state !== 'good') {
    alerts.push({
      key: 'afib',
      kind: 'other',
      level: 'action',
      daysAgo: 0,
      summary: `battements irréguliers détectés (${af.current} épisodes aujourd'hui), à faire vérifier par un vétérinaire`,
    });
  }
  if (act.state !== 'good') {
    const baseline = mean(range(30 - BASELINE_FROM_DAY).map((i) => daysAgo(act, i + BASELINE_FROM_DAY)));
    const drop = Math.round((1 - act.current / baseline) * 100);
    alerts.push({
      key: 'activity',
      kind: 'activity_drop',
      level: 'vigilance',
      daysAgo: 0,
      summary: `activité -${drop} % par rapport à la baseline (${act.current} min actives aujourd'hui contre ${Math.round(baseline)} min en moyenne)`,
    });
  }
  if (hr.state !== 'good') {
    alerts.push({
      key: 'heart',
      kind: 'other',
      level: 'vigilance',
      daysAgo: 0,
      summary: `rythme cardiaque élevé (${hr.current} bpm) depuis 45 minutes, plage habituelle 60–100 bpm`,
    });
  }
  if (temp.state !== 'good') {
    alerts.push({
      key: 'temperature',
      kind: 'other',
      level: 'vigilance',
      daysAgo: 0,
      summary: `température élevée (${frenchNumber(temp.current)} °C), plage habituelle 38–39,2 °C`,
    });
  }
  if (slp.state !== 'good') {
    alerts.push({
      key: 'sleep',
      kind: 'other',
      level: 'info',
      daysAgo: 0,
      summary: `sommeil agité cette nuit (${Math.round(slp.current / 60)} h)`,
    });
  }
  return alerts;
}

// — Générateurs repris des apps —

/** Arrondi de Swift (`rounded()`) : au plus proche, demi-valeurs loin de zéro. */
export function roundHalfAway(value: number): number {
  return Math.sign(value) * Math.floor(Math.abs(value) + 0.5);
}

/** Même générateur que le prototype, pour des courbes crédibles et reproductibles. */
export function wave(base: number, amplitude: number, count: number, seed: number, drift = 0): number[] {
  return range(count).map((i) =>
    roundHalfAway(
      base +
        Math.sin((i + seed) * 0.7) * amplitude +
        Math.cos((i + seed) * 0.31) * amplitude * 0.5 +
        drift * i,
    ),
  );
}

/** Place des valeurs prises toutes les `step` heures à partir de `fromHour` dans 24 cases horaires. */
function hourly(fromHour: number, step: number, values: number[]): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: 24 }, () => null);
  values.forEach((value, i) => {
    out[Math.floor(fromHour + i * step) % 24] = value;
  });
  return out;
}

function daily(month: number[], week: number[], current: number): number[] {
  return [...month.slice(0, 23), ...week.slice(0, 6), current];
}

function daysAgo(indicator: SimulatedIndicator, i: number): number {
  return indicator.daily[29 - i];
}

function startOfUtcDay(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

function iso(ms: number): string {
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

function frenchNumber(value: number): string {
  return String(value).replace('.', ',');
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const zeros = (n: number) => range(n).map(() => 0);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]) => sum(values) / values.length;
const round1 = (v: number) => Math.round(v * 10) / 10;

// — État du collier —

/**
 * Batterie et connexion simulées du collier associé (en vrai : dernière mesure de TimescaleDB, D10).
 * Mêmes valeurs que les apps : 100 %, connecté, dernière mesure à l'instant.
 */
export function simulatedCollarStatus(now: Date): {
  batteryPct: number;
  connected: boolean;
  lastSeenAt: string;
} {
  return { batteryPct: 100, connected: true, lastSeenAt: iso(Math.floor(now.getTime() / 1000) * 1000) };
}
