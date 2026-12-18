import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { IsDefined, IsEmail, MaxLength } from 'class-validator';
import { Trim } from '../../common/validators';
import type { PetDto } from '../shared/pet.dto';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { SharingService, type PetOwnerDto, type ReceivedInvitationDto } from './sharing.service';

export class InviteOwnerDto {
  @IsDefined()
  @Trim()
  @MaxLength(255)
  @IsEmail({}, { context: { code: 'INVALID_EMAIL' } })
  email!: string;
}

@Controller()
@UseGuards(AuthGuard)
export class SharingController {
  constructor(private readonly service: SharingService) {}

  @Get('pets/:petId/owners')
  async owners(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
  ): Promise<{ items: PetOwnerDto[] }> {
    return { items: await this.service.owners(userId, petId) };
  }

  @Post('pets/:petId/owners/:targetId/chief')
  @HttpCode(200)
  async transferChief(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Param('targetId') targetId: string,
  ): Promise<{ items: PetOwnerDto[] }> {
    return { items: await this.service.transferChief(userId, petId, targetId) };
  }

  @Post('pets/:petId/invitations')
  invite(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: InviteOwnerDto,
  ): Promise<PetOwnerDto> {
    return this.service.invite(userId, petId, dto.email);
  }

  @Get('me/invitations')
  async received(@CurrentUserId() userId: string): Promise<{ items: ReceivedInvitationDto[] }> {
    return { items: await this.service.received(userId) };
  }

  @Post('invitations/:invitationId/accept')
  @HttpCode(200)
  accept(@CurrentUserId() userId: string, @Param('invitationId') invitationId: string): Promise<PetDto> {
    return this.service.accept(userId, invitationId);
  }

  @Post('invitations/:invitationId/decline')
  @HttpCode(204)
  async decline(@CurrentUserId() userId: string, @Param('invitationId') invitationId: string): Promise<void> {
    await this.service.decline(userId, invitationId);
  }
}
