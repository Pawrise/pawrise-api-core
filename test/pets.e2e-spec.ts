import {
  ALICE,
  NALA,
  createPet,
  createTestApp,
  expectProblem,
  resetDatabase,
  type TestContext,
} from './helpers';

describe('Animaux : /v1/pets', () => {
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

  describe('POST /v1/pets', () => {
    it('crée le chien, le créateur devient chef ; la réponse est le Pet complet du contrat', async () => {
      const res = await t.http().post('/v1/pets').set('Authorization', alice).send(NALA).expect(201);
      expect(res.body).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: 'Nala',
        photoUrl: null,
        photoSample: null,
        birthDate: '2023-04-12',
        sex: 'female',
        breeds: [{ code: 'golden_retriever', name: 'Golden Retriever' }],
        weightKg: 28,
        heightCm: 55,
        medicalNotes: null,
        myRole: 'chief',
        collarSerial: null,
      });
      expect(res.headers['x-request-id']).toBeDefined();

      const owners = await t.prisma.petOwner.findMany({ where: { petId: res.body.id } });
      expect(owners).toEqual([{ userId: ALICE, petId: res.body.id, role: 'chief' }]);
      const pet = await t.prisma.pet.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(pet.speciesCode).toBe('dog');
      // weightKg crée une pesée dans le carnet (RG8).
      const entries = await t.prisma.healthEntry.findMany({ where: { petId: res.body.id } });
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ type: 'weighing', label: 'Pesée' });
    });

    it('minimum : nom et sexe ; race inconnue = liste vide', async () => {
      const res = await t
        .http()
        .post('/v1/pets')
        .set('Authorization', alice)
        .send({ name: ' Rio ', sex: 'male' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        name: 'Rio',
        breeds: [],
        weightKg: null,
        birthDate: null,
        heightCm: null,
      });
    });

    it('plusieurs races : la première est la principale ; « Croisé » = mixed', async () => {
      const res = await t
        .http()
        .post('/v1/pets')
        .set('Authorization', alice)
        .send({ name: 'Oslo', sex: 'male', breedCodes: ['poodle', 'mixed', 'poodle'] })
        .expect(201);
      expect(res.body.breeds).toEqual([
        { code: 'poodle', name: 'Caniche' },
        { code: 'mixed', name: 'Croisé' },
      ]);
    });

    it.each([
      ['name', 'REQUIRED', { sex: 'female' }],
      ['name', 'REQUIRED', { name: '   ', sex: 'female' }],
      ['name', 'TOO_LONG', { name: 'x'.repeat(101), sex: 'female' }],
      ['sex', 'REQUIRED', { name: 'Nala' }],
      ['sex', 'INVALID_VALUE', { name: 'Nala', sex: 'girl' }],
      ['birthDate', 'BIRTH_DATE_IN_FUTURE', { name: 'Nala', sex: 'female', birthDate: '2999-01-01' }],
      ['birthDate', 'INVALID_DATE', { name: 'Nala', sex: 'female', birthDate: '2023-02-30' }],
      ['weightKg', 'MUST_BE_POSITIVE', { name: 'Nala', sex: 'female', weightKg: 0 }],
      ['weightKg', 'INVALID_TYPE', { name: 'Nala', sex: 'female', weightKg: '28' }],
      ['heightCm', 'MUST_BE_POSITIVE', { name: 'Nala', sex: 'female', heightCm: -3 }],
      ['breedCodes', 'UNKNOWN_BREED', { name: 'Nala', sex: 'female', breedCodes: ['licorne'] }],
      ['medicalNotes', 'TOO_LONG', { name: 'Nala', sex: 'female', medicalNotes: 'x'.repeat(2001) }],
      ['species', 'UNKNOWN_FIELD', { name: 'Nala', sex: 'female', species: 'cat' }],
    ])('400 VALIDATION_FAILED : %s %s', async (field, code, body) => {
      const res = await t.http().post('/v1/pets').set('Authorization', alice).send(body);
      expectProblem(res, 400, 'VALIDATION_FAILED');
      expect(res.body.errors).toContainEqual({ field, code });
      expect(await t.prisma.pet.count()).toBe(0);
    });

    it('JSON mal formé : 400 MALFORMED_JSON', async () => {
      const res = await t
        .http()
        .post('/v1/pets')
        .set('Authorization', alice)
        .set('Content-Type', 'application/json')
        .send('{"name":');
      expectProblem(res, 400, 'MALFORMED_JSON');
    });
  });

  describe('GET /v1/pets et /v1/pets/{petId}', () => {
    it('liste mes chiens, chacun complet, dans { items }', async () => {
      const id = await createPet(t, ALICE);
      await createPet(t, ALICE, { name: 'Bambou', sex: 'male' });
      const res = await t.http().get('/v1/pets').set('Authorization', alice).expect(200);
      expect((res.body.items as { name: string }[]).map((p) => p.name)).toEqual(['Bambou', 'Nala']);
      const one = await t.http().get(`/v1/pets/${id}`).set('Authorization', alice).expect(200);
      expect(one.body).toEqual(res.body.items[1]);
    });

    it('un second voit le chien avec myRole: secondary', async () => {
      const id = await createPet(t, ALICE);
      const bob = '33333333-3333-4333-8333-333333333333';
      await t.prisma.petOwner.create({ data: { petId: id, userId: bob, role: 'secondary' } });
      const res = await t
        .http()
        .get('/v1/pets')
        .set('Authorization', await t.bearer(bob))
        .expect(200);
      expect(res.body.items).toEqual([expect.objectContaining({ id, myRole: 'secondary' })]);
    });
  });

  describe('PATCH /v1/pets/{petId}', () => {
    it('ne change que les champs envoyés ; null efface les champs facultatifs', async () => {
      const id = await createPet(t, ALICE, { ...NALA, medicalNotes: 'Arthrose légère' });
      const res = await t
        .http()
        .patch(`/v1/pets/${id}`)
        .set('Authorization', alice)
        .send({ name: 'Nala II', heightCm: null, medicalNotes: null, birthDate: null })
        .expect(200);
      expect(res.body).toMatchObject({
        name: 'Nala II',
        sex: 'female',
        heightCm: null,
        medicalNotes: null,
        birthDate: null,
        weightKg: 28,
        breeds: [{ code: 'golden_retriever', name: 'Golden Retriever' }],
      });
    });

    it('breedCodes remplace toute la liste', async () => {
      const id = await createPet(t, ALICE);
      const res = await t
        .http()
        .patch(`/v1/pets/${id}`)
        .set('Authorization', alice)
        .send({ breedCodes: ['beagle'] })
        .expect(200);
      expect(res.body.breeds).toEqual([{ code: 'beagle', name: 'Beagle' }]);
      const cleared = await t
        .http()
        .patch(`/v1/pets/${id}`)
        .set('Authorization', alice)
        .send({ breedCodes: [] });
      expect(cleared.body.breeds).toEqual([]);
    });

    it("weightKg ajoute une pesée ; même jour : la pesée du jour est corrigée, l'historique reste", async () => {
      const id = await createPet(t, ALICE);
      await t.prisma.healthEntry.create({
        data: { petId: id, type: 'weighing', entryDate: new Date('2026-01-10'), label: 'Pesée', weight: 25 },
      });
      const res = await t.http().patch(`/v1/pets/${id}`).set('Authorization', alice).send({ weightKg: 28.1 });
      expect(res.body.weightKg).toBe(28.1);
      const entries = await t.prisma.healthEntry.findMany({
        where: { petId: id },
        orderBy: { entryDate: 'asc' },
      });
      expect(entries.map((e) => Number(e.weight))).toEqual([25, 28.1]);
    });

    it.each([
      ['name', 'REQUIRED', { name: null }],
      ['sex', 'REQUIRED', { sex: null }],
      ['weightKg', 'REQUIRED', { weightKg: null }],
      ['breedCodes', 'REQUIRED', { breedCodes: null }],
      ['birthDate', 'BIRTH_DATE_IN_FUTURE', { birthDate: '2999-12-31' }],
      ['breedCodes', 'UNKNOWN_BREED', { breedCodes: ['licorne'] }],
      ['body', 'EMPTY_PATCH', {}],
    ])('400 VALIDATION_FAILED : %s %s', async (field, code, body) => {
      const id = await createPet(t, ALICE);
      const res = await t.http().patch(`/v1/pets/${id}`).set('Authorization', alice).send(body);
      expectProblem(res, 400, 'VALIDATION_FAILED');
      expect(res.body.errors).toContainEqual({ field, code });
    });
  });

  describe('DELETE /v1/pets/{petId}', () => {
    it('le chef supprime le chien et ses données : 204, puis 404', async () => {
      const id = await createPet(t, ALICE);
      await t
        .http()
        .put(`/v1/pets/${id}/collar`)
        .set('Authorization', alice)
        .send({ serialNumber: 'PW-C28A4F' });
      await t.http().delete(`/v1/pets/${id}`).set('Authorization', alice).expect(204);
      expectProblem(await t.http().get(`/v1/pets/${id}`).set('Authorization', alice), 404, 'PET_NOT_FOUND');
      expect(await t.prisma.healthEntry.count({ where: { petId: id } })).toBe(0);
      // Le collier est libéré : un autre chien peut l'associer.
      const other = await createPet(t, ALICE, { name: 'Bambou', sex: 'male' });
      await t
        .http()
        .put(`/v1/pets/${other}/collar`)
        .set('Authorization', alice)
        .send({ serialNumber: 'PW-C28A4F' })
        .expect(200);
    });

    it('un second ne peut pas supprimer le chien : 403 NOT_PET_CHIEF', async () => {
      const id = await createPet(t, ALICE);
      const bob = '33333333-3333-4333-8333-333333333333';
      await t.prisma.petOwner.create({ data: { petId: id, userId: bob, role: 'secondary' } });
      const res = await t
        .http()
        .delete(`/v1/pets/${id}`)
        .set('Authorization', await t.bearer(bob));
      expectProblem(res, 403, 'NOT_PET_CHIEF');
      expect(await t.prisma.pet.count()).toBe(1);
    });
  });
});
