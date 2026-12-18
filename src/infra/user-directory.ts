import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { Errors } from '../domain/errors';

/** Compte de pawrise-auth, tel que l'annuaire le donne : l'API-CORE ne garde que son identifiant (E1). */
export interface DirectoryUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

/** Annuaire des comptes (noms et e-mails des co-propriétaires, destinataire d'une invitation). */
export abstract class UserDirectory {
  /** Comptes trouvés parmi `ids` et `emails` (sans casse) ; les inconnus sont absents. 503 si injoignable. */
  abstract lookup(query: { ids?: string[]; emails?: string[] }): Promise<DirectoryUser[]>;
}

const TIMEOUT_MS = 3000;

/** `POST {AUTH_INTERNAL_URL}/users/lookup`, jeton de service en `Authorization: Bearer`. */
@Injectable()
export class HttpUserDirectory extends UserDirectory {
  private readonly logger = new Logger(HttpUserDirectory.name);

  constructor(@Inject(ENV) private readonly env: Env) {
    super();
  }

  async lookup(query: { ids?: string[]; emails?: string[] }): Promise<DirectoryUser[]> {
    if (!query.ids?.length && !query.emails?.length) return [];
    const token = this.env.USER_DIRECTORY_TOKEN;
    if (!token) {
      this.logger.error('USER_DIRECTORY_TOKEN absent : annuaire de pawrise-auth inaccessible.');
      throw Errors.directoryUnavailable();
    }
    try {
      const res = await fetch(`${this.env.AUTH_INTERNAL_URL}/users/lookup`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: query.ids ?? [], emails: query.emails ?? [] }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { items: DirectoryUser[] };
      return body.items;
    } catch (error) {
      this.logger.warn(`Annuaire de pawrise-auth injoignable : ${(error as Error).message}`);
      throw Errors.directoryUnavailable();
    }
  }
}
