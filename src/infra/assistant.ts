import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { Errors } from '../domain/errors';

export interface AssistantTurn {
  role: 'owner' | 'assistant';
  content: string;
}

/** Chat IA (pawrise-assistant, sans état : l'historique part avec chaque tour). */
export abstract class Assistant {
  /** Réponse vérifiée de l'assistant, ou 503 `AI_UNAVAILABLE`. */
  abstract reply(turn: {
    threadId: string;
    turnId: string;
    petRef: string;
    message: string;
    history: AssistantTurn[];
  }): Promise<string>;
}

const TIMEOUT_MS = 30_000;

/** `POST {ASSISTANT_URL}/v1/turns` (le rôle de « dialog » prévu par l'assistant). */
@Injectable()
export class HttpAssistant extends Assistant {
  private readonly logger = new Logger(HttpAssistant.name);

  constructor(@Inject(ENV) private readonly env: Env) {
    super();
  }

  async reply(turn: {
    threadId: string;
    turnId: string;
    petRef: string;
    message: string;
    history: AssistantTurn[];
  }): Promise<string> {
    try {
      const res = await fetch(`${this.env.ASSISTANT_URL}/v1/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          thread_id: turn.threadId,
          turn_id: turn.turnId,
          pet_ref: turn.petRef,
          user_message: turn.message,
          history: turn.history,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { response_text?: unknown };
      if (typeof body.response_text !== 'string' || !body.response_text) throw new Error('réponse vide');
      return body.response_text;
    } catch (error) {
      this.logger.warn(`pawrise-assistant injoignable : ${(error as Error).message}`);
      throw Errors.aiUnavailable();
    }
  }
}
