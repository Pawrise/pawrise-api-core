import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsDefined, IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { Trim, ValidateIfPresent } from '../../common/validators';
import { ValidationError } from '../../domain/errors';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { ChatService, type ChatMessageDto } from './chat.service';

export class SendMessageDto {
  @IsDefined()
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(2000)
  content!: string;
}

export class ChatContextDto {
  @ValidateIfPresent()
  @IsUUID()
  alertId?: string;

  @ValidateIfPresent()
  @IsString()
  indicator?: string;
}

@Controller('pets/:petId/conversation')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(private readonly service: ChatService) {}

  /** Du plus récent au plus ancien, paginée par curseur (convention 5). */
  @Get('messages')
  list(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Query('limit') rawLimit?: string,
    @Query('cursor') cursor?: string,
  ): Promise<{ items: ChatMessageDto[]; nextCursor: string | null }> {
    const limit = rawLimit === undefined ? 20 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw ValidationError.field('limit', 'OUT_OF_RANGE');
    return this.service.list(userId, petId, limit, cursor);
  }

  @Post('messages')
  send(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: SendMessageDto,
  ): Promise<{ sent: ChatMessageDto; reply: ChatMessageDto }> {
    return this.service.send(userId, petId, dto.content);
  }

  @Post('context')
  context(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: ChatContextDto,
  ): Promise<ChatMessageDto> {
    return this.service.context(userId, petId, dto);
  }
}
