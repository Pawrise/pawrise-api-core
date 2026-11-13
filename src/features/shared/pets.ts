import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Errors } from '../../domain/errors';
import { formatCalendarDate, isSamplePhoto, type Sex } from '../../domain/pet-rules';
import type { Scenario } from '../../domain/health-simulation';
import { PhotoStorage } from '../../infra/photo-storage';
import { PrismaService } from '../../infra/prisma.service';
import type { PetDto } from './pet.dto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tout ce qu'il faut pour construire le `Pet` du contrat, en une requête. */
function petInclude(userId: string | null) {
  return {
    breeds: { include: { breed: true } },
    owners: userId ? { where: { userId } } : { where: { role: 'chief' } },
    collarAssignments: { where: { unassignedAt: null }, take: 1 },
    healthEntries: { where: { type: 'weighing' }, orderBy: { entryDate: 'desc' }, take: 1 },
    simulation: true,
  } satisfies Prisma.PetInclude;
}

export type LoadedPet = Prisma.PetGetPayload<{ include: ReturnType<typeof petInclude> }>;

/**
 * Accès aux chiens, toujours filtré sur l'utilisateur : le chien d'un autre compte est simplement
 * introuvable (404 `PET_NOT_FOUND`, convention 4), qu'il existe ou non.
 */
@Injectable()
export class Pets {
  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: PhotoStorage,
  ) {}

  async listForUser(userId: string): Promise<LoadedPet[]> {
    return this.prisma.pet.findMany({
      where: { owners: { some: { userId } } },
      include: petInclude(userId),
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  /** Chien dont `userId` est propriétaire (chef ou second), sinon 404. */
  async getForUser(petId: string, userId: string): Promise<LoadedPet> {
    if (!UUID.test(petId)) throw Errors.petNotFound();
    const pet = await this.prisma.pet.findFirst({
      where: { id: petId, owners: { some: { userId } } },
      include: petInclude(userId),
    });
    if (!pet) throw Errors.petNotFound();
    return pet;
  }

  /** Chien sans contrôle d'utilisateur : routes internes (service à service) uniquement. */
  async getInternal(petId: string): Promise<LoadedPet> {
    if (!UUID.test(petId)) throw Errors.petNotFound();
    const pet = await this.prisma.pet.findUnique({ where: { id: petId }, include: petInclude(null) });
    if (!pet) throw Errors.petNotFound();
    return pet;
  }

  toDto(pet: LoadedPet): PetDto {
    const photo = pet.photo;
    return {
      id: pet.id,
      name: pet.name,
      photoUrl: this.photos.isStoredFile(photo) ? this.photos.url(photo) : null,
      photoSample: isSamplePhoto(photo) ? photo : null,
      birthDate: pet.birthDate ? formatCalendarDate(pet.birthDate) : null,
      sex: pet.sex as Sex,
      breeds: orderedBreeds(pet),
      weightKg: weightKg(pet),
      heightCm: pet.height === null ? null : Number(pet.height),
      medicalNotes: pet.medicalNotes,
      myRole: pet.owners[0]?.role === 'chief' ? 'chief' : 'secondary',
      collarSerial: pet.collarAssignments[0]?.serialNumber ?? null,
    };
  }
}

/** Race principale en premier (`pet_breed.is_primary`), puis les autres par nom. */
export function orderedBreeds(pet: LoadedPet): { code: string; name: string }[] {
  return [...pet.breeds]
    .sort(
      (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.breed.name.localeCompare(b.breed.name, 'fr'),
    )
    .map((pb) => ({ code: pb.breed.code, name: pb.breed.name }));
}

/** Dernière pesée du carnet (RG8). */
export function weightKg(pet: LoadedPet): number | null {
  const weight = pet.healthEntries[0]?.weight;
  return weight === null || weight === undefined ? null : Number(weight);
}

export function scenarioOf(pet: LoadedPet): Scenario {
  return pet.simulation?.scenario === 'anomaly' ? 'anomaly' : 'normal';
}
