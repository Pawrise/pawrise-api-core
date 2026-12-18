import { Body, Controller, HttpCode, Param, Put, UseGuards } from '@nestjs/common';
import { IsDefined, IsIn, IsUUID } from 'class-validator';
import { ValidateIfPresent } from '../../common/validators';
import { Errors } from '../../domain/errors';
import { Clock } from '../../infra/clock';
import { PrismaService } from '../../infra/prisma.service';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { Notifier } from '../shared/notifier';
import { Pets } from '../shared/pets';

export class LocationScenarioDto {
  @IsDefined()
  @IsIn(['home', 'escaped'])
  state!: 'home' | 'escaped';

  @ValidateIfPresent()
  @IsUUID()
  zoneId?: string;
}

/**
 * Route de dev, hors contrat (démo « sortie de zone » de la maquette), comme le scénario de santé.
 * `escaped` : alerte `zone_exit` sur la zone choisie (ou la première), notification « map » à chaque
 * propriétaire si les alertes de la zone sont actives ; la position simulée passe hors de la zone.
 * `home` : les sorties en cours sont acquittées, le chien revient à la maison.
 */
@Controller('dev/pets/:petId/location')
@UseGuards(AuthGuard)
export class LocationScenarioController {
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
    @Body() dto: LocationScenarioDto,
  ): Promise<void> {
    const pet = await this.pets.getForUser(petId, userId);
    await this.prisma.$transaction(async (tx) => {
      await tx.alert.updateMany({
        where: { petId: pet.id, type: 'zone_exit', acknowledgedAt: null },
        data: { acknowledgedAt: this.clock.now() },
      });
      if (dto.state === 'home') return;
      const zone = await tx.geoZone.findFirst({
        where: { petId: pet.id, ...(dto.zoneId ? { id: dto.zoneId } : {}) },
        orderBy: { id: 'asc' },
      });
      if (!zone) throw Errors.zoneNotFound();
      const alert = await tx.alert.create({
        data: {
          petId: pet.id,
          zoneId: zone.id,
          type: 'zone_exit',
          severity: 'warning',
          dataScope: 'location',
          explanation: `${pet.name} a quitté la zone ${zone.name}.`,
        },
      });
      if (zone.alertsEnabled) {
        await this.notifier.toAllOwners(
          pet.id,
          'map',
          `${pet.name} a quitté la zone ${zone.name}`,
          { alertId: alert.id },
          tx,
        );
      }
    });
  }
}
