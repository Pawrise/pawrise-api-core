import {
  ALICE,
  BOB,
  createPet,
  createPetWithCollar,
  createTestApp,
  expectProblem,
  resetDatabase,
  type TestContext,
} from './helpers';

describe('Santé simulée : /v1/pets/{petId}/health', () => {
  let t: TestContext;
  let alice: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t.prisma);
    alice = await t.bearer(ALICE);
  });
  afterAll(() => t.close());

  const scenario = (petId: string, value: unknown, auth = alice) =>
    t.http().put(`/v1/dev/pets/${petId}/scenario`).set('Authorization', auth).send({ scenario: value });

  it('scénario normal par défaut : valeurs de la maquette', async () => {
    const petId = await createPetWithCollar(t, ALICE);
    const res = await t.http().get(`/v1/pets/${petId}/health`).set('Authorization', alice).expect(200);
    expect(res.body).toEqual({
      score: 87,
      state: 'good',
      summary: 'Tout semble normal. Rien à signaler pour le moment.',
      indicators: {
        heartRate: { state: 'good', heartRateBpm: 78 },
        atrialFibrillation: { state: 'good', irregularBeatDetected: false },
        activity: { state: 'good', activityMin: 94 },
        sleep: { state: 'good', sleepMin: 660 },
        temperature: { state: 'good', temperatureC: 38.5 },
      },
      collar: { batteryPct: 100, connected: true, lastSeenAt: expect.stringMatching(/Z$/) },
    });
  });

  it('PUT /v1/dev/pets/{petId}/scenario → 204, puis anomalie partout', async () => {
    const petId = await createPetWithCollar(t, ALICE);
    await scenario(petId, 'anomaly').expect(204);
    const res = await t.http().get(`/v1/pets/${petId}/health`).set('Authorization', alice).expect(200);
    expect(res.body).toMatchObject({
      score: 64,
      state: 'watch',
      summary: "Des indicateurs méritent votre attention aujourd'hui.",
      indicators: {
        heartRate: { state: 'watch', heartRateBpm: 128 },
        atrialFibrillation: { state: 'alert', irregularBeatDetected: true },
        activity: { state: 'watch', activityMin: 31 },
        sleep: { state: 'watch', sleepMin: 420 },
        temperature: { state: 'alert', temperatureC: 39.8 },
      },
    });
    await scenario(petId, 'normal').expect(204);
    const back = await t.http().get(`/v1/pets/${petId}/health`).set('Authorization', alice);
    expect(back.body.score).toBe(87);
  });

  it("le scénario est celui du chien, pas de l'utilisateur : un second voit le même", async () => {
    const petId = await createPetWithCollar(t, ALICE);
    await t.prisma.petOwner.create({ data: { petId, userId: BOB, role: 'secondary' } });
    await scenario(petId, 'anomaly', await t.bearer(BOB)).expect(204);
    const res = await t.http().get(`/v1/pets/${petId}/health`).set('Authorization', alice);
    expect(res.body.score).toBe(64);
  });

  it('scénario invalide : 400', async () => {
    const petId = await createPet(t, ALICE);
    for (const value of ['panique', undefined, null]) {
      const res = await scenario(petId, value);
      expectProblem(res, 400, 'VALIDATION_FAILED');
      expect(res.body.errors[0].field).toBe('scenario');
    }
  });

  it('chien sans collier : aucune mesure, tout à null (contrat)', async () => {
    const petId = await createPet(t, ALICE);
    const res = await t.http().get(`/v1/pets/${petId}/health`).set('Authorization', alice).expect(200);
    expect(res.body).toEqual({
      score: null,
      state: null,
      summary: null,
      indicators: {
        heartRate: null,
        atrialFibrillation: null,
        activity: null,
        sleep: null,
        temperature: null,
      },
      collar: null,
    });
    const detail = await t
      .http()
      .get(`/v1/pets/${petId}/health/activity?period=7d`)
      .set('Authorization', alice);
    expect(detail.body).toMatchObject({
      indicator: 'activity',
      unit: 'min',
      state: null,
      current: null,
      normalRange: null,
    });
    expect(detail.body.points).toHaveLength(7);
    expect((detail.body.points as { value: unknown }[]).every((p) => p.value === null)).toBe(true);
  });

  describe("détail d'un indicateur", () => {
    it('today par défaut : 24 points horaires, textes de la maquette avec le nom du chien', async () => {
      const petId = await createPetWithCollar(t, ALICE);
      await scenario(petId, 'anomaly');
      const res = await t
        .http()
        .get(`/v1/pets/${petId}/health/heart_rate`)
        .set('Authorization', alice)
        .expect(200);
      expect(res.body).toMatchObject({
        indicator: 'heart_rate',
        period: 'today',
        unit: 'bpm',
        state: 'watch',
        current: 128,
        message: 'Le rythme cardiaque de Nala est inhabituellement élevé depuis 45 minutes.',
        detail:
          "Moyenne de 128 bpm sur la journée, avec des variations normales pendant le repos et l'activité.",
        normalRange: { min: 60, max: 100 },
      });
      expect(res.body.points).toHaveLength(24);
      expect(res.body.points[0]).toEqual({ at: expect.stringMatching(/T00:00:00Z$/), value: null });
      expect(res.body.points[6].value).toBe(76);
    });

    it.each([
      ['atrial_fibrillation', 'count', null],
      ['activity', 'min', null],
      ['sleep', 'min', null],
      ['temperature', 'celsius', { min: 38, max: 39.2 }],
    ])(
      '%s : unité %s, 7 et 30 points, dernier point = valeur affichée',
      async (indicator, unit, normalRange) => {
        const petId = await createPetWithCollar(t, ALICE);
        const week = await t
          .http()
          .get(`/v1/pets/${petId}/health/${indicator}?period=7d`)
          .set('Authorization', alice)
          .expect(200);
        expect(week.body).toMatchObject({ unit, normalRange, period: '7d' });
        expect(week.body.points).toHaveLength(7);
        expect(week.body.points[6].value).toBe(week.body.current);
        const month = await t
          .http()
          .get(`/v1/pets/${petId}/health/${indicator}?period=30d`)
          .set('Authorization', alice);
        expect(month.body.points).toHaveLength(30);
      },
    );

    it('période ou indicateur inconnus : 400', async () => {
      const petId = await createPetWithCollar(t, ALICE);
      const period = await t
        .http()
        .get(`/v1/pets/${petId}/health/sleep?period=1y`)
        .set('Authorization', alice);
      expectProblem(period, 400, 'VALIDATION_FAILED');
      expect(period.body.errors).toEqual([{ field: 'period', code: 'INVALID_PERIOD' }]);
      const indicator = await t.http().get(`/v1/pets/${petId}/health/steps`).set('Authorization', alice);
      expect(indicator.body.errors).toEqual([{ field: 'indicator', code: 'INVALID_INDICATOR' }]);
    });
  });
});

describe('Routes de dev désactivées (DEV_ROUTES=false, comme en production)', () => {
  let t: TestContext;

  beforeAll(async () => {
    t = await createTestApp({ DEV_ROUTES: 'false' });
    await resetDatabase(t.prisma);
  });
  afterAll(() => t.close());

  it("PUT /v1/dev/pets/{petId}/scenario n'existe pas : 404", async () => {
    const petId = await createPet(t, ALICE);
    const res = await t
      .http()
      .put(`/v1/dev/pets/${petId}/scenario`)
      .set('Authorization', await t.bearer(ALICE))
      .send({ scenario: 'anomaly' });
    expectProblem(res, 404, 'NOT_FOUND');
  });
});
