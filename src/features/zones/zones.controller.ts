import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { CreateZoneDto, UpdateZoneDto, type ZoneDto } from './zone.dto';
import { ZonesService } from './zones.service';

@Controller()
@UseGuards(AuthGuard)
export class ZonesController {
  constructor(private readonly service: ZonesService) {}

  @Get('pets/:petId/zones')
  async list(@CurrentUserId() userId: string, @Param('petId') petId: string): Promise<{ items: ZoneDto[] }> {
    return { items: await this.service.list(userId, petId) };
  }

  @Post('pets/:petId/zones')
  create(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: CreateZoneDto,
  ): Promise<ZoneDto> {
    return this.service.create(userId, petId, dto);
  }

  @Patch('zones/:zoneId')
  update(
    @CurrentUserId() userId: string,
    @Param('zoneId') zoneId: string,
    @Body() dto: UpdateZoneDto,
  ): Promise<ZoneDto> {
    return this.service.update(userId, zoneId, dto);
  }

  @Delete('zones/:zoneId')
  @HttpCode(204)
  async remove(@CurrentUserId() userId: string, @Param('zoneId') zoneId: string): Promise<void> {
    await this.service.remove(userId, zoneId);
  }
}
