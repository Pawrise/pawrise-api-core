import { blockingDetail, planOwnerPurge, type OwnedPet } from './owner-purge';

const pet = (id: string, role: string, ownerCount: number, name = id): OwnedPet => ({
  id,
  name,
  role,
  ownerCount,
});

describe('purge d’un compte supprimé (D17)', () => {
  it('seul propriétaire : chien effacé, qu’il soit chef ou (donnée incohérente) second', () => {
    const plan = planOwnerPurge([pet('a', 'chief', 1), pet('b', 'secondary', 1)]);
    expect(plan.erase.map((p) => p.id)).toEqual(['a', 'b']);
    expect(plan.leave).toEqual([]);
    expect(plan.blocking).toEqual([]);
  });

  it('second d’un chien partagé : quitte seulement le partage (RG16)', () => {
    const plan = planOwnerPurge([pet('a', 'secondary', 2)]);
    expect(plan.leave.map((p) => p.id)).toEqual(['a']);
    expect(plan.erase).toEqual([]);
  });

  it('chef d’un chien partagé : bloquant (CHIEF_TRANSFER_REQUIRED)', () => {
    const plan = planOwnerPurge([pet('a', 'chief', 3), pet('b', 'chief', 1)]);
    expect(plan.blocking.map((p) => p.id)).toEqual(['a']);
    expect(plan.erase.map((p) => p.id)).toEqual(['b']);
  });

  it('aucun chien : rien à faire', () => {
    expect(planOwnerPurge([])).toEqual({ erase: [], leave: [], blocking: [] });
  });

  it('detail du 409 : noms triés, séparés par des virgules', () => {
    expect(blockingDetail([pet('1', 'chief', 2, 'Oslo'), pet('2', 'chief', 2, 'Éclair')])).toBe(
      'Éclair, Oslo',
    );
  });
});
