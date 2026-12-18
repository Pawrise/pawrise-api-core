import { Injectable, Logger } from '@nestjs/common';
import { Errors, ValidationError } from '../../domain/errors';
import { blockingDetail, planOwnerPurge } from '../../domain/owner-purge';
import { Clock } from '../../infra/clock';
import { PhotoStorage } from '../../infra/photo-storage';
import { PrismaService } from '../../infra/prisma.service';
import { DELETED_OWNER_RETENTION_MS, lockOwner } from '../shared/deleted-owners';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PurgeResult {
  erasedPets: number;
  leftPets: number;
  releasedCollars: number;
  removedPhotos: number;
}

/**
 * Efface tout ce que l'APP-DB garde d'un compte supprimé dans pawrise-auth (D17, RGPD art. 17).
 * Une seule transaction : soit tout est effacé, soit rien (409 ou panne) et pawrise-auth garde le compte.
 * Idempotente : un compte déjà purgé (ou inconnu) donne le même résultat, sans erreur.
 */
@Injectable()
export class AccountPurgeService {
  private readonly logger = new Logger(AccountPurgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: PhotoStorage,
    private readonly clock: Clock,
  ) {}

  async purge(rawUserId: string): Promise<PurgeResult> {
    if (!UUID.test(rawUserId)) throw ValidationError.field('userId', 'INVALID_USER_ID');
    const userId = rawUserId.toLowerCase();

    const result = await this.prisma.$transaction(
      async (tx) => {
        await lockOwner(tx, userId);
        const links = await tx.petOwner.findMany({
          where: { userId },
          select: {
            role: true,
            pet: {
              select: {
                id: true,
                name: true,
                photo: true,
                _count: { select: { owners: true } },
                collarAssignments: { where: { unassignedAt: null }, select: { serialNumber: true } },
              },
            },
          },
        });
        const plan = planOwnerPurge(
          links.map((l) => ({ ...l.pet, role: l.role, ownerCount: l.pet._count.owners })),
        );
        if (plan.blocking.length > 0) throw Errors.chiefTransferRequired(blockingDetail(plan.blocking));

        // Colliers des chiens effacés : libérés (RG81, inactifs) pour être associés à un autre chien.
        const serials = plan.erase.flatMap((p) => p.collarAssignments.map((a) => a.serialNumber));
        if (serials.length > 0) {
          await tx.collar.updateMany({
            where: { serialNumber: { in: serials }, status: 'active' },
            data: { status: 'inactive' },
          });
        }
        // Cascade en base : races, propriétaires, affectations de collier, carnet de santé, scénario simulé.
        const eraseIds = plan.erase.map((p) => p.id);
        if (eraseIds.length > 0) await tx.pet.deleteMany({ where: { id: { in: eraseIds } } });
        // Chiens partagés dont le compte est second : seul son lien disparaît (RG16).
        await tx.petOwner.deleteMany({ where: { userId } });
        // Données liées au compte sans clé étrangère (E1) : ses notifications, fils de chat, invitations envoyées.
        await tx.notification.deleteMany({ where: { userId } });
        await tx.conversation.deleteMany({ where: { userId } });
        await tx.invitation.deleteMany({ where: { userId } });

        // Ses jetons d'accès encore valides sont refusés à partir de maintenant (cf. AuthGuard).
        const now = this.clock.now();
        await tx.deletedOwner.upsert({
          where: { userId },
          create: { userId, deletedAt: now },
          update: {},
        });
        await tx.deletedOwner.deleteMany({
          where: { deletedAt: { lt: new Date(now.getTime() - DELETED_OWNER_RETENTION_MS) } },
        });

        // Fichiers effacés avant la validation : si l'un résiste, la transaction est annulée et pawrise-auth
        // réessaiera ; l'inverse laisserait des photos sans plus aucune trace de leur nom en base.
        const files = plan.erase.map((p) => p.photo).filter((f): f is string => this.photos.isStoredFile(f));
        for (const file of files) await this.photos.removeOrFail(file);

        return {
          erasedPets: eraseIds.length,
          leftPets: plan.leave.length,
          releasedCollars: serials.length,
          removedPhotos: files.length,
        };
      },
      { timeout: 15_000 },
    );

    this.logger.log(
      `Compte ${userId} purgé : ${result.erasedPets} chien(s) effacé(s), ${result.leftPets} partage(s) quitté(s), ` +
        `${result.releasedCollars} collier(s) libéré(s), ${result.removedPhotos} photo(s) supprimée(s)`,
    );
    return result;
  }
}
