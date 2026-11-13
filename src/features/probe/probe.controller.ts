import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma.service';

@Controller()
export class ProbeController {
  constructor(private readonly prisma: PrismaService) {}

  /** Sonde de santé (Traefik, Docker) : vérifie aussi l'accès à la base. */
  @Get('health')
  async health(): Promise<{ status: 'ok' }> {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }
}
