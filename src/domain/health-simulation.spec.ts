import {
  alertsFor,
  emptySeries,
  INDICATORS,
  nightHeartRatePeak,
  roundHalfAway,
  seriesFor,
  simulateHealth,
  stateForScore,
  telemetrySummary,
  wave,
} from './health-simulation';

const NOW = new Date('2026-11-13T10:42:17Z');

describe('simulation santé (valeurs de la maquette)', () => {
  it('reprend le générateur des apps (arrondi de Swift, demi-valeurs loin de zéro)', () => {
    expect(wave(78, 9, 18, 2)).toEqual([
      91, 88, 82, 75, 69, 67, 69, 74, 79, 83, 82, 78, 73, 70, 70, 75, 82, 88,
    ]);
    expect(roundHalfAway(2.5)).toBe(3);
    expect(roundHalfAway(-2.5)).toBe(-3);
  });

  it('scénario normal : score 87, valeurs et textes de la maquette avec le nom du chien', () => {
    const sim = simulateHealth('Nala', 'normal');
    expect(sim).toMatchObject({
      score: 87,
      state: 'good',
      summary: 'Tout semble normal. Rien à signaler pour le moment.',
    });
    const i = sim.indicators;
    expect([
      i.heart_rate.current,
      i.atrial_fibrillation.current,
      i.activity.current,
      i.sleep.current,
      i.temperature.current,
    ]).toEqual([78, 0, 94, 660, 38.5]);
    expect(INDICATORS.every((c) => i[c].state === 'good')).toBe(true);
    expect(i.heart_rate.message).toBe('Le rythme cardiaque de Nala est dans ses valeurs habituelles.');
    expect(i.temperature.detail).toBe('Stable autour de 38,5 °C sur la journée.');
  });

  it('scénario anomalie : score 64 (À surveiller), états de la maquette', () => {
    const sim = simulateHealth('Rex', 'anomaly');
    expect(sim).toMatchObject({
      score: 64,
      state: 'watch',
      summary: "Des indicateurs méritent votre attention aujourd'hui.",
    });
    const i = sim.indicators;
    expect([
      i.heart_rate.current,
      i.atrial_fibrillation.current,
      i.activity.current,
      i.sleep.current,
      i.temperature.current,
    ]).toEqual([128, 7, 31, 420, 39.8]);
    expect([
      i.heart_rate.state,
      i.atrial_fibrillation.state,
      i.activity.state,
      i.sleep.state,
      i.temperature.state,
    ]).toEqual(['watch', 'alert', 'watch', 'watch', 'alert']);
    expect(i.activity.detail).toBe('Seulement 31 minutes actives, contre 95 min en moyenne. À surveiller.');
    expect(i.atrial_fibrillation.message).toBe('Des battements irréguliers ont été détectés chez Rex.');
  });

  it('même seuil de score que les apps', () => {
    expect([stateForScore(80), stateForScore(79), stateForScore(55), stateForScore(54)]).toEqual([
      'good',
      'watch',
      'watch',
      'alert',
    ]);
  });

  it.each(['normal', 'anomaly'] as const)(
    '%s : la dernière valeur journalière est la valeur affichée',
    (scenario) => {
      const sim = simulateHealth('Nala', scenario);
      for (const code of INDICATORS) {
        const ind = sim.indicators[code];
        expect(ind.daily).toHaveLength(30);
        expect(ind.hourly).toHaveLength(24);
        expect(ind.daily[29]).toBe(ind.current);
      }
      // Sommeil : la courbe horaire du jour totalise la durée affichée.
      const sleep = sim.indicators.sleep;
      expect(sleep.hourly.reduce<number>((a, b) => a + (b ?? 0), 0)).toBe(sleep.current);
    },
  );

  it('séries du contrat : 24 points horaires, 7 et 30 points journaliers, en UTC', () => {
    const heart = simulateHealth('Nala', 'anomaly').indicators.heart_rate;
    const today = seriesFor(heart, 'today', NOW);
    expect(today).toHaveLength(24);
    expect(today[0]).toEqual({ at: '2026-11-13T00:00:00Z', value: null });
    expect(today[6]).toEqual({ at: '2026-11-13T06:00:00Z', value: 76 });
    expect(today[21].value).toBe(128);

    const week = seriesFor(heart, '7d', NOW);
    expect(week.map((p) => p.value)).toEqual([77, 79, 78, 80, 82, 90, 128]);
    expect(week[0].at).toBe('2026-11-07T00:00:00Z');
    expect(week[6].at).toBe('2026-11-13T00:00:00Z');

    const month = seriesFor(heart, '30d', NOW);
    expect(month).toHaveLength(30);
    expect(month[0].at).toBe('2026-10-15T00:00:00Z');
    expect(emptySeries('7d', NOW).every((p) => p.value === null)).toBe(true);
  });

  it('activité et température : valeurs prises toutes les 1 h 30 rangées dans leur heure', () => {
    const activity = simulateHealth('Nala', 'normal').indicators.activity;
    expect(activity.hourly.slice(6, 11)).toEqual([4, 22, null, 12, 8]);
  });
});

describe('télémétrie et alertes du chatbot', () => {
  it('normal : activité et sommeil proches de la baseline, aucune alerte', () => {
    const sim = simulateHealth('Nala', 'normal');
    const t = telemetrySummary(sim, 7);
    expect(t).toMatchObject({ periodDays: 7, restingHrBpm: 77, baselineReady: true });
    expect(Math.abs(t.activityDeltaPct)).toBeLessThan(10);
    expect(Math.abs(t.sleepDeltaPct)).toBeLessThan(10);
    expect(alertsFor(sim)).toEqual([]);
  });

  it("anomalie : baisse d'activité et de sommeil, fréquence cardiaque en hausse", () => {
    const sim = simulateHealth('Nala', 'anomaly');
    const week = telemetrySummary(sim, 7);
    expect(week.activityDeltaPct).toBeLessThan(-10);
    expect(week.sleepDeltaPct).toBeLessThan(-10);
    const today = telemetrySummary(sim, 1);
    // Aujourd'hui : exactement ce qu'affiche l'app (128 bpm ; 31 min contre ~95 min habituelles).
    expect(today.restingHrBpm).toBe(128);
    expect(today.activityDeltaPct).toBeLessThan(-60);
    expect(today.nightHrPeakBpm).toBe(127);
  });

  it('période bornée à 1–7 jours, comme le faux Core API', () => {
    const sim = simulateHealth('Nala', 'normal');
    expect(telemetrySummary(sim, 30).periodDays).toBe(7);
    expect(telemetrySummary(sim, 0).periodDays).toBe(1);
  });

  it('pic nocturne : heures de nuit de la courbe du jour, sinon moyenne du jour + 12', () => {
    const heart = simulateHealth('Nala', 'anomaly').indicators.heart_rate;
    expect(nightHeartRatePeak(heart, 0)).toBe(127);
    expect(nightHeartRatePeak(heart, 1)).toBe(90 + 12);
  });

  it('anomalie : une alerte par indicateur hors norme, la plus grave en premier', () => {
    const alerts = alertsFor(simulateHealth('Nala', 'anomaly'));
    expect(alerts.map((a) => [a.kind, a.level])).toEqual([
      ['other', 'action'],
      ['activity_drop', 'vigilance'],
      ['other', 'vigilance'],
      ['other', 'vigilance'],
      ['other', 'info'],
    ]);
    expect(alerts.every((a) => a.daysAgo === 0)).toBe(true);
    expect(alerts[1].summary).toMatch(/^activité -\d+ % par rapport à la baseline \(31 min actives/);
  });
});
