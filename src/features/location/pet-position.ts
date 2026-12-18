import { Injectable } from '@nestjs/common';
import type { GeoZone } from '@prisma/client';
import { simulatedPosition, type Point, type ZoneCircle } from '../../domain/location-simulation';
import { PrismaService } from '../../infra/prisma.service';

export interface PositionState {
  position: Point;
  /** Zone dont le chien est sorti (alerte `zone_exit` non acquittée), sinon `null`. */
  escapedFrom: ZoneCircle | null;
}

export function circleOf(zone: GeoZone): ZoneCircle {
  return {
    latitude: Number(zone.centerLatitude),
    longitude: Number(zone.centerLongitude),
    radiusM: zone.radius,
  };
}

/** Position simulée du collier du chien (voir `domain/location-simulation.ts`). */
@Injectable()
export class PetPosition {
  constructor(private readonly prisma: PrismaService) {}

  async of(petId: string): Promise<PositionState> {
    const [home, escape] = await Promise.all([
      this.prisma.geoZone.findFirst({ where: { petId }, orderBy: { id: 'asc' } }),
      this.prisma.alert.findFirst({
        where: { petId, type: 'zone_exit', acknowledgedAt: null, zone: { isNot: null } },
        orderBy: { triggeredAt: 'desc' },
        include: { zone: true },
      }),
    ]);
    const escapedFrom = escape?.zone ? circleOf(escape.zone) : null;
    return { position: simulatedPosition(home ? circleOf(home) : null, escapedFrom), escapedFrom };
  }
}
