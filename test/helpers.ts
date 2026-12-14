import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SignJWT, exportJWK, generateKeyPair, type CryptoKey } from 'jose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { loadEnv } from '../src/config/env';
import { PrismaService } from '../src/infra/prisma.service';
import { seedDevCollars, seedReferenceData } from '../src/seed/reference-data';

/**
 * Faux pawrise-auth : une clé RS256 de test, publiée en JWKS par un vrai serveur HTTP local.
 * L'API la lit comme en production (createRemoteJWKSet sur JWKS_URL).
 */
export interface FakeAuth {
  jwksUrl: string;
  sign: (userId: string, options?: TokenOptions) => Promise<string>;
  close: () => Promise<void>;
}

export interface TokenOptions {
  issuer?: string;
  audience?: string;
  typ?: string;
  role?: string;
  expiresIn?: string | number;
  key?: CryptoKey;
  kid?: string;
}

export async function startFakeAuth(): Promise<FakeAuth> {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-1', alg: 'RS256', use: 'sig' };
  const server: Server = createServer((req, res) => {
    if (req.url === '/.well-known/jwks.json') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }));
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    jwksUrl: `http://127.0.0.1:${port}/.well-known/jwks.json`,
    sign: (userId, o = {}) =>
      new SignJWT({ role: o.role ?? 'owner', ver: 0 })
        .setProtectedHeader({ alg: 'RS256', typ: o.typ ?? 'at+jwt', kid: o.kid ?? 'test-1' })
        .setIssuer(o.issuer ?? 'https://auth.pawrise.fr')
        .setAudience(o.audience ?? 'pawrise-api')
        .setSubject(userId)
        .setJti(randomUUID())
        .setIssuedAt()
        .setExpirationTime(o.expiresIn ?? '15m')
        .sign(o.key ?? privateKey),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export interface TestContext {
  app: NestExpressApplication;
  http: () => ReturnType<typeof request>;
  prisma: PrismaService;
  auth: FakeAuth;
  /** En-tête `Authorization` d'un utilisateur de test. */
  bearer: (userId: string) => Promise<string>;
  close: () => Promise<void>;
}

export async function createTestApp(env: Record<string, string | undefined> = {}): Promise<TestContext> {
  const auth = await startFakeAuth();
  const config = loadEnv({ ...process.env, JWKS_URL: auth.jwksUrl, ...env });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false, logger: false });
  configureApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  return {
    app,
    http: () => request(app.getHttpServer()),
    prisma,
    auth,
    bearer: async (userId) => `Bearer ${await auth.sign(userId)}`,
    close: async () => {
      await app.close();
      await auth.close();
    },
  };
}

/** Base vide + référentiels (races) + stock de colliers, comme après `npm run db:seed`. */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE pet, pet_breed, pet_owner, collar_assignment, collar, health_entry, pet_health_simulation, deleted_owner CASCADE',
  );
  await seedReferenceData(prisma);
  await seedDevCollars(prisma);
}

export const ALICE = '11111111-1111-4111-8111-111111111111';
export const BOB = '22222222-2222-4222-8222-222222222222';

export const NALA = {
  name: 'Nala',
  birthDate: '2023-04-12',
  sex: 'female',
  breedCodes: ['golden_retriever'],
  weightKg: 28,
  heightCm: 55,
  medicalNotes: null,
};

/** Crée un chien pour `userId` et renvoie son identifiant. */
export async function createPet(
  t: TestContext,
  userId: string,
  body: Record<string, unknown> = NALA,
): Promise<string> {
  const res = await t
    .http()
    .post('/v1/pets')
    .set('Authorization', await t.bearer(userId))
    .send(body)
    .expect(201);
  return (res.body as { id: string }).id;
}

/** Chien avec collier associé (sans collier, l'API ne renvoie aucune mesure). */
export async function createPetWithCollar(
  t: TestContext,
  userId: string,
  serial = 'PW-ABC123',
): Promise<string> {
  const id = await createPet(t, userId);
  await t
    .http()
    .put(`/v1/pets/${id}/collar`)
    .set('Authorization', await t.bearer(userId))
    .send({ serialNumber: serial })
    .expect(200);
  return id;
}

export function expectProblem(res: request.Response, status: number, code: string): void {
  expect(res.status).toBe(status);
  expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
  expect(res.body).toMatchObject({ status, code });
}
