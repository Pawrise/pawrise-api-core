import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { simulatedCollarStatus } from '../../domain/health-simulation';
import { Errors, ValidationError } from '../../domain/errors';
import { isoSeconds, simulatedTrail, type TrailPoint } from '../../domain/location-simulation';
import { Clock } from '../../infra/clock';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { Pets } from '../shared/pets';
import { PetPosition } from './pet-position';

/** Schéma `PetLocation` du contrat. */
export interface PetLocationDto {
  latitude: number | null;
  longitude: number | null;
  recordedAt: string | null;
  stale: boolean;
  connected: boolean;
  batteryPct: number | null;
  collarSerial: string;
}

/**
 * Localisation (D10), simulée en attendant TimescaleDB : position toujours fraîche (collier connecté,
 * comme la santé simulée), trajet de 30 s en 30 s se terminant sur la position actuelle.
 */
@Controller('pets/:petId')
@UseGuards(AuthGuard)
export class LocationController {
  constructor(
    private readonly pets: Pets,
    private readonly position: PetPosition,
    private readonly clock: Clock,
  ) {}

  @Get('location')
  async location(@CurrentUserId() userId: string, @Param('petId') petId: string): Promise<PetLocationDto> {
    const serial = await this.collarSerial(userId, petId);
    const { position } = await this.position.of(petId);
    const status = simulatedCollarStatus(this.clock.now());
    return {
      ...position,
      recordedAt: isoSeconds(this.clock.now()),
      stale: false,
      connected: status.connected,
      batteryPct: status.batteryPct,
      collarSerial: serial,
    };
  }

  @Get('trail')
  async trail(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Query('limit') rawLimit?: string,
  ): Promise<{ items: TrailPoint[] }> {
    const limit = rawLimit === undefined ? 20 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw ValidationError.field('limit', 'OUT_OF_RANGE');
    await this.collarSerial(userId, petId);
    const { position, escapedFrom } = await this.position.of(petId);
    return { items: simulatedTrail(position, escapedFrom, limit, this.clock.now()) };
  }

  private async collarSerial(userId: string, petId: string): Promise<string> {
    const pet = await this.pets.getForUser(petId, userId);
    const serial = pet.collarAssignments[0]?.serialNumber;
    if (!serial) throw Errors.collarNotAssigned();
    return serial;
  }
}
