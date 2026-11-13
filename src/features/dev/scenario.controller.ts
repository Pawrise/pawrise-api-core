import { Body, Controller, HttpCode, Param, Put, UseGuards } from '@nestjs/common';
import { IsDefined, IsIn } from 'class-validator';
import { SCENARIOS, type Scenario } from '../../domain/health-simulation';
import { PrismaService } from '../../infra/prisma.service';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { Pets } from '../shared/pets';

export class ScenarioDto {
  @IsDefined()
  @IsIn(SCENARIOS)
  scenario!: Scenario;
}

/**
 * Route de dev, hors contrat (les apps l'appellent depuis leurs réglages de démo) : choisit le scénario des
 * données de santé simulées du chien. Enregistrée seulement si DEV_ROUTES est actif (jamais en production).
 * Même contrôle d'accès que les autres routes du chien.
 */
@Controller('dev/pets/:petId/scenario')
@UseGuards(AuthGuard)
export class ScenarioController {
  constructor(
    private readonly pets: Pets,
    private readonly prisma: PrismaService,
  ) {}

  @Put()
  @HttpCode(204)
  async set(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: ScenarioDto,
  ): Promise<void> {
    const pet = await this.pets.getForUser(petId, userId);
    await this.prisma.petHealthSimulation.upsert({
      where: { petId: pet.id },
      create: { petId: pet.id, scenario: dto.scenario },
      update: { scenario: dto.scenario, updatedAt: new Date() },
    });
  }
}
