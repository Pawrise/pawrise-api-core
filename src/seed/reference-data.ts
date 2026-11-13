import type { PrismaClient } from '@prisma/client';

/**
 * Données d'amorçage. Races : celles que proposent les apps à la saisie (iOS `DogCatalog.breeds`, ordre du
 * prototype ; Android les lit depuis `GET /breeds`), plus quelques races courantes. « Croisé » est une race
 * comme les autres (code `mixed`, RG85) ; « Je ne sais pas » n'en est pas une (liste vide côté API).
 */
export const SPECIES = [{ code: 'dog', name: 'Chien' }];

export const BREED_TYPES = [
  { code: 'purebred', name: 'Race pure' },
  { code: 'mixed', name: 'Croisé' },
];

export const BREEDS: { code: string; name: string; typeCode: 'purebred' | 'mixed' }[] = [
  { code: 'mixed', name: 'Croisé', typeCode: 'mixed' },
  // Liste des apps
  { code: 'akita_inu', name: 'Akita Inu', typeCode: 'purebred' },
  { code: 'beagle', name: 'Beagle', typeCode: 'purebred' },
  { code: 'german_shepherd', name: 'Berger Allemand', typeCode: 'purebred' },
  { code: 'australian_shepherd', name: 'Berger Australien', typeCode: 'purebred' },
  { code: 'border_collie', name: 'Border Collie', typeCode: 'purebred' },
  { code: 'french_bulldog', name: 'Bouledogue Français', typeCode: 'purebred' },
  { code: 'poodle', name: 'Caniche', typeCode: 'purebred' },
  { code: 'chihuahua', name: 'Chihuahua', typeCode: 'purebred' },
  { code: 'golden_retriever', name: 'Golden Retriever', typeCode: 'purebred' },
  { code: 'siberian_husky', name: 'Husky Sibérien', typeCode: 'purebred' },
  // Races courantes en France
  { code: 'belgian_malinois', name: 'Berger Belge Malinois', typeCode: 'purebred' },
  { code: 'bernese_mountain', name: 'Bouvier Bernois', typeCode: 'purebred' },
  { code: 'cavalier_king', name: 'Cavalier King Charles', typeCode: 'purebred' },
  { code: 'english_cocker', name: 'Cocker Anglais', typeCode: 'purebred' },
  { code: 'jack_russell', name: 'Jack Russell Terrier', typeCode: 'purebred' },
  { code: 'labrador_retriever', name: 'Labrador Retriever', typeCode: 'purebred' },
  { code: 'shih_tzu', name: 'Shih Tzu', typeCode: 'purebred' },
  { code: 'staffordshire', name: 'Staffordshire Bull Terrier', typeCode: 'purebred' },
  { code: 'dachshund', name: 'Teckel', typeCode: 'purebred' },
  { code: 'yorkshire_terrier', name: 'Yorkshire Terrier', typeCode: 'purebred' },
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
