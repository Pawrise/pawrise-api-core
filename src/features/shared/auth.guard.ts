import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import { UnauthorizedError } from '../../domain/errors';
import { AccessTokens, type AccessClaims } from '../../infra/jwt/access-tokens';

type AuthedRequest = Request & { auth?: AccessClaims };

/** Exige `Authorization: Bearer <jeton d'accès de pawrise-auth>`. L'utilisateur est le `sub` du jeton. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly accessTokens: AccessTokens) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token, extra] = (req.header('authorization') ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token || extra !== undefined) throw new UnauthorizedError();
    req.auth = await this.accessTokens.verify(token);
    return true;
  }
}

/** Identifiant (pawrise-auth) de l'utilisateur connecté, posé par `AuthGuard`. */
export const CurrentUserId = createParamDecorator((_: unknown, context: ExecutionContext): string => {
  const auth = context.switchToHttp().getRequest<AuthedRequest>().auth;
  if (!auth) throw new UnauthorizedError();
  return auth.userId;
});
