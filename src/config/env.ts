import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

/** Variables d'environnement, validées au démarrage : le service refuse de démarrer si l'une manque. */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().min(1),

  /** Base des URL absolues renvoyées par l'API (`photoUrl`). */
  PUBLIC_BASE_URL: z
    .url()
    .default('http://localhost:3000')
    .transform((v) => v.replace(/\/+$/, '')),
  /** Dossier des photos des chiens, relatif au dossier de lancement ou absolu. */
  PHOTO_DIR: z.string().min(1).default('var/photos'),

  /** Clés publiques des jetons d'accès, publiées par pawrise-auth. */
  JWKS_URL: z.url().default('http://localhost:8200/.well-known/jwks.json'),
  /** Mêmes valeurs que JWT_ISSUER / JWT_AUDIENCE de pawrise-auth. */
  JWT_ISSUER: z.string().min(1).default('https://auth.pawrise.fr'),
  JWT_AUDIENCE: z.string().min(1).default('pawrise-api'),

  /** Routes `/v1/dev/...` (scénario de santé simulé). Défaut : actives hors production. */
  DEV_ROUTES: bool.optional(),
  /** Jeton partagé des routes `/internal` (chatbot). Vide = pas de contrôle ; obligatoire en production. */
  INTERNAL_TOKEN: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  /**
   * Jeton de pawrise-auth pour purger un compte supprimé (`DELETE /internal/owners/{userId}`). Distinct
   * d'INTERNAL_TOKEN : le chatbot ne peut rien effacer. Vide = route fermée (401), même en dev.
   */
  ACCOUNT_PURGE_TOKEN: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),

  /** Annuaire des comptes de pawrise-auth (noms et e-mails des co-propriétaires, invitations). */
  AUTH_INTERNAL_URL: z
    .url()
    .default('http://localhost:8200/internal')
    .transform((v) => v.replace(/\/+$/, '')),
  /** Jeton de service de l'annuaire : même valeur que USER_DIRECTORY_TOKEN de pawrise-auth. */
  USER_DIRECTORY_TOKEN: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  /** pawrise-assistant (Chat IA, `POST /v1/turns`). */
  ASSISTANT_URL: z
    .url()
    .default('http://localhost:8100')
    .transform((v) => v.replace(/\/+$/, '')),

  /** Derrière Traefik / Cloudflare : nombre de proxys de confiance pour lire l'IP du client. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
});

export type Env = Omit<z.infer<typeof envSchema>, 'DEV_ROUTES'> & { DEV_ROUTES: boolean };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Configuration invalide :\n  ${details}`);
  }
  const data = parsed.data;
  const production = data.NODE_ENV === 'production';
  if (production && data.DEV_ROUTES) {
    throw new Error('Configuration invalide : DEV_ROUTES est interdit en production.');
  }
  if (production && (!data.INTERNAL_TOKEN || data.INTERNAL_TOKEN.length < 32)) {
    throw new Error(
      'Configuration invalide : INTERNAL_TOKEN (32 caractères minimum) est obligatoire en production.',
    );
  }
  if (production && (!data.ACCOUNT_PURGE_TOKEN || data.ACCOUNT_PURGE_TOKEN.length < 32)) {
    throw new Error(
      'Configuration invalide : ACCOUNT_PURGE_TOKEN (32 caractères minimum) est obligatoire en production.',
    );
  }
  if (data.ACCOUNT_PURGE_TOKEN && data.ACCOUNT_PURGE_TOKEN === data.INTERNAL_TOKEN) {
    throw new Error("Configuration invalide : ACCOUNT_PURGE_TOKEN doit être différent d'INTERNAL_TOKEN.");
  }
  return { ...data, DEV_ROUTES: data.DEV_ROUTES ?? !production };
}

export const ENV = Symbol('ENV');
