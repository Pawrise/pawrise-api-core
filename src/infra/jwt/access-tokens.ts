import { Inject, Injectable, Logger } from '@nestjs/common';
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { ENV, type Env } from '../../config/env';
import { AppError, UnauthorizedError } from '../../domain/errors';

/** Source des clés publiques des jetons d'accès : le JWKS de pawrise-auth (remplaçable en test). */
export const ACCESS_TOKEN_KEYS = Symbol('ACCESS_TOKEN_KEYS');

export function remoteAccessTokenKeys(env: Env): JWTVerifyGetKey {
  // Cache des clés 10 min ; un `kid` inconnu (rotation) relance la lecture, au plus toutes les 30 s.
  return createRemoteJWKSet(new URL(env.JWKS_URL), {
    timeoutDuration: 3000,
    cooldownDuration: 30_000,
    cacheMaxAge: 600_000,
  });
}

export interface AccessClaims {
  userId: string;
  role: 'owner' | 'vet';
}

/**
 * Vérifie un jeton d'accès émis par pawrise-auth (RS256, `typ: at+jwt`, RFC 9068) avec son JWKS.
 * L'algorithme, l'émetteur et l'audience sont fixés ici, jamais lus depuis le jeton.
 * Limite connue : la révocation immédiate (`ver` comparé à `token_version`) n'est vérifiable que par
 * pawrise-auth ; ici, un jeton reste valable jusqu'à son expiration (15 min).
 */
@Injectable()
export class AccessTokens {
  private readonly logger = new Logger(AccessTokens.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(ACCESS_TOKEN_KEYS) private readonly keys: JWTVerifyGetKey,
  ) {}

  async verify(token: string): Promise<AccessClaims> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.keys, {
        algorithms: ['RS256'],
        issuer: this.env.JWT_ISSUER,
        audience: this.env.JWT_AUDIENCE,
        typ: 'at+jwt',
        requiredClaims: ['sub', 'exp', 'iat'],
      }));
    } catch (e) {
      if (e instanceof errors.JWKSTimeout || !(e instanceof errors.JOSEError)) {
        // JWKS injoignable : ce n'est pas la faute du client, on ne répond pas 401.
        this.logger.warn(`JWKS indisponible (${this.env.JWKS_URL}) : ${(e as Error).message}`);
        throw new AppError(503, 'AUTH_UNAVAILABLE', 'Token verification unavailable');
      }
      throw new UnauthorizedError();
    }
    const role: unknown = payload.role;
    if (role !== 'owner' && role !== 'vet') throw new UnauthorizedError();
    if (typeof payload.sub !== 'string' || !UUID.test(payload.sub)) throw new UnauthorizedError();
    return { userId: payload.sub.toLowerCase(), role };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
