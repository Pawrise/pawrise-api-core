import { generateKeyPair } from 'jose';
import {
  ALICE,
  BOB,
  createPet,
  createTestApp,
  expectProblem,
  resetDatabase,
  type TestContext,
} from './helpers';

describe("Jetons d'accès de pawrise-auth (JWKS)", () => {
  let t: TestContext;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(() => resetDatabase(t.prisma));
  afterAll(() => t.close());

  const get = (authorization?: string) => {
    const req = t.http().get('/v1/pets');
    return authorization ? req.set('Authorization', authorization) : req;
  };

  it("accepte un jeton signé par la clé publiée dans le JWKS ; l'utilisateur est le `sub`", async () => {
    const res = await get(await t.bearer(ALICE)).expect(200);
    expect(res.body).toEqual({ items: [] });
  });

  it('refuse sans jeton ou avec un jeton mal formé : 401 problem+json', async () => {
    expectProblem(await get(), 401, 'UNAUTHORIZED');
    expectProblem(await get('Bearer pas.un.jwt'), 401, 'UNAUTHORIZED');
    expectProblem(await get(`Basic ${await t.auth.sign(ALICE)}`), 401, 'UNAUTHORIZED');
  });

  it.each([
    ['émetteur', { issuer: 'https://evil.example' }],
    ['audience', { audience: 'autre-service' }],
    ["type (jeton d'identité, pas d'accès)", { typ: 'JWT' }],
    ['rôle', { role: 'admin' }],
    ['expiration', { expiresIn: Math.floor(Date.now() / 1000) - 60 }],
    ['kid inconnu', { kid: 'inconnu' }],
  ])('refuse un mauvais %s', async (_label, options) => {
    const token = await t.auth.sign(ALICE, options);
    expectProblem(await get(`Bearer ${token}`), 401, 'UNAUTHORIZED');
  });

  it('refuse un jeton signé par une autre clé avec le même kid', async () => {
    const other = await generateKeyPair('RS256');
    const token = await t.auth.sign(ALICE, { key: other.privateKey });
    expectProblem(await get(`Bearer ${token}`), 401, 'UNAUTHORIZED');
  });

  it("refuse un `sub` qui n'est pas un identifiant de compte", async () => {
    expectProblem(await get(`Bearer ${await t.auth.sign('pas-un-uuid')}`), 401, 'UNAUTHORIZED');
  });

  it("chien d'un autre compte : 404 PET_NOT_FOUND, comme un chien inexistant (pas de fuite d'existence)", async () => {
    const id = await createPet(t, ALICE);
    const bob = await t.bearer(BOB);
    const absent = '00000000-0000-4000-8000-000000000000';
    for (const [method, path, body] of [
      ['get', `/v1/pets/${id}`, undefined],
      ['patch', `/v1/pets/${id}`, { name: 'Volé' }],
      ['delete', `/v1/pets/${id}`, undefined],
      ['post', `/v1/pets/${id}/photo`, { sample: 'sample_2' }],
      ['get', `/v1/pets/${id}/collar`, undefined],
      ['put', `/v1/pets/${id}/collar`, { serialNumber: 'PW-C28A4F' }],
      ['get', `/v1/pets/${id}/health`, undefined],
      ['get', `/v1/pets/${id}/health/heart_rate`, undefined],
      ['put', `/v1/dev/pets/${id}/scenario`, { scenario: 'anomaly' }],
    ] as const) {
      const theirs = await t.http()[method](path).set('Authorization', bob).send(body);
      const missing = await t.http()[method](path.replace(id, absent)).set('Authorization', bob).send(body);
      expectProblem(theirs, 404, 'PET_NOT_FOUND');
      expect(missing.body).toEqual(theirs.body);
    }
    expect((await get(bob)).body).toEqual({ items: [] });
    // Rien n'a changé pour Alice.
    const mine = await t
      .http()
      .get(`/v1/pets/${id}`)
      .set('Authorization', await t.bearer(ALICE))
      .expect(200);
    expect(mine.body).toMatchObject({ name: 'Nala', photoSample: null, collarSerial: null });
  });

  it('identifiant de chien mal formé : 404 aussi', async () => {
    const res = await t
      .http()
      .get('/v1/pets/42')
      .set('Authorization', await t.bearer(ALICE));
    expectProblem(res, 404, 'PET_NOT_FOUND');
  });
});

describe('JWKS injoignable', () => {
  let t: TestContext;

  beforeAll(async () => {
    t = await createTestApp({ JWKS_URL: 'http://127.0.0.1:1/.well-known/jwks.json' });
  });
  afterAll(() => t.close());

  it("503 AUTH_UNAVAILABLE plutôt qu'un 401 qui déconnecterait l'utilisateur", async () => {
    const res = await t
      .http()
      .get('/v1/pets')
      .set('Authorization', await t.bearer(ALICE));
    expectProblem(res, 503, 'AUTH_UNAVAILABLE');
  });
});
