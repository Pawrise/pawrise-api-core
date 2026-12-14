import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import { UnauthorizedError } from '../../domain/errors';
import { AccessTokens, type AccessClaims } from '../../infra/jwt/access-tokens';
import { PrismaService } from '../../infra/prisma.service';
import { isDeletedOwner } from './deleted-owners';

type AuthedRequest = Request & { auth?: AccessClaims };

/**
 * Exige `Authorization: Bearer <jeton d'accès de pawrise-auth>`. L'utilisateur est le `sub` du jeton.
 * Le jeton d'un compte supprimé (purgé, D17) est refusé même s'il n'a pas encore expiré.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly accessTokens: AccessTokens,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token, extra] = (req.header('authorization') ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token || extra !== undefined) throw new UnauthorizedError();
    const auth = await this.accessTokens.verify(token);
    if (await isDeletedOwner(this.prisma, auth.userId)) throw new UnauthorizedError();
    req.auth = auth;
    return true;
  }
}

/** Identifiant (pawrise-auth) de l'utilisateur connecté, posé par `AuthGuard`. */
export const CurrentUserId = createParamDecorator((_: unknown, context: ExecutionContext): string => {
  const auth = context.switchToHttp().getRequest<AuthedRequest>().auth;
  if (!auth) throw new UnauthorizedError();
  return auth.userId;
});
