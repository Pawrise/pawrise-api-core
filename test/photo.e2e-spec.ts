import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ALICE, createPet, createTestApp, expectProblem, resetDatabase, type TestContext } from './helpers';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048, 7)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(512, 1),
]);
const PHOTO_URL = /^http:\/\/api\.test\/media\/pets\/[0-9a-f-]{36}\.(jpg|png)$/;

describe('Photo du chien : POST /v1/pets/{petId}/photo', () => {
  let t: TestContext;
  let alice: string;
  let petId: string;
  const dir = process.env.PHOTO_DIR!;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t.prisma);
    alice = await t.bearer(ALICE);
    petId = await createPet(t, ALICE);
  });
  afterAll(() => t.close());

  const upload = (body: Buffer, filename = 'photo.jpg', contentType = 'image/jpeg') =>
    t
      .http()
      .post(`/v1/pets/${petId}/photo`)
      .set('Authorization', alice)
      .attach('file', body, { filename, contentType });

  it("multipart JPEG : stockée, servie par l'API, photoUrl absolue depuis PUBLIC_BASE_URL", async () => {
    const res = await upload(JPEG).expect(200);
    expect(res.body).toMatchObject({
      id: petId,
      photoSample: null,
      photoUrl: expect.stringMatching(PHOTO_URL),
    });

    const path = new URL(res.body.photoUrl as string).pathname;
    const served = await t.http().get(path).expect(200);
    expect(served.headers['content-type']).toBe('image/jpeg');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(served.body as Buffer, JPEG)).toBe(0);
  });

  it("PNG accepté ; l'extension vient du contenu, pas du nom envoyé", async () => {
    const res = await upload(PNG, 'chien.jpg', 'image/jpeg').expect(200);
    expect(res.body.photoUrl).toMatch(/\.png$/);
  });

  it("la nouvelle photo remplace l'ancienne, dont le fichier est supprimé", async () => {
    const first = (await upload(JPEG).expect(200)).body.photoUrl as string;
    const firstFile = join(dir, first.split('/').pop()!);
    expect(existsSync(firstFile)).toBe(true);
    await upload(PNG).expect(200);
    expect(existsSync(firstFile)).toBe(false);
    // Puis une photo d'exemple : le dernier fichier part aussi.
    const res = await t
      .http()
      .post(`/v1/pets/${petId}/photo`)
      .set('Authorization', alice)
      .send({ sample: 'sample_3' });
    expect(res.body).toMatchObject({ photoUrl: null, photoSample: 'sample_3' });
    const stored = await t.prisma.pet.findUniqueOrThrow({ where: { id: petId } });
    expect(stored.photo).toBe('sample_3');
    expect(readdirSync(dir).filter((f) => f.startsWith(first.split('/').pop()!.slice(0, 8)))).toEqual([]);
  });

  it("JSON : photo d'exemple par sa clé (`sample`, ou `photoSample`)", async () => {
    const a = await t
      .http()
      .post(`/v1/pets/${petId}/photo`)
      .set('Authorization', alice)
      .send({ sample: 'sample_2' });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ photoSample: 'sample_2', photoUrl: null });
    const b = await t
      .http()
      .post(`/v1/pets/${petId}/photo`)
      .set('Authorization', alice)
      .send({ photoSample: 'sample_4' });
    expect(b.body.photoSample).toBe('sample_4');
    const list = await t.http().get('/v1/pets').set('Authorization', alice);
    expect(list.body.items[0].photoSample).toBe('sample_4');
  });

  it.each([
    ['clé inconnue', { sample: 'sample_9' }, 'sample', 'UNKNOWN_SAMPLE'],
    ['clé absente', {}, 'sample', 'REQUIRED'],
    ['champ en trop', { sample: 'sample_1', url: 'x' }, 'url', 'UNKNOWN_FIELD'],
  ])('JSON invalide (%s) : 400', async (_label, body, field, code) => {
    const res = await t.http().post(`/v1/pets/${petId}/photo`).set('Authorization', alice).send(body);
    expectProblem(res, 400, 'VALIDATION_FAILED');
    expect(res.body.errors).toEqual([{ field, code }]);
  });

  it("format refusé (GIF, SVG déguisé en JPEG) : 400 UNSUPPORTED_FORMAT, rien n'est stocké", async () => {
    const before = readdirSync(dir).length;
    for (const body of [
      Buffer.from('GIF89a........'),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    ]) {
      const res = await upload(body, 'x.jpg', 'image/jpeg');
      expectProblem(res, 400, 'VALIDATION_FAILED');
      expect(res.body.errors).toEqual([{ field: 'file', code: 'UNSUPPORTED_FORMAT' }]);
    }
    expect(readdirSync(dir).length).toBe(before);
  });

  it('plus de 1,5 Mo : 413 FILE_TOO_LARGE', async () => {
    const big = Buffer.concat([JPEG, Buffer.alloc(1.5 * 1024 * 1024)]);
    expectProblem(await upload(big), 413, 'FILE_TOO_LARGE');
  });

  it('multipart sans champ file : 400 REQUIRED ; autre champ fichier : 400', async () => {
    const res = await t.http().post(`/v1/pets/${petId}/photo`).set('Authorization', alice).field('note', 'x');
    expectProblem(res, 400, 'VALIDATION_FAILED');
    expect(res.body.errors).toEqual([{ field: 'file', code: 'REQUIRED' }]);
    const other = await t
      .http()
      .post(`/v1/pets/${petId}/photo`)
      .set('Authorization', alice)
      .attach('image', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
    expectProblem(other, 400, 'VALIDATION_FAILED');
  });

  it('autre Content-Type : 415', async () => {
    const res = await t
      .http()
      .post(`/v1/pets/${petId}/photo`)
      .set('Authorization', alice)
      .set('Content-Type', 'text/plain')
      .send('sample_1');
    expectProblem(res, 415, 'UNSUPPORTED_MEDIA_TYPE');
  });

  it("les fichiers servis n'ouvrent rien d'autre que le dossier des photos", async () => {
    await t.http().get('/media/pets/../package.json').expect(404);
    await t.http().get('/media/pets/%2e%2e%2fpackage.json').expect(404);
    await t.http().get('/media/pets/').expect(404);
  });
});
