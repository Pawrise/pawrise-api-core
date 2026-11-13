import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { ENV, type Env } from '../../config/env';
import { UnauthorizedError } from '../../domain/errors';

/**
 * Routes `/internal` (service à service). Jeton partagé facultatif en dev, obligatoire en production
 * (vérifié par loadEnv) : `X-Internal-Token: <jeton>` ou `Authorization: Bearer <jeton>`.
 * Ces routes ne doivent jamais être routées depuis l'extérieur (Traefik : pas de règle vers /internal).
 */
@Injectable()
export class InternalTokenGuard implements CanActivate {
  private readonly expected?: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.expected = env.INTERNAL_TOKEN ? digest(env.INTERNAL_TOKEN) : undefined;
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.expected) return true;
    const req = context.switchToHttp().getRequest<Request>();
    const bearer = /^Bearer (.+)$/i.exec(req.header('authorization') ?? '')?.[1];
    const presented = req.header('x-internal-token') ?? bearer;
    if (!presented || !timingSafeEqual(digest(presented), this.expected)) throw new UnauthorizedError();
    return true;
  }
}

const digest = (value: string) => createHash('sha256').update(value).digest();
