import {
  ALICE,
  BOB,
  createPet,
  createTestApp,
  expectProblem,
  resetDatabase,
  type TestContext,
} from './helpers';

describe('Races : GET /v1/breeds', () => {
  let t: TestContext;
  let alice: string;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
    alice = await t.bearer(ALICE);
  });
  afterAll(() => t.close());

  it('sans q : « Croisé » en tête, puis par nom ; les races proposées par les apps sont là', async () => {
    const res = await t.http().get('/v1/breeds').set('Authorization', alice).expect(200);
    const names = (res.body.items as { name: string }[]).map((b) => b.name);
    expect(res.body.items[0]).toEqual({ code: 'mixed', name: 'Croisé' });
    expect(names.slice(1)).toEqual([...names.slice(1)].sort((a, b) => a.localeCompare(b, 'fr')));
    for (const name of [
      'Akita Inu',
      'Beagle',
      'Berger allemand',
      'Berger australien',
      'Border Collie',
      'Bouledogue français',
      'Caniche',
      'Chihuahua',
      'Golden Retriever',
      'Husky sibérien',
    ]) {
      // Liste complète (nomenclature FCI) : on cherche chaque race des apps plutôt que de lire la première page.
      const found = await t.http().get('/v1/breeds').query({ q: name }).set('Authorization', alice).expect(200);
      expect((found.body.items as { name: string }[]).map((b) => b.name)).toContain(name);
    }
    expect(names).not.toContain('Je ne sais pas');
  });

  it('q : sans casse ni accents ; limit borne la liste', async () => {
    const res = await t.http().get('/v1/breeds?q=SIBERIEN').set('Authorization', alice).expect(200);
    expect(res.body.items).toEqual([{ code: 'siberian_husky', name: 'Husky sibérien' }]);
    const berger = await t
      .http()
      .get('/v1/breeds')
      .query({ q: 'berger', limit: 2 })
      .set('Authorization', alice);
    expect((berger.body.items as { code: string }[]).map((b) => b.code)).toEqual([
      'german_shepherd',
      'fci_367', // Berger américain miniature
    ]);
    const malinois = await t.http().get('/v1/breeds?q=malinois').set('Authorization', alice).expect(200);
    expect(malinois.body.items).toEqual([{ code: 'belgian_malinois', name: 'Berger belge Malinois' }]);
  });

  it('paramètres invalides : 400', async () => {
    for (const [query, field, code] of [
      [{ limit: 0 }, 'limit', 'INVALID_LIMIT'],
      [{ limit: 101 }, 'limit', 'INVALID_LIMIT'],
      [{ limit: 'abc' }, 'limit', 'INVALID_LIMIT'],
      [{ q: 'x'.repeat(101) }, 'q', 'TOO_LONG'],
    ] as const) {
      const res = await t.http().get('/v1/breeds').query(query).set('Authorization', alice);
      expectProblem(res, 400, 'VALIDATION_FAILED');
      expect(res.body.errors).toEqual([{ field, code }]);
    }
  });

  it('exige un jeton', async () => {
    expectProblem(await t.http().get('/v1/breeds'), 401, 'UNAUTHORIZED');
  });
});

