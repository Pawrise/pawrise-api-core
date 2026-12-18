// `npm run db:seed:demo` : jeu de démonstration de la maquette, jamais en production. Idempotent (recréé à chaque
// lancement). Les comptes vivent dans pawrise-auth (`npm run db:seed` là-bas) avec ces mêmes identifiants.
//
// Camille Laurent : cheffe de Nala (Léa Moreau seconde) et de Rex ; Léa voit Nala.
// Nala : deux zones, trois rappels (dont un à moins de 24 h → notification au premier affichage), une sortie
// de zone d'hier déjà lue, une invitation en attente. Rex : scénario de santé normal, sans zone.
import '../load-env';
import { PrismaClient } from '@prisma/client';
import { offset } from '../domain/location-simulation';
import { uuid7 } from '../domain/uuid7';
import { seedDevCollars, seedReferenceData } from './reference-data';

export const DEMO_USERS = {
  camille: '0b7d6c1e-4a52-4f0e-9d6b-1c2a3e4f5a61',
  lea: '0b7d6c1e-4a52-4f0e-9d6b-1c2a3e4f5a62',
} as const;

const HOME = { latitude: 48.856613, longitude: 2.352222 };
const DAY = 24 * 3600 * 1000;

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('Pas de données de démo en production.');
  const prisma = new PrismaClient();
  try {
    await seedReferenceData(prisma);
    await seedDevCollars(prisma);
    const users = Object.values(DEMO_USERS);
    const now = Date.now();

    await prisma.$transaction(async (tx) => {
      // Repart de zéro : chiens des comptes de démo (cascade : races, colliers, rappels, zones, alertes…).
      const old = await tx.pet.findMany({
        where: { owners: { some: { userId: { in: users } } } },
        select: { id: true },
      });
      await tx.pet.deleteMany({ where: { id: { in: old.map((p) => p.id) } } });
      await tx.notification.deleteMany({ where: { userId: { in: users } } });
      await tx.conversation.deleteMany({ where: { userId: { in: users } } });
      await tx.invitation.deleteMany({ where: { userId: { in: users } } });
      await tx.collar.updateMany({
        where: { serialNumber: { in: ['PW-DEMO08', 'PW-DEMO09'] } },
        data: { status: 'active', activatedAt: new Date(now - 90 * DAY) },
      });

      const nala = await tx.pet.create({
        data: {
          name: 'Nala',
          sex: 'female',
          birthDate: new Date('2023-04-12'),
          height: 55,
          photo: 'sample_1',
          speciesCode: 'dog',
          breeds: { create: { breedCode: 'golden_retriever', isPrimary: true } },
          owners: { create: [{ userId: DEMO_USERS.camille, role: 'chief' }, { userId: DEMO_USERS.lea }] },
          healthEntries: {
            create: { type: 'weighing', entryDate: new Date(now - 10 * DAY), label: 'Pesée', weight: 28 },
          },
          collarAssignments: { create: { serialNumber: 'PW-DEMO08', assignedAt: new Date(now - 90 * DAY) } },
          simulation: { create: { scenario: 'normal' } },
        },
      });
      const rex = await tx.pet.create({
        data: {
          name: 'Rex',
          sex: 'male',
          birthDate: new Date('2019-09-03'),
          height: 52,
          photo: 'sample_2',
          speciesCode: 'dog',
          medicalNotes: 'Allergie au poulet.',
          breeds: { create: { breedCode: 'australian_shepherd', isPrimary: true } },
          owners: { create: { userId: DEMO_USERS.camille, role: 'chief' } },
          healthEntries: {
            create: { type: 'weighing', entryDate: new Date(now - 20 * DAY), label: 'Pesée', weight: 24.5 },
          },
          collarAssignments: { create: { serialNumber: 'PW-DEMO09', assignedAt: new Date(now - 60 * DAY) } },
          simulation: { create: { scenario: 'normal' } },
        },
      });

      // Zones de Nala : la maison d'abord (position simulée), puis le parc (≈ 200 m au nord-ouest), à l'échelle
      // de la carte de la maquette (1,5 unité = 1 m).
      await tx.geoZone.create({
        data: {
          petId: nala.id,
          name: 'Maison',
          emoji: '🏡',
          type: 'safe',
          centerLatitude: HOME.latitude,
          centerLongitude: HOME.longitude,
          radius: 100,
          id: uuid7(now - 2000),
        },
      });
      const parkCenter = offset(HOME, 147, -141);
      const park = await tx.geoZone.create({
        data: {
          petId: nala.id,
          name: 'Parc à chiens',
          emoji: '🌳',
          type: 'safe',
          centerLatitude: parkCenter.latitude,
          centerLongitude: parkCenter.longitude,
          radius: 80,
          id: uuid7(now - 1000),
        },
      });

      await tx.reminder.createMany({
        data: [
          {
            petId: nala.id,
            type: 'vaccine',
            label: 'Rappel vaccin rage',
            dueAt: new Date(now + 20 * 3600 * 1000),
          },
          { petId: nala.id, type: 'treatment', label: 'Antiparasitaire', dueAt: new Date(now - 3 * DAY) },
          {
            petId: nala.id,
            type: 'other',
            label: 'Toilettage',
            dueAt: new Date(now - 30 * DAY),
            doneAt: new Date(now - 29 * DAY),
          },
          { petId: rex.id, type: 'vaccine', label: 'Vaccin CHPL', dueAt: new Date(now + 21 * DAY) },
        ],
      });

      // Sortie du parc hier, revenue depuis : alerte acquittée, notification déjà lue par Camille.
      const exit = await tx.alert.create({
        data: {
          petId: nala.id,
          zoneId: park.id,
          type: 'zone_exit',
          severity: 'warning',
          dataScope: 'location',
          explanation: 'Nala a quitté la zone Parc à chiens.',
          triggeredAt: new Date(now - DAY),
          acknowledgedAt: new Date(now - DAY + 600_000),
        },
      });
      await tx.notification.createMany({
        data: [
          {
            type: 'map',
            title: 'Nala a quitté la zone Parc à chiens',
            userId: DEMO_USERS.camille,
            petId: nala.id,
            alertId: exit.id,
            createdAt: new Date(now - DAY),
            readAt: new Date(now - DAY + 300_000),
          },
          {
            type: 'map',
            title: 'Nala a quitté la zone Parc à chiens',
            userId: DEMO_USERS.lea,
            petId: nala.id,
            alertId: exit.id,
            createdAt: new Date(now - DAY),
          },
        ],
      });

      await tx.invitation.create({
        data: { petId: nala.id, userId: DEMO_USERS.camille, invitedEmail: 'marc.dubois@email.com' },
      });
    });
    console.log('Démo : Nala (Camille cheffe, Léa seconde) et Rex (Camille) créés.');
  } finally {
    await prisma.$disconnect();
  }
}

void main();
