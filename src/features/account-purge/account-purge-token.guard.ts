import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { ENV, type Env } from '../../config/env';
import { UnauthorizedError } from '../../domain/errors';

/**
 * Purge d'un compte (service à service, pawrise-auth uniquement) : `Authorization: Bearer <ACCOUNT_PURGE_TOKEN>`.
 * Fermée si le jeton n'est pas configuré, même en dev : la route efface des données. Un jeton d'accès
 * utilisateur ou le jeton du chatbot (INTERNAL_TOKEN) sont refusés. Le jeton n'est jamais journalisé.
 */
@Injectable()
export class AccountPurgeTokenGuard implements CanActivate {
  private readonly expected?: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.expected = env.ACCOUNT_PURGE_TOKEN ? digest(env.ACCOUNT_PURGE_TOKEN) : undefined;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const presented = /^Bearer (\S+)$/i.exec(req.header('authorization') ?? '')?.[1];
    // Empreintes SHA-256 : même longueur, comparaison en temps constant quelle que soit la valeur reçue.
    if (!this.expected || !presented || !timingSafeEqual(digest(presented), this.expected)) {
      throw new UnauthorizedError();
    }
    return true;
  }
}

const digest = (value: string) => createHash('sha256').update(value).digest();
