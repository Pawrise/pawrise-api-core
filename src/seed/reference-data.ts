import type { PrismaClient } from '@prisma/client';
import { FCI_BREEDS } from './breeds';

/**
 * Données d'amorçage. Races : nomenclature FCI complète avec les noms français d'usage (`breeds.ts`, généré par
 * `scripts/build-breeds`), plus quelques races hors FCI très répandues. Les codes historiques des apps sont gardés.
 * « Croisé » est une race comme les autres (code `mixed`, RG85) ; « Je ne sais pas » n'en est pas une (liste vide côté API).
 */
export const SPECIES = [{ code: 'dog', name: 'Chien' }];

export const BREED_TYPES = [
  { code: 'purebred', name: 'Race pure' },
  { code: 'mixed', name: 'Croisé' },
];

export const BREEDS: { code: string; name: string; typeCode: 'purebred' | 'mixed' }[] = [
  { code: 'mixed', name: 'Croisé', typeCode: 'mixed' },
  ...FCI_BREEDS.map(({ code, name, typeCode }) => ({ code, name, typeCode })),
];

/**
 * Stock de colliers de développement (D9 : en vrai, enregistrés par Pawrise avant la vente).
 * PW-ABC123 : collier de Nala dans l'app iOS ; PW-C28A4F, PW-8A4F2C : exemples du contrat et des tests Android.
 */
export const DEV_COLLARS = [
  'PW-ABC123',
  'PW-C28A4F',
  'PW-8A4F2C',
  ...Array.from({ length: 9 }, (_, i) => `PW-DEMO0${i + 1}`),
];

/** Référentiels (espèces, types, races). Idempotent : peut être relancé à chaque déploiement. */
export async function seedReferenceData(prisma: PrismaClient): Promise<void> {
  for (const s of SPECIES) {
    await prisma.species.upsert({ where: { code: s.code }, create: s, update: { name: s.name } });
  }
  for (const t of BREED_TYPES) {
    await prisma.breedType.upsert({ where: { code: t.code }, create: t, update: { name: t.name } });
  }
  for (const b of BREEDS) {
    await prisma.breed.upsert({
      where: { code: b.code },
      create: { ...b, speciesCode: 'dog' },
      update: { name: b.name, typeCode: b.typeCode },
    });
  }
}

/** Colliers de développement, jamais en production. N'écrase pas l'état d'un collier déjà présent. */
export async function seedDevCollars(prisma: PrismaClient): Promise<void> {
  await prisma.collar.createMany({
    data: DEV_COLLARS.map((serialNumber) => ({
      serialNumber,
      hardwareVersion: 'C2',
      firmwareVersion: '1.0.0',
    })),
    skipDuplicates: true,
  });
}
