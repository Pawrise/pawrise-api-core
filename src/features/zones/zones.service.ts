import { Injectable } from '@nestjs/common';
import type { GeoZone } from '@prisma/client';
import { Errors, ValidationError } from '../../domain/errors';
import { isInside, type Point } from '../../domain/location-simulation';
import { uuid7 } from '../../domain/uuid7';
import { PrismaService } from '../../infra/prisma.service';
import { circleOf, PetPosition } from '../location/pet-position';
import { Pets } from '../shared/pets';
import type { CreateZoneDto, UpdateZoneDto, ZoneDto } from './zone.dto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Zones de sécurité (D5 : la zone appartient au chien). Tous les propriétaires les gèrent (RG35). */
@Injectable()
export class ZonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: Pets,
    private readonly position: PetPosition,
  ) {}

  async list(userId: string, petId: string): Promise<ZoneDto[]> {
    const pet = await this.pets.getForUser(petId, userId);
    const zones = await this.prisma.geoZone.findMany({ where: { petId }, orderBy: { id: 'asc' } });
    const here = await this.positionIfCollar(pet.collarAssignments.length > 0, petId);
    return zones.map((z) => toDto(z, here));
  }

  async create(userId: string, petId: string, dto: CreateZoneDto): Promise<ZoneDto> {
    const pet = await this.pets.getForUser(petId, userId);
    const zone = await this.prisma.geoZone.create({
      data: {
        id: uuid7(), // ordre de création (voir uuid7)
        petId,
        name: dto.name,
        type: 'safe',
        emoji: dto.emoji ?? '📍',
        centerLatitude: dto.latitude,
        centerLongitude: dto.longitude,
        radius: dto.radiusM,
        alertsEnabled: dto.alertsEnabled ?? true,
      },
    });
    return toDto(zone, await this.positionIfCollar(pet.collarAssignments.length > 0, petId));
  }

  async update(userId: string, zoneId: string, dto: UpdateZoneDto): Promise<ZoneDto> {
    if (Object.values(dto).every((v) => v === undefined)) throw ValidationError.field('body', 'EMPTY_PATCH');
    const current = await this.find(userId, zoneId);
    const zone = await this.prisma.geoZone.update({
      where: { id: zoneId },
      data: {
        name: dto.name,
        emoji: dto.emoji,
        centerLatitude: dto.latitude,
        centerLongitude: dto.longitude,
        radius: dto.radiusM,
        alertsEnabled: dto.alertsEnabled,
      },
    });
    const pet = await this.pets.getForUser(current.petId, userId);
    return toDto(zone, await this.positionIfCollar(pet.collarAssignments.length > 0, zone.petId));
  }

  /** Les alertes de la zone sont conservées, sans zone (RG48, `ON DELETE SET NULL`). */
  async remove(userId: string, zoneId: string): Promise<void> {
    await this.find(userId, zoneId);
    await this.prisma.geoZone.delete({ where: { id: zoneId } });
  }

  private async find(userId: string, zoneId: string): Promise<GeoZone> {
    if (!UUID.test(zoneId)) throw Errors.zoneNotFound();
    const zone = await this.prisma.geoZone.findFirst({
      where: { id: zoneId, pet: { owners: { some: { userId } } } },
    });
    if (!zone) throw Errors.zoneNotFound();
    return zone;
  }

  /** Sans collier, pas de position : `petInside` vaut `null`. */
  private async positionIfCollar(hasCollar: boolean, petId: string): Promise<Point | null> {
    return hasCollar ? (await this.position.of(petId)).position : null;
  }
}

function toDto(zone: GeoZone, here: Point | null): ZoneDto {
  const circle = circleOf(zone);
  return {
    id: zone.id,
    petId: zone.petId,
    name: zone.name,
    emoji: zone.emoji,
    latitude: circle.latitude,
    longitude: circle.longitude,
    radiusM: zone.radius,
    alertsEnabled: zone.alertsEnabled,
    petInside: here ? isInside(here, circle) : null,
  };
}
