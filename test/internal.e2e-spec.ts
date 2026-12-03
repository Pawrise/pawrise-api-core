import {
  ALICE,
  createPet,
  createPetWithCollar,
  createTestApp,
  expectProblem,
  NALA,
  resetDatabase,
  type TestContext,
} from './helpers';

/**
 * Routes du chatbot. Les formes attendues sont celles des modèles pydantic de pawrise-assistant
 * (`PetProfile`, `TelemetrySummary`, `Alert`, extra="forbid") : exactement ces clés.
 */
const PROFILE_KEYS = ['age_years', 'breed', 'declared_conditions', 'name', 'pet_ref', 'species', 'weight_kg'];
const TELEMETRY_KEYS = [
  'activity_delta_pct',
  'baseline_ready',
  'night_hr_peak_bpm',
  'period_days',
  'pet_ref',
  'resting_hr_bpm',
  'sleep_delta_pct',
];
const ALERT_KEYS = ['alert_id', 'days_ago', 'kind', 'level', 'summary'];

describe('Routes internes du chatbot : /internal/pets/{ref}/…', () => {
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

  it("hors /v1, sans jeton utilisateur ; /v1/internal n'existe pas", async () => {
    const petId = await createPet(t, ALICE);
    await t.http().get(`/internal/pets/${petId}/profile`).expect(200);
    await t.http().get(`/v1/internal/pets/${petId}/profile`).expect(404);
  });

  it('profil : le même chien que dans les apps', async () => {
    const petId = await createPet(t, ALICE, { ...NALA, medicalNotes: 'Arthrose légère', weightKg: 27.4 });
    const res = await t.http().get(`/internal/pets/${petId}/profile`).expect(200);
    expect(Object.keys(res.body).sort()).toEqual(PROFILE_KEYS);
    expect(res.body).toMatchObject({
      pet_ref: petId,
      name: 'Nala',
      species: 'dog',
      breed: 'Golden Retriever',
      weight_kg: 27.4,
      declared_conditions: ['Arthrose légère'],
    });
    expect(res.body.age_years).toBeGreaterThan(3);
    // Une modification dans l'app se voit aussitôt côté chatbot.
    await t
      .http()
      .patch(`/v1/pets/${petId}`)
      .set('Authorization', alice)
      .send({ name: 'Nala II', weightKg: 28 });
    const after = await t.http().get(`/internal/pets/${petId}/profile`);
    expect(after.body).toMatchObject({ name: 'Nala II', weight_kg: 28 });
  });

  it('profil incomplet : race inconnue, âge et poids à 0 (le modèle exige des nombres)', async () => {
    const petId = await createPet(t, ALICE, { name: 'Rio', sex: 'male' });
    const res = await t.http().get(`/internal/pets/${petId}/profile`).expect(200);
    expect(res.body).toMatchObject({
      breed: 'race inconnue',
      age_years: 0,
      weight_kg: 0,
      declared_conditions: [],
    });
  });

  it('télémétrie normale, puis anomalie : cohérente avec le tableau de bord', async () => {
    const petId = await createPetWithCollar(t, ALICE);
    const normal = await t.http().get(`/internal/pets/${petId}/telemetry?period_days=7`).expect(200);
    expect(Object.keys(normal.body).sort()).toEqual(TELEMETRY_KEYS);
    expect(normal.body).toMatchObject({ pet_ref: petId, period_days: 7, baseline_ready: true });
    expect(Math.abs(normal.body.activity_delta_pct as number)).toBeLessThan(10);
    expect((await t.http().get(`/internal/pets/${petId}/alerts?period_days=7`)).body).toEqual([]);

    await t
      .http()
      .put(`/v1/dev/pets/${petId}/scenario`)
      .set('Authorization', alice)
      .send({ scenario: 'anomaly' })
      .expect(204);
    const today = await t.http().get(`/internal/pets/${petId}/telemetry?period_days=1`).expect(200);
    const dashboard = await t.http().get(`/v1/pets/${petId}/health`).set('Authorization', alice);
    expect(today.body.resting_hr_bpm).toBe(dashboard.body.indicators.heartRate.heartRateBpm);
    expect(today.body.activity_delta_pct).toBeLessThan(-60);
    const week = await t.http().get(`/internal/pets/${petId}/telemetry`).expect(200);
    expect(week.body.period_days).toBe(7);
    expect(week.body.activity_delta_pct).toBeLessThan(-10);
    expect(week.body.sleep_delta_pct).toBeLessThan(-10);
  });

  it('alertes en anomalie : une par indicateur hors norme, au format du chatbot', async () => {
    const petId = await createPetWithCollar(t, ALICE);
    await t
      .http()
      .put(`/v1/dev/pets/${petId}/scenario`)
      .set('Authorization', alice)
      .send({ scenario: 'anomaly' });
    const res = await t.http().get(`/internal/pets/${petId}/alerts?period_days=7`).expect(200);
    expect(res.body).toHaveLength(5);
    for (const alert of res.body) expect(Object.keys(alert).sort()).toEqual(ALERT_KEYS);
    expect(res.body[1]).toMatchObject({ kind: 'activity_drop', level: 'vigilance', days_ago: 0 });
    expect(res.body[1].summary).toContain('31 min actives');
  });

  it('chien sans collier : télémétrie 404 NO_TELEMETRY, aucune alerte', async () => {
    const petId = await createPet(t, ALICE);
    expectProblem(await t.http().get(`/internal/pets/${petId}/telemetry`), 404, 'NO_TELEMETRY');
    expect((await t.http().get(`/internal/pets/${petId}/alerts`)).body).toEqual([]);
  });

  it('chien inconnu ou ref mal formée : 404 (le client lève UnknownPet)', async () => {
    for (const ref of ['00000000-0000-4000-8000-000000000000', 'pet_demo_nala']) {
      for (const tool of ['profile', 'telemetry', 'alerts']) {
        expectProblem(await t.http().get(`/internal/pets/${ref}/${tool}`), 404, 'PET_NOT_FOUND');
      }
    }
  });

  it('period_days hors 1–30 : 400', async () => {
    const petId = await createPetWithCollar(t, ALICE);
    for (const value of ['0', '31', 'abc']) {
      const res = await t.http().get(`/internal/pets/${petId}/telemetry?period_days=${value}`);
      expectProblem(res, 400, 'VALIDATION_FAILED');
    }
  });
});

describe('Routes internes avec INTERNAL_TOKEN', () => {
  let t: TestContext;
  const token = 'jeton-interne-de-test-0123456789abcdef'; // gitleaks:allow (faux jeton de test)

  beforeAll(async () => {
    t = await createTestApp({ INTERNAL_TOKEN: token });
    await resetDatabase(t.prisma);
  });
  afterAll(() => t.close());

  it('exige le jeton partagé (X-Internal-Token ou Bearer)', async () => {
    const petId = await createPet(t, ALICE);
    const url = `/internal/pets/${petId}/profile`;
    expectProblem(await t.http().get(url), 401, 'UNAUTHORIZED');
    expectProblem(await t.http().get(url).set('X-Internal-Token', 'mauvais'), 401, 'UNAUTHORIZED');
    // Un jeton utilisateur ne vaut pas jeton de service.
    expectProblem(
      await t
        .http()
        .get(url)
        .set('Authorization', await t.bearer(ALICE)),
      401,
      'UNAUTHORIZED',
    );
    await t.http().get(url).set('X-Internal-Token', token).expect(200);
    await t.http().get(url).set('Authorization', `Bearer ${token}`).expect(200);
  });
});
