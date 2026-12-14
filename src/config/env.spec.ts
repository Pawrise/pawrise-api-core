import { loadEnv } from './env';

const base = { DATABASE_URL: 'postgresql://x@localhost/db' };

describe('configuration', () => {
  it('valeurs par défaut alignées sur pawrise-auth, routes de dev actives hors production', () => {
    const env = loadEnv({ ...base });
    expect(env).toMatchObject({
      PORT: 3000,
      PUBLIC_BASE_URL: 'http://localhost:3000',
      JWKS_URL: 'http://localhost:8200/.well-known/jwks.json',
      JWT_ISSUER: 'https://auth.pawrise.fr',
      JWT_AUDIENCE: 'pawrise-api',
      DEV_ROUTES: true,
    });
    expect(env.INTERNAL_TOKEN).toBeUndefined();
  });

  it('retire la barre finale de PUBLIC_BASE_URL', () => {
    expect(loadEnv({ ...base, PUBLIC_BASE_URL: 'https://api.pawrise.fr/' }).PUBLIC_BASE_URL).toBe(
      'https://api.pawrise.fr',
    );
  });

  it('production : routes de dev interdites, jeton interne obligatoire', () => {
    const token = 'x'.repeat(32);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/INTERNAL_TOKEN/);
    expect(() =>
      loadEnv({ ...base, NODE_ENV: 'production', INTERNAL_TOKEN: token, DEV_ROUTES: 'true' }),
    ).toThrow(/DEV_ROUTES/);
    const purge = 'y'.repeat(32);
    expect(
      loadEnv({ ...base, NODE_ENV: 'production', INTERNAL_TOKEN: token, ACCOUNT_PURGE_TOKEN: purge })
        .DEV_ROUTES,
    ).toBe(false);
  });

  it('jeton de purge : facultatif en dev (route fermée), obligatoire en production, distinct du jeton interne', () => {
    const token = 'x'.repeat(32);
    expect(loadEnv({ ...base }).ACCOUNT_PURGE_TOKEN).toBeUndefined();
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', INTERNAL_TOKEN: token })).toThrow(
      /ACCOUNT_PURGE_TOKEN/,
    );
    expect(() =>
      loadEnv({ ...base, NODE_ENV: 'production', INTERNAL_TOKEN: token, ACCOUNT_PURGE_TOKEN: 'court' }),
    ).toThrow(/ACCOUNT_PURGE_TOKEN/);
    expect(() => loadEnv({ ...base, INTERNAL_TOKEN: token, ACCOUNT_PURGE_TOKEN: token })).toThrow(
      /différent/,
    );
  });

  it('refuse de démarrer sans base', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });
});
