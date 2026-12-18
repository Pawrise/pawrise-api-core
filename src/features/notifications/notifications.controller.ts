import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsBoolean, IsDefined } from 'class-validator';
import { ValidationError } from '../../domain/errors';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { NotificationsService, type NotificationDto } from './notifications.service';

export class UpdateNotificationDto {
  @IsDefined()
  @IsBoolean()
  read!: boolean;
}

@Controller('notifications')
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  /** Tous mes chiens confondus, du plus récent au plus ancien, paginée par curseur (convention 5). */
  @Get()
  list(
    @CurrentUserId() userId: string,
    @Query('unread') unread?: string,
    @Query('limit') rawLimit?: string,
    @Query('cursor') cursor?: string,
  ) {
    const limit = rawLimit === undefined ? 20 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw ValidationError.field('limit', 'OUT_OF_RANGE');
    if (unread !== undefined && unread !== 'true' && unread !== 'false') {
      throw ValidationError.field('unread', 'INVALID_VALUE');
    }
    return this.service.list(userId, { unread: unread === 'true', limit, cursor });
  }

  @Post('read-all')
  @HttpCode(204)
  async readAll(@CurrentUserId() userId: string): Promise<void> {
    await this.service.readAll(userId);
  }

  @Patch(':notificationId')
  update(
    @CurrentUserId() userId: string,
    @Param('notificationId') notificationId: string,
    @Body() dto: UpdateNotificationDto,
  ): Promise<NotificationDto> {
    return this.service.setRead(userId, notificationId, dto.read);
  }
}