describe('Collier : /v1/pets/{petId}/collar', () => {
  let t: TestContext;
  let alice: string;
  let petId: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t.prisma);
    alice = await t.bearer(ALICE);
    petId = await createPet(t, ALICE);
  });
  afterAll(() => t.close());

  const put = (serialNumber: unknown, id = petId, auth = alice) =>
    t.http().put(`/v1/pets/${id}/collar`).set('Authorization', auth).send({ serialNumber });

  it('sans collier : GET → 404 COLLAR_NOT_ASSIGNED', async () => {
    expectProblem(
      await t.http().get(`/v1/pets/${petId}/collar`).set('Authorization', alice),
      404,
      'COLLAR_NOT_ASSIGNED',
    );
  });

  it('associe un collier du stock (code normalisé) : actif, affecté, visible dans le Pet', async () => {
    const res = await put(' pw-c28a 4f ').expect(200);
    expect(res.body).toEqual({
      serialNumber: 'PW-C28A4F',
      model: 'C2',
      batteryPct: 100,
      connected: true,
      lastSeenAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/),
      assignedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/),
    });
    const collar = await t.prisma.collar.findUniqueOrThrow({ where: { serialNumber: 'PW-C28A4F' } });
    expect(collar.status).toBe('active');
    expect(collar.activatedAt).not.toBeNull();
    const pet = await t.http().get(`/v1/pets/${petId}`).set('Authorization', alice);
    expect(pet.body.collarSerial).toBe('PW-C28A4F');
    const get = await t.http().get(`/v1/pets/${petId}/collar`).set('Authorization', alice).expect(200);
    expect(get.body.serialNumber).toBe('PW-C28A4F');
  });

  it('même code : 200, rien ne change', async () => {
    const first = (await put('PW-C28A4F').expect(200)).body;
    const again = (await put('PW-C28A4F').expect(200)).body;
    expect(again.assignedAt).toBe(first.assignedAt);
    expect(await t.prisma.collarAssignment.count()).toBe(1);
  });

  it("remplacement : l'ancienne affectation est clôturée, l'ancien collier repasse inactif", async () => {
    await put('PW-C28A4F').expect(200);
    await put('PW-8A4F2C').expect(200);
    const history = await t.prisma.collarAssignment.findMany({ orderBy: { assignedAt: 'asc' } });
    expect(history.map((a) => [a.serialNumber, a.unassignedAt === null])).toEqual([
      ['PW-C28A4F', false],
      ['PW-8A4F2C', true],
    ]);
    const old = await t.prisma.collar.findUniqueOrThrow({ where: { serialNumber: 'PW-C28A4F' } });
    expect(old.status).toBe('inactive');
  });

  it('chien supprimé : son collier repasse inactif et peut être associé à un autre chien', async () => {
    await put('PW-C28A4F').expect(200);
    await t.http().delete(`/v1/pets/${petId}`).set('Authorization', alice).expect(204);
    const freed = await t.prisma.collar.findUniqueOrThrow({ where: { serialNumber: 'PW-C28A4F' } });
    expect(freed.status).toBe('inactive');
    const bobPet = await createPet(t, BOB, { name: 'Rex', sex: 'male' });
    await put('PW-C28A4F', bobPet, await t.bearer(BOB)).expect(200);
  });

  it('collier déjà associé à un autre chien : 409 COLLAR_ALREADY_ASSIGNED', async () => {
    await put('PW-C28A4F').expect(200);
    const bobPet = await createPet(t, BOB, { name: 'Rex', sex: 'male' });
    expectProblem(await put('PW-C28A4F', bobPet, await t.bearer(BOB)), 409, 'COLLAR_ALREADY_ASSIGNED');
  });

  it.each([
    ['REQUIRED', undefined],
    ['INVALID_TYPE', 42],
    ['TOO_LONG', 'PW-' + 'A'.repeat(48)],
    ['INVALID_COLLAR_CODE', 'PW-123'],
    ['INVALID_COLLAR_CODE', 'XX-ABC123'],
    ['UNKNOWN_COLLAR', 'PW-ZZZZZZ'],
  ])('400 %s (%j)', async (code, serial) => {
    const res = await put(serial);
    expectProblem(res, 400, 'VALIDATION_FAILED');
    expect(res.body.errors).toEqual([{ field: 'serialNumber', code }]);
  });

  it('collier retiré : 400 UNKNOWN_COLLAR', async () => {
    await t.prisma.collar.create({
      data: { serialNumber: 'PW-OLD001', hardwareVersion: 'C1', firmwareVersion: '0.9', status: 'retired' },
    });
    const res = await put('PW-OLD001');
    expect(res.body.errors).toEqual([{ field: 'serialNumber', code: 'UNKNOWN_COLLAR' }]);
  });

  it('deux chiens qui demandent le même collier en même temps : un seul gagne', async () => {
    const other = await createPet(t, ALICE, { name: 'Rex', sex: 'male' });
    const [a, b] = await Promise.all([put('PW-DEMO01'), put('PW-DEMO01', other)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(
      await t.prisma.collarAssignment.count({ where: { serialNumber: 'PW-DEMO01', unassignedAt: null } }),
    ).toBe(1);
  });
});
