import { Body, Controller, HttpCode, Param, Put, UseGuards } from '@nestjs/common';
import { IsDefined, IsIn } from 'class-validator';
import { SCENARIOS, type Scenario } from '../../domain/health-simulation';
import { Clock } from '../../infra/clock';
import { PrismaService } from '../../infra/prisma.service';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { Notifier } from '../shared/notifier';
import { Pets, scenarioOf } from '../shared/pets';

export class ScenarioDto {
  @IsDefined()
  @IsIn(SCENARIOS)
  scenario!: Scenario;
}

/**
 * Route de dev, hors contrat (les apps l'appellent depuis leurs réglages de démo) : choisit le scénario des
 * données de santé simulées du chien. Enregistrée seulement si DEV_ROUTES est actif (jamais en production).
 * Même contrôle d'accès que les autres routes du chien.
 * Passer en `anomaly` lève une alerte santé (une notification par propriétaire) ; revenir à `normal` l'acquitte.
 */
@Controller('dev/pets/:petId/scenario')
@UseGuards(AuthGuard)
export class ScenarioController {
  constructor(
    private readonly pets: Pets,
    private readonly prisma: PrismaService,
    private readonly notifier: Notifier,
    private readonly clock: Clock,
  ) {}

  @Put()
  @HttpCode(204)
  async set(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: ScenarioDto,
  ): Promise<void> {
    const pet = await this.pets.getForUser(petId, userId);
    const previous = scenarioOf(pet);
    await this.prisma.$transaction(async (tx) => {
      await tx.petHealthSimulation.upsert({
        where: { petId: pet.id },
        create: { petId: pet.id, scenario: dto.scenario },
        update: { scenario: dto.scenario, updatedAt: new Date() },
      });
      if (dto.scenario === previous) return;
      if (dto.scenario === 'anomaly') {
        const alert = await tx.alert.create({
          data: {
            petId: pet.id,
            type: 'health',
            severity: 'warning',
            dataScope: 'vitals',
            explanation: `Une variation inhabituelle est affichée pour ${pet.name}.`,
          },
        });
        await this.notifier.toAllOwners(
          pet.id,
          'health',
          `Indicateurs inhabituels chez ${pet.name}`,
          { alertId: alert.id },
          tx,
        );
      } else {
        await tx.alert.updateMany({
          where: { petId: pet.id, type: 'health', acknowledgedAt: null },
          data: { acknowledgedAt: this.clock.now() },
        });
      }
    });
  }
}
