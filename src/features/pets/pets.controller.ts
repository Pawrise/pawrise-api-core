import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import type { PetDto } from '../shared/pet.dto';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { Pets } from '../shared/pets';
import { CreatePetDto, UpdatePetDto } from './pet.dto';
import { PetsService } from './pets.service';

@Controller('pets')
@UseGuards(AuthGuard)
export class PetsController {
  constructor(
    private readonly pets: Pets,
    private readonly service: PetsService,
  ) {}

  /** Mes chiens (chef ou second, RG15), liste non paginée (convention 5). */
  @Get()
  async list(@CurrentUserId() userId: string): Promise<{ items: PetDto[] }> {
    const pets = await this.pets.listForUser(userId);
    return { items: pets.map((p) => this.pets.toDto(p)) };
  }

  @Post()
  create(@CurrentUserId() userId: string, @Body() dto: CreatePetDto): Promise<PetDto> {
    return this.service.create(userId, dto);
  }

  /** Hors contrat (ajout demandé pour ce lot) : un chien, même forme que dans la liste. */
  @Get(':petId')
  async get(@CurrentUserId() userId: string, @Param('petId') petId: string): Promise<PetDto> {
    return this.pets.toDto(await this.pets.getForUser(petId, userId));
  }

  @Patch(':petId')
  update(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: UpdatePetDto,
  ): Promise<PetDto> {
    return this.service.update(userId, petId, dto);
  }

  /** Hors contrat (ajout demandé pour ce lot) : suppression par le chef, 204. */
  @Delete(':petId')
  @HttpCode(204)
  async remove(@CurrentUserId() userId: string, @Param('petId') petId: string): Promise<void> {
    await this.service.remove(userId, petId);
  }
}
