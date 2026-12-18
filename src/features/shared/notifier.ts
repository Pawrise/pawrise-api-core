import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';

type Tx = Prisma.TransactionClient | PrismaService;

export type NotificationKind = 'health' | 'map' | 'reminder' | 'vet';

/**
 * Crée les notifications d'un événement : une ligne par propriétaire du chien (D4, RG35, RG50),
 * chacun avec son propre « lu ».
 */
@Injectable()
export class Notifier {
  constructor(private readonly prisma: PrismaService) {}

  async toAllOwners(
    petId: string,
    kind: NotificationKind,
    title: string,
    links: { alertId?: string; reminderId?: string } = {},
    tx: Tx = this.prisma,
  ): Promise<void> {
    const owners = await tx.petOwner.findMany({ where: { petId }, select: { userId: true } });
    if (owners.length === 0) return;
    await tx.notification.createMany({
      data: owners.map((o) => ({
        type: kind,
        title,
        userId: o.userId,
        petId,
        alertId: links.alertId ?? null,
        reminderId: links.reminderId ?? null,
      })),
    });
  }
}
