import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Errors, UnauthorizedError, ValidationError } from '../../domain/errors';
import { parseCalendarDate } from '../../domain/pet-rules';
import { Clock } from '../../infra/clock';
import { PhotoStorage } from '../../infra/photo-storage';
import { PrismaService } from '../../infra/prisma.service';
import type { PetDto } from '../shared/pet.dto';
import { isDeletedOwner, lockOwner } from '../shared/deleted-owners';
import { Pets } from '../shared/pets';
import type { CreatePetDto, UpdatePetDto } from './pet.dto';

type Tx = Prisma.TransactionClient;

/** Cas d'usage du tag « Animaux » : ajout, modification, suppression d'un chien. */
@Injectable()
export class PetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: Pets,
    private readonly photos: PhotoStorage,
    private readonly clock: Clock,
  ) {}

  /**
   * Le créateur devient propriétaire chef (RG73), dans la même transaction que le chien. Verrou du compte :
   * un ajout en vol pendant la purge de ce compte (D17) attend la fin de la purge, puis est refusé.
   */
  async create(userId: string, dto: CreatePetDto): Promise<PetDto> {
    const breedCodes = await this.checkBreeds(dto.breedCodes ?? []);
    const petId = await this.prisma.$transaction(async (tx) => {
      await lockOwner(tx, userId);
      if (await isDeletedOwner(tx, userId)) throw new UnauthorizedError();
      const pet = await tx.pet.create({
        data: {
          name: dto.name,
          birthDate: dto.birthDate ? parseCalendarDate(dto.birthDate) : null,
          sex: dto.sex,
          height: dto.heightCm ?? null,
          medicalNotes: emptyToNull(dto.medicalNotes),
          speciesCode: 'dog', // D2 : espèce `dog` par défaut
          owners: { create: { userId, role: 'chief' } },
          breeds: { create: breedCodes.map((code, i) => ({ breedCode: code, isPrimary: i === 0 })) },
        },
      });
      if (dto.weightKg !== undefined && dto.weightKg !== null) await this.weigh(tx, pet.id, dto.weightKg);
      return pet.id;
    });
    return this.pets.toDto(await this.pets.getForUser(petId, userId));
  }

  /** Tout propriétaire, chef ou second, peut modifier le chien (hypothèse Q2). */
  async update(userId: string, petId: string, dto: UpdatePetDto): Promise<PetDto> {
    if (Object.values(dto).every((v) => v === undefined)) throw ValidationError.field('body', 'EMPTY_PATCH');
    await this.pets.getForUser(petId, userId);
    const breedCodes = dto.breedCodes === undefined ? undefined : await this.checkBreeds(dto.breedCodes);

    await this.prisma.$transaction(async (tx) => {
      const data: Prisma.PetUpdateInput = {};
      if (dto.name !== undefined) data.name = dto.name;
      if (dto.sex !== undefined) data.sex = dto.sex;
      if (dto.birthDate !== undefined)
        data.birthDate = dto.birthDate ? parseCalendarDate(dto.birthDate) : null;
      if (dto.heightCm !== undefined) data.height = dto.heightCm;
      if (dto.medicalNotes !== undefined) data.medicalNotes = emptyToNull(dto.medicalNotes);
      if (Object.keys(data).length > 0) await tx.pet.update({ where: { id: petId }, data });
      if (breedCodes) {
        // `breedCodes` remplace toute la liste ; le premier code est la race principale.
        await tx.petBreed.deleteMany({ where: { petId } });
        await tx.petBreed.createMany({
          data: breedCodes.map((code, i) => ({ petId, breedCode: code, isPrimary: i === 0 })),
        });
      }
      if (dto.weightKg !== undefined) await this.weigh(tx, petId, dto.weightKg);
    });
    return this.pets.toDto(await this.pets.getForUser(petId, userId));
  }

  /**
   * Supprime le chien et toutes ses données (cascade en base) ; réservé au chef. Un second reçoit 403 :
   * il voit le chien, mais n'a pas ce droit (convention 4). Quitter le partage relève du lot « Partage ».
   */
  async remove(userId: string, petId: string): Promise<void> {
    const pet = await this.pets.getForUser(petId, userId);
    if (pet.owners[0]?.role !== 'chief') throw Errors.notPetChief();
    await this.prisma.$transaction(async (tx) => {
      // Son collier est libéré (RG81, inactif) pour être associé à un autre chien, avant la cascade.
      const current = await tx.collarAssignment.findMany({
        where: { petId, unassignedAt: null },
        select: { serialNumber: true },
      });
      if (current.length > 0) {
        await tx.collar.updateMany({
          where: { serialNumber: { in: current.map((a) => a.serialNumber) }, status: 'active' },
          data: { status: 'inactive' },
        });
      }
      await tx.pet.delete({ where: { id: petId } });
    });
    await this.photos.remove(pet.photo);
  }

  /** Codes de `GET /breeds` uniquement (races du chien), sans doublon, dans l'ordre reçu. */
  private async checkBreeds(codes: string[]): Promise<string[]> {
    const unique = [...new Set(codes)];
    if (unique.length === 0) return [];
    const found = await this.prisma.breed.count({ where: { code: { in: unique }, speciesCode: 'dog' } });
    if (found !== unique.length) throw ValidationError.field('breedCodes', 'UNKNOWN_BREED');
    return unique;
  }

  /**
   * Pesée datée d'aujourd'hui dans le carnet (RG8). Une seule pesée par jour : une deuxième saisie le même
   * jour corrige celle du jour (sans heure en base, on ne saurait pas laquelle est la dernière) ; les jours
   * précédents ne sont jamais réécrits.
   */
  private async weigh(tx: Tx, petId: string, weightKg: number): Promise<void> {
    const today = new Date(this.clock.now().toISOString().slice(0, 10));
    const existing = await tx.healthEntry.findFirst({ where: { petId, type: 'weighing', entryDate: today } });
    const weight = Math.round(weightKg * 100) / 100;
    if (existing) {
      await tx.healthEntry.update({ where: { id: existing.id }, data: { weight } });
    } else {
      await tx.healthEntry.create({
        data: { petId, type: 'weighing', entryDate: today, label: 'Pesée', weight },
      });
    }
  }
}

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
