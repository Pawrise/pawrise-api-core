import type { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/** Durée de garde d'un compte supprimé : bien plus que la durée de vie d'un jeton d'accès (15 min). */
export const DELETED_OWNER_RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Verrou transactionnel par compte (advisory lock) : la purge d'un compte et l'ajout d'un chien par ce même
 * compte ne peuvent pas se croiser, donc aucun chien ne peut être créé « pendant » la purge et lui échapper.
 */
export async function lockOwner(tx: Tx, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;
}

export async function isDeletedOwner(tx: Tx, userId: string): Promise<boolean> {
  return (await tx.deletedOwner.findUnique({ where: { userId }, select: { userId: true } })) !== null;
}
