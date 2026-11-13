import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { SetCollarDto, type CollarDto } from './collar.dto';
import { CollarService } from './collar.service';

@Controller('pets/:petId/collar')
@UseGuards(AuthGuard)
export class CollarController {
  constructor(private readonly service: CollarService) {}

  @Get()
  get(@CurrentUserId() userId: string, @Param('petId') petId: string): Promise<CollarDto> {
    return this.service.get(userId, petId);
  }

  @Put()
  set(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: SetCollarDto,
  ): Promise<CollarDto> {
    return this.service.set(userId, petId, dto.serialNumber);
  }
}
