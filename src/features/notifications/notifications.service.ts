import { Injectable } from '@nestjs/common';
import type { Notification, Prisma } from '@prisma/client';
import { Errors, ValidationError } from '../../domain/errors';
import { isoSeconds } from '../../domain/location-simulation';
import { Clock } from '../../infra/clock';
import { PrismaService } from '../../infra/prisma.service';
import type { NotificationKind } from '../shared/notifier';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** US-16 : une échéance à moins de 24 h crée une notification « Soin à prévoir ». */
const DUE_SOON_MS = 24 * 3600 * 1000;

/** Schéma `Notification` du contrat. */
export interface NotificationDto {
  id: string;
  petId: string | null;
  kind: NotificationKind;
  title: string;
  createdAt: string;
  read: boolean;
  alertId: string | null;
  reminderId: string | null;
}

/** Notifications (D4 : une ligne par destinataire, « lu » propre à chacun). */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async list(
    userId: string,
    options: { unread: boolean; limit: number; cursor?: string },
  ): Promise<{ items: NotificationDto[]; nextCursor: string | null; unreadCount: number }> {
    await this.notifyDueReminders(userId);
    const after = options.cursor ? decodeCursor(options.cursor) : null;
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(options.unread ? { readAt: null } : {}),
      ...(after
        ? {
            OR: [
              { createdAt: { lt: after.createdAt } },
              { createdAt: after.createdAt, id: { lt: after.id } },
            ],
          }
        : {}),
    };
    const [rows, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: options.limit + 1,
      }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    const page = rows.slice(0, options.limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toDto),
      nextCursor: rows.length > options.limit && last ? encodeCursor(last) : null,
      unreadCount,
    };
  }

  async setRead(userId: string, notificationId: string, read: boolean): Promise<NotificationDto> {
    if (!UUID.test(notificationId)) throw Errors.notificationNotFound();
    const found = await this.prisma.notification.findFirst({ where: { id: notificationId, userId } });
    if (!found) throw Errors.notificationNotFound();
    const updated = await this.prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: read ? (found.readAt ?? this.clock.now()) : null },
    });
    return toDto(updated);
  }

  async readAll(userId: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: this.clock.now() },
    });
  }

  /**
   * US-16, sans tâche planifiée au premier jet : à la lecture de la liste, chaque rappel non fait de mes chiens
   * dont l'échéance tombe dans les 24 h me crée une notification, une seule fois.
   */
  private async notifyDueReminders(userId: string): Promise<void> {
    const now = this.clock.now();
    const due = await this.prisma.reminder.findMany({
      where: {
        doneAt: null,
        dueAt: { lte: new Date(now.getTime() + DUE_SOON_MS) },
        pet: { owners: { some: { userId } } },
        notifications: { none: { userId } },
      },
      include: { pet: { select: { name: true } } },
    });
    if (due.length === 0) return;
    await this.prisma.notification.createMany({
      data: due.map((r) => ({
        type: 'reminder',
        title: `Soin à prévoir pour ${r.pet.name} : ${r.label}`,
        userId,
        petId: r.petId,
        reminderId: r.id,
      })),
    });
  }
}

function toDto(n: Notification): NotificationDto {
  return {
    id: n.id,
    petId: n.petId,
    kind: n.type as NotificationKind,
    title: n.title,
    createdAt: isoSeconds(n.createdAt),
    read: n.readAt !== null,
    alertId: n.alertId,
    reminderId: n.reminderId,
  };
}

function encodeCursor(n: Notification): string {
  return Buffer.from(`${n.createdAt.toISOString()}|${n.id}`).toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  const [date, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const createdAt = new Date(date ?? '');
  if (!id || !UUID.test(id) || Number.isNaN(createdAt.getTime()))
    throw ValidationError.field('cursor', 'INVALID_CURSOR');
  return { createdAt, id };
}
