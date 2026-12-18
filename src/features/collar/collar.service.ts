import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Errors, ValidationError } from '../../domain/errors';
import { simulatedCollarStatus } from '../../domain/health-simulation';
import { isValidCollarCode, normalizeCollarCode } from '../../domain/pet-rules';
import { Clock } from '../../infra/clock';
import { PrismaService } from '../../infra/prisma.service';
import { Notifier } from '../shared/notifier';
import { Pets } from '../shared/pets';
import type { CollarDto } from './collar.dto';

/** Cas d'usage du tag « Colliers ». */
@Injectable()
export class CollarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: Pets,
    private readonly clock: Clock,
    private readonly notifier: Notifier,
  ) {}

  async get(userId: string, petId: string): Promise<CollarDto> {
    await this.pets.getForUser(petId, userId);
    const current = await this.currentAssignment(petId);
    if (!current) throw Errors.collarNotAssigned();
    return this.toDto(current);
  }

  /**
   * Associe ou remplace le collier (D9 : colliers enregistrés par Pawrise avant la vente).
   * Tout propriétaire, chef ou second (hypothèse Q2).
   */
  async set(userId: string, petId: string, rawCode: string): Promise<CollarDto> {
    const code = normalizeCollarCode(rawCode);
    if (!isValidCollarCode(code)) throw ValidationError.field('serialNumber', 'INVALID_COLLAR_CODE');
    const pet = await this.pets.getForUser(petId, userId);

    const collar = await this.prisma.collar.findUnique({ where: { serialNumber: code } });
    if (!collar || collar.status === 'retired') throw ValidationError.field('serialNumber', 'UNKNOWN_COLLAR');

    const current = await this.currentAssignment(petId);
    if (current?.serialNumber === code) return this.toDto(current); // même code : rien ne change

    try {
      await this.prisma.$transaction(async (tx) => {
        const elsewhere = await tx.collarAssignment.findFirst({
          where: { serialNumber: code, unassignedAt: null },
        });
        if (elsewhere) throw Errors.collarAlreadyAssigned(code); // RG21
        const now = this.clock.now();
        if (current) {
          // Remplacement : l'ancienne affectation est clôturée (RG22), l'ancien collier repasse inactif (RG81).
          await tx.collarAssignment.update({
            where: {
              petId_serialNumber_assignedAt: {
                petId,
                serialNumber: current.serialNumber,
                assignedAt: current.assignedAt,
              },
            },
            data: { unassignedAt: now },
          });
          await tx.collar.update({
            where: { serialNumber: current.serialNumber },
            data: { status: 'inactive' },
          });
        }
        // Collier passé actif (activated_at à la première activation) avant l'affectation (RG20, RG23).
        await tx.collar.update({
          where: { serialNumber: code },
          data: { status: 'active', activatedAt: collar.activatedAt ?? now },
        });
        await tx.collarAssignment.create({ data: { petId, serialNumber: code, assignedAt: now } });
        // Remplacement seulement : la première association fait partie de l'ajout du chien (maquette).
        if (current)
          await this.notifier.toAllOwners(petId, 'health', `Nouveau collier associé à ${pet.name}`, {}, tx);
      });
    } catch (e) {
      // Deux associations simultanées du même collier : l'index unique partiel tranche (RG21).
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw Errors.collarAlreadyAssigned(code);
      }
      throw e;
    }
    const assigned = await this.currentAssignment(petId);
    if (!assigned) throw Errors.collarNotAssigned();
    return this.toDto(assigned);
  }

  private currentAssignment(petId: string) {
    return this.prisma.collarAssignment.findFirst({
      where: { petId, unassignedAt: null },
      include: { collar: true },
    });
  }

  private toDto(a: {
    serialNumber: string;
    assignedAt: Date;
    collar: { hardwareVersion: string };
  }): CollarDto {
    return {
      serialNumber: a.serialNumber,
      model: a.collar.hardwareVersion,
      ...simulatedCollarStatus(this.clock.now()),
      assignedAt: a.assignedAt.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };
  }
}
