import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import { CreateReminderDto, UpdateReminderDto, type ReminderDto } from './reminder.dto';
import { RemindersService } from './reminders.service';

@Controller()
@UseGuards(AuthGuard)
export class RemindersController {
  constructor(private readonly service: RemindersService) {}

  /** Liste non paginée (convention 5), par échéance croissante. */
  @Get('pets/:petId/reminders')
  async list(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
  ): Promise<{ items: ReminderDto[] }> {
    return { items: await this.service.list(userId, petId) };
  }

  @Post('pets/:petId/reminders')
  create(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Body() dto: CreateReminderDto,
  ): Promise<ReminderDto> {
    return this.service.create(userId, petId, dto);
  }

  @Patch('reminders/:reminderId')
  update(
    @CurrentUserId() userId: string,
    @Param('reminderId') reminderId: string,
    @Body() dto: UpdateReminderDto,
  ): Promise<ReminderDto> {
    return this.service.update(userId, reminderId, dto);
  }

  @Delete('reminders/:reminderId')
  @HttpCode(204)
  async remove(@CurrentUserId() userId: string, @Param('reminderId') reminderId: string): Promise<void> {
    await this.service.remove(userId, reminderId);
  }
}
