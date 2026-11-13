import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { Pets } from '../shared/pets';
import { HealthService, parseIndicator, parsePeriod } from './health.service';

@Controller('pets/:petId/health')
@UseGuards(AuthGuard)
export class HealthController {
  constructor(
    private readonly pets: Pets,
    private readonly health: HealthService,
  ) {}

  @Get()
  async dashboard(@CurrentUserId() userId: string, @Param('petId') petId: string) {
    return this.health.dashboard(await this.pets.getForUser(petId, userId));
  }

  @Get(':indicator')
  async indicator(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Param('indicator') indicator: string,
    @Query('period') period?: unknown,
  ) {
    const code = parseIndicator(indicator);
    const p = parsePeriod(period);
    return this.health.indicator(await this.pets.getForUser(petId, userId), code, p);
  }
}
