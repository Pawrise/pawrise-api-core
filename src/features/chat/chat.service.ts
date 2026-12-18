import { Injectable } from '@nestjs/common';
import type { Message } from '@prisma/client';
import { Errors, ValidationError } from '../../domain/errors';
import { INDICATORS, simulateHealth, type IndicatorCode } from '../../domain/health-simulation';
import { isoSeconds } from '../../domain/location-simulation';
import { Assistant } from '../../infra/assistant';
import { PrismaService } from '../../infra/prisma.service';
import { Pets, scenarioOf } from '../shared/pets';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Tours d'historique envoyés à l'assistant (sans état). */
const HISTORY_TURNS = 10;

/** Schéma `ChatMessage` du contrat. */
export interface ChatMessageDto {
  id: string;
  role: 'owner' | 'ai' | 'vet';
  content: string;
  sentAt: string;
  quickReplies: string[];
}

/** Chat IA (D12 : un fil par chien et par propriétaire, RG53). Pas d'escalade au sprint 1 (D11). */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: Pets,
    private readonly assistant: Assistant,
  ) {}

  async list(
    userId: string,
    petId: string,
    limit: number,
    cursor?: string,
  ): Promise<{ items: ChatMessageDto[]; nextCursor: string | null }> {
    await this.pets.getForUser(petId, userId);
    const conversation = await this.latest(userId, petId);
    if (!conversation) return { items: [], nextCursor: null };
    const before = cursor ? await this.cursorMessage(conversation.id, cursor) : null;
    const rows = await this.prisma.message.findMany({
      where: {
        conversationId: conversation.id,
        ...(before
          ? { OR: [{ sentAt: { lt: before.sentAt } }, { sentAt: before.sentAt, id: { lt: before.id } }] }
          : {}),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map(toDto),
      nextCursor: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
    };
  }

  /** Le message est enregistré avant d'appeler l'IA : en cas de 503, il reste dans le fil. */
  async send(
    userId: string,
    petId: string,
    content: string,
  ): Promise<{ sent: ChatMessageDto; reply: ChatMessageDto }> {
    await this.pets.getForUser(petId, userId);
    const conversationId = await this.conversationId(userId, petId);
    const previous = await this.prisma.message.findMany({
      where: { conversationId, sentAt: { lte: new Date() } },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: HISTORY_TURNS,
    });
    const sent = await this.prisma.message.create({
      data: { conversationId, senderRole: 'owner', content },
    });
    const text = await this.assistant.reply({
      threadId: conversationId,
      turnId: sent.id,
      petRef: petId,
      message: content,
      history: previous
        .reverse()
        .filter((m) => m.senderRole !== 'vet')
        .map((m) => ({
          role: m.senderRole === 'owner' ? ('owner' as const) : ('assistant' as const),
          content: m.content,
        })),
    });
    const reply = await this.prisma.message.create({
      data: { conversationId, senderRole: 'ai', content: text, quickReplies: [] },
    });
    return { sent: toDto(sent), reply: toDto(reply) };
  }

  /** Message de Pawrise qui pose le contexte d'une alerte (ou d'un indicateur à surveiller). */
  async context(
    userId: string,
    petId: string,
    input: { alertId?: string; indicator?: string },
  ): Promise<ChatMessageDto> {
    const hasAlert = input.alertId !== undefined;
    const hasIndicator = input.indicator !== undefined;
    if (hasAlert === hasIndicator) throw ValidationError.field('body', 'REQUIRED');
    const pet = await this.pets.getForUser(petId, userId);

    let content: string;
    let quickReplies: string[];
    if (hasAlert) {
      const alert = UUID.test(input.alertId!)
        ? await this.prisma.alert.findFirst({ where: { id: input.alertId, petId }, include: { zone: true } })
        : null;
      if (!alert) throw Errors.alertNotFound();
      if (alert.type === 'zone_exit') {
        const zone = alert.zone ? ` ${alert.zone.name}` : '';
        content = `${pet.name} a quitté la zone de sécurité${zone}. La dernière position reçue est hors de cette zone.`;
        quickReplies = [`Où est ${pet.name} ?`, 'Que dois-je faire ?'];
      } else {
        content = `${alert.explanation} Consultez les indicateurs ou préparez un rendez-vous vétérinaire.`;
        quickReplies = ['Voir les données', 'Que dois-je faire ?'];
      }
    } else {
      if (!(INDICATORS as readonly string[]).includes(input.indicator!)) {
        throw ValidationError.field('indicator', 'INVALID_VALUE');
      }
      const indicator = simulateHealth(pet.name, scenarioOf(pet)).indicators[
        input.indicator as IndicatorCode
      ];
      content = `${indicator.message} Que souhaitez-vous savoir ?`;
      quickReplies = ['Est-ce grave ?', 'Que dois-je faire ?'];
    }

    const conversationId = await this.conversationId(userId, petId);
    const message = await this.prisma.message.create({
      data: { conversationId, senderRole: 'ai', content, quickReplies },
    });
    return toDto(message);
  }

  private latest(userId: string, petId: string) {
    return this.prisma.conversation.findFirst({ where: { userId, petId }, orderBy: { startedAt: 'desc' } });
  }

  /** Mon fil le plus récent pour ce chien, créé au premier message (RG53). */
  private async conversationId(userId: string, petId: string): Promise<string> {
    const existing = await this.latest(userId, petId);
    if (existing) return existing.id;
    return (await this.prisma.conversation.create({ data: { userId, petId } })).id;
  }

  private async cursorMessage(conversationId: string, cursor: string): Promise<Message> {
    const message = UUID.test(cursor)
      ? await this.prisma.message.findFirst({ where: { id: cursor, conversationId } })
      : null;
    if (!message) throw ValidationError.field('cursor', 'INVALID_CURSOR');
    return message;
  }
}

function toDto(m: Message): ChatMessageDto {
  return {
    id: m.id,
    role: m.senderRole as ChatMessageDto['role'],
    content: m.content,
    sentAt: isoSeconds(m.sentAt),
    quickReplies: Array.isArray(m.quickReplies) ? (m.quickReplies as string[]) : [],
  };
}
