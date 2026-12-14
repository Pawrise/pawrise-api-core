/**
 * D17 / openapi `DELETE /me` : ce que devient chaque chien d'un compte supprimé dans pawrise-auth.
 * - seul propriétaire : le chien et toutes ses données sont effacés, son collier est libéré (US-35) ;
 * - second d'un chien partagé : seul son lien *posséder* disparaît (RG16, US-36) ;
 * - chef d'un chien partagé : rien n'est effacé, 409 `CHIEF_TRANSFER_REQUIRED` (RG73, RG74).
 */
export interface OwnedPet {
  id: string;
  name: string;
  role: string;
  /** Propriétaires du chien, ce compte compris. */
  ownerCount: number;
}

export interface PurgePlan<P extends OwnedPet> {
  /** Chiens dont ce compte est le seul propriétaire : effacés. */
  erase: P[];
  /** Chiens partagés dont ce compte est second : il quitte le partage. */
  leave: P[];
  /** Chiens partagés dont ce compte est chef : la suppression est refusée. */
  blocking: P[];
}

export function planOwnerPurge<P extends OwnedPet>(pets: readonly P[]): PurgePlan<P> {
  const plan: PurgePlan<P> = { erase: [], leave: [], blocking: [] };
  for (const pet of pets) {
    if (pet.ownerCount <= 1) plan.erase.push(pet);
    else if (pet.role === 'chief') plan.blocking.push(pet);
    else plan.leave.push(pet);
  }
  return plan;
}

/** `detail` du 409 : les chiens concernés, par nom (exemple du contrat : `"Nala"`). */
export function blockingDetail(pets: readonly OwnedPet[]): string {
  return pets
    .map((p) => p.name)
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .join(', ');
}
