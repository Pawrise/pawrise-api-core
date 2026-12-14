import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALICE,
  BOB,
  createPet,
  createPetWithCollar,
  createTestApp,
  expectProblem,
  NALA,
  resetDatabase,
  type TestContext,
} from './helpers';

/** Jetons construits à l'exécution : pas de faux secret littéral dans le dépôt (gitleaks). */
const PURGE_TOKEN = ['purge', 'test', 'only'].join('-').repeat(3);
const CHATBOT_TOKEN = ['chatbot', 'test', 'only'].join('-').repeat(3);
const CAROL = '33333333-3333-4333-8333-333333333333';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1024, 7)]);

/**
 * D17 : pawrise-auth purge les données d'un compte avant de le supprimer (`DELETE /internal/owners/{userId}`).
 * Tout ce que l'APP-DB garde du compte disparaît : chiens, photos sur disque, carnet, scénario simulé,
 * affectations de collier (le collier redevient associable). Les autres comptes ne sont pas touchés.
 */
describe('Purge d’un compte supprimé : DELETE /internal/owners/{userId}', () => {
  let t: TestContext;
  const dir = process.env.PHOTO_DIR!;

  beforeAll(async () => {
    t = await createTestApp({ ACCOUNT_PURGE_TOKEN: PURGE_TOKEN, INTERNAL_TOKEN: CHATBOT_TOKEN });
  });
  beforeEach(() => resetDatabase(t.prisma));
  afterAll(() => t.close());

  const purge = (userId: string, auth: string | null = `Bearer ${PURGE_TOKEN}`) => {
    const req = t.http().delete(`/internal/owners/${userId}`);
    return auth === null ? req : req.set('Authorization', auth);
  };

  const uploadPhoto = async (userId: string, petId: string): Promise<string> => {
    const res = await t
      .http()
      .post(`/v1/pets/${petId}/photo`)
      .set('Authorization', await t.bearer(userId))
      .attach('file', JPEG, { filename: 'photo.jpg', contentType: 'image/jpeg' })
      .expect(200);
    return join(dir, (res.body.photoUrl as string).split('/').pop()!);
  };

  /** Chien complet : collier, photo, scénario `anomaly`, deux pesées. */
  const fullPet = async (userId: string, serial: string) => {
    const id = await createPetWithCollar(t, userId, serial);
    const file = await uploadPhoto(userId, id);
    await t
      .http()
      .put(`/v1/dev/pets/${id}/scenario`)
      .set('Authorization', await t.bearer(userId))
      .send({ scenario: 'anomaly' })
      .expect(204);
    await t.prisma.healthEntry.create({
      data: { petId: id, type: 'weighing', entryDate: new Date('2026-01-01'), label: 'Pesée', weight: 25 },
    });
    return { id, file };
  };

  const rowsOf = async (petIds: string[]) => ({
    pets: await t.prisma.pet.count({ where: { id: { in: petIds } } }),
    breeds: await t.prisma.petBreed.count({ where: { petId: { in: petIds } } }),
    owners: await t.prisma.petOwner.count({ where: { petId: { in: petIds } } }),
    collarAssignments: await t.prisma.collarAssignment.count({ where: { petId: { in: petIds } } }),
    healthEntries: await t.prisma.healthEntry.count({ where: { petId: { in: petIds } } }),
    simulations: await t.prisma.petHealthSimulation.count({ where: { petId: { in: petIds } } }),
  });

  describe('jeton de service', () => {
    it('sans jeton, mauvais jeton, mauvais schéma : 401 problem+json, rien n’est effacé', async () => {
      const petId = await createPet(t, ALICE);
      expectProblem(await purge(ALICE, null), 401, 'UNAUTHORIZED');
      expectProblem(await purge(ALICE, `Bearer ${PURGE_TOKEN}x`), 401, 'UNAUTHORIZED');
      expectProblem(await purge(ALICE, PURGE_TOKEN), 401, 'UNAUTHORIZED');
      expectProblem(await purge(ALICE, `Basic ${PURGE_TOKEN}`), 401, 'UNAUTHORIZED');
      // Seul `Authorization: Bearer` est lu : l'en-tête du chatbot ne vaut pas jeton de purge.
      const viaHeader = await t
        .http()
        .delete(`/internal/owners/${ALICE}`)
        .set('X-Internal-Token', PURGE_TOKEN);
      expectProblem(viaHeader, 401, 'UNAUTHORIZED');
      expect(await t.prisma.pet.count({ where: { id: petId } })).toBe(1);
    });

    it('un jeton d’accès utilisateur, même le sien, est refusé', async () => {
      await createPet(t, ALICE);
      expectProblem(await purge(ALICE, await t.bearer(ALICE)), 401, 'UNAUTHORIZED');
      expect(await t.prisma.pet.count()).toBe(1);
    });

    it('le jeton du chatbot (INTERNAL_TOKEN) ne permet pas de purger', async () => {
      await createPet(t, ALICE);
      expectProblem(await purge(ALICE, `Bearer ${CHATBOT_TOKEN}`), 401, 'UNAUTHORIZED');
      expect(await t.prisma.pet.count()).toBe(1);
    });

    it('jeton de purge non configuré : route fermée, même en dev', async () => {
      const closed = await createTestApp({ ACCOUNT_PURGE_TOKEN: undefined });
      try {
        await createPet(closed, ALICE);
        const res = await closed
          .http()
          .delete(`/internal/owners/${ALICE}`)
          .set('Authorization', `Bearer ${PURGE_TOKEN}`);
        expectProblem(res, 401, 'UNAUTHORIZED');
        expect(await closed.prisma.pet.count()).toBe(1);
      } finally {
        await closed.close();
      }
    });

    it('hors /v1 : /v1/internal/owners n’existe pas', async () => {
      await t
        .http()
        .delete(`/v1/internal/owners/${ALICE}`)
        .set('Authorization', `Bearer ${PURGE_TOKEN}`)
        .expect(404);
    });
  });

  it('efface tout ce qui appartient au compte, fichiers photo compris, et libère ses colliers', async () => {
    const nala = await fullPet(ALICE, 'PW-ABC123');
    const oslo = await createPet(t, ALICE, { ...NALA, name: 'Oslo' });
    const osloFile = await uploadPhoto(ALICE, oslo);
    expect(existsSync(nala.file)).toBe(true);
    expect(existsSync(osloFile)).toBe(true);

    await purge(ALICE).expect(204);

    expect(await rowsOf([nala.id, oslo])).toEqual({
      pets: 0,
      breeds: 0,
      owners: 0,
      collarAssignments: 0,
      healthEntries: 0,
      simulations: 0,
    });
    expect(await t.prisma.petOwner.count({ where: { userId: ALICE } })).toBe(0);
    expect(existsSync(nala.file)).toBe(false);
    expect(existsSync(osloFile)).toBe(false);
    // Collier libéré (RG81) : inactif, sans affectation, associable à un autre chien.
    expect(await t.prisma.collar.findUnique({ where: { serialNumber: 'PW-ABC123' } })).toMatchObject({
      status: 'inactive',
    });
    const bobPet = await createPet(t, BOB);
    await t
      .http()
      .put(`/v1/pets/${bobPet}/collar`)
      .set('Authorization', await t.bearer(BOB))
      .send({ serialNumber: 'PW-ABC123' })
      .expect(200);
  });

  it('ne touche pas aux données d’un autre compte', async () => {
    const alice = await fullPet(ALICE, 'PW-ABC123');
    const bob = await fullPet(BOB, 'PW-C28A4F');
    const before = await rowsOf([bob.id]);

    await purge(ALICE).expect(204);

    expect(await rowsOf([alice.id])).toMatchObject({ pets: 0 });
    expect(await rowsOf([bob.id])).toEqual(before);
    expect(existsSync(bob.file)).toBe(true);
    expect(await t.prisma.collar.findUnique({ where: { serialNumber: 'PW-C28A4F' } })).toMatchObject({
      status: 'active',
    });
    const res = await t
      .http()
      .get('/v1/pets')
      .set('Authorization', await t.bearer(BOB))
      .expect(200);
    expect((res.body as { items: { id: string }[] }).items.map((p) => p.id)).toEqual([bob.id]);
  });

  it('idempotente : une deuxième purge, ou celle d’un compte sans données, répond 204', async () => {
    await fullPet(ALICE, 'PW-ABC123');
    await purge(ALICE).expect(204);
    await purge(ALICE).expect(204);
    await purge(CAROL).expect(204);
    expect(await t.prisma.pet.count()).toBe(0);
  });

  it('identifiant qui n’est pas un UUID : 400', async () => {
    const res = await purge('pas-un-uuid');
    expectProblem(res, 400, 'VALIDATION_FAILED');
    expect(res.body.errors).toEqual([{ field: 'userId', code: 'INVALID_USER_ID' }]);
  });

  it('les jetons d’accès encore valides du compte purgé sont refusés ; il ne peut rien recréer', async () => {
    const alice = await t.bearer(ALICE);
    await createPet(t, ALICE);
    await purge(ALICE).expect(204);

    expectProblem(await t.http().get('/v1/pets').set('Authorization', alice), 401, 'UNAUTHORIZED');
    expectProblem(
      await t.http().post('/v1/pets').set('Authorization', alice).send(NALA),
      401,
      'UNAUTHORIZED',
    );
    expect(await t.prisma.pet.count()).toBe(0);
    await t
      .http()
      .get('/v1/pets')
      .set('Authorization', await t.bearer(BOB))
      .expect(200);
  });

  describe('chiens partagés (RG16, contrat DELETE /me)', () => {
    /** Pas encore de route de partage (lot « Partage ») : le second est ajouté en base. */
    const addSecondary = (petId: string, userId: string) =>
      t.prisma.petOwner.create({ data: { petId, userId, role: 'secondary' } });

    it('second : seul son lien disparaît, le chien et ses données restent au chef', async () => {
      const nala = await fullPet(ALICE, 'PW-ABC123');
      await addSecondary(nala.id, BOB);
      const before = await rowsOf([nala.id]);

      await purge(BOB).expect(204);

      expect(await rowsOf([nala.id])).toEqual({ ...before, owners: 1 });
      expect(await t.prisma.petOwner.findMany({ where: { petId: nala.id } })).toEqual([
        { petId: nala.id, userId: ALICE, role: 'chief' },
      ]);
      expect(existsSync(nala.file)).toBe(true);
      expect(await t.prisma.collar.findUnique({ where: { serialNumber: 'PW-ABC123' } })).toMatchObject({
        status: 'active',
      });
    });

    it('chef avec un second : 409 CHIEF_TRANSFER_REQUIRED, rien n’est effacé, le compte reste utilisable', async () => {
      const nala = await fullPet(ALICE, 'PW-ABC123');
      const solo = await fullPet(ALICE, 'PW-C28A4F');
      await addSecondary(nala.id, BOB);
      const before = await rowsOf([nala.id, solo.id]);

      const res = await purge(ALICE);

      expectProblem(res, 409, 'CHIEF_TRANSFER_REQUIRED');
      expect(res.body.detail).toBe('Nala');
      expect(await rowsOf([nala.id, solo.id])).toEqual(before);
      expect(existsSync(nala.file)).toBe(true);
      expect(existsSync(solo.file)).toBe(true);
      expect(await t.prisma.deletedOwner.count()).toBe(0);
      await t
        .http()
        .get('/v1/pets')
        .set('Authorization', await t.bearer(ALICE))
        .expect(200);
    });
  });
});
