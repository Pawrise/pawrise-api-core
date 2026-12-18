import { Injectable } from '@nestjs/common';
import type { Reminder } from '@prisma/client';
import { Errors, ValidationError } from '../../domain/errors';
import { isoSeconds } from '../../domain/location-simulation';
import { Clock } from '../../infra/clock';
import { PrismaService } from '../../infra/prisma.service';
import { Pets } from '../shared/pets';
import type { CreateReminderDto, ReminderDto, ReminderKind, UpdateReminderDto } from './reminder.dto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cas d'usage des rappels (D3 : table `reminder`). Tout propriétaire, chef ou second (hypothèse Q2). */
@Injectable()
export class RemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pets: Pets,
    private readonly clock: Clock,
  ) {}

  async list(userId: string, petId: string): Promise<ReminderDto[]> {
    await this.pets.getForUser(petId, userId);
    const reminders = await this.prisma.reminder.findMany({
      where: { petId },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });
    return reminders.map((r) => this.toDto(r));
  }

  async create(userId: string, petId: string, dto: CreateReminderDto): Promise<ReminderDto> {
    await this.pets.getForUser(petId, userId);
    const reminder = await this.prisma.reminder.create({
      data: { petId, type: dto.kind, label: dto.title, dueAt: new Date(dto.dueAt) },
    });
    return this.toDto(reminder);
  }

  async update(userId: string, reminderId: string, dto: UpdateReminderDto): Promise<ReminderDto> {
    if (Object.values(dto).every((v) => v === undefined)) throw ValidationError.field('body', 'EMPTY_PATCH');
    await this.find(userId, reminderId);
    const reminder = await this.prisma.reminder.update({
      where: { id: reminderId },
      data: {
        type: dto.kind,
        label: dto.title,
        dueAt: dto.dueAt === undefined ? undefined : new Date(dto.dueAt),
        doneAt: dto.done === undefined ? undefined : dto.done ? this.clock.now() : null,
      },
    });
    return this.toDto(reminder);
  }

  /** Les notifications liées au rappel partent avec lui (cascade en base). */
  async remove(userId: string, reminderId: string): Promise<void> {
    await this.find(userId, reminderId);
    await this.prisma.reminder.delete({ where: { id: reminderId } });
  }

  /** Rappel d'un chien dont `userId` est propriétaire, sinon 404 `REMINDER_NOT_FOUND`. */
  private async find(userId: string, reminderId: string): Promise<Reminder> {
    if (!UUID.test(reminderId)) throw Errors.reminderNotFound();
    const reminder = await this.prisma.reminder.findFirst({
      where: { id: reminderId, pet: { owners: { some: { userId } } } },
    });
    if (!reminder) throw Errors.reminderNotFound();
    return reminder;
  }

  private toDto(r: Reminder): ReminderDto {
    const status = r.doneAt ? 'done' : r.dueAt < this.clock.now() ? 'overdue' : 'upcoming';
    return {
      id: r.id,
      petId: r.petId,
      kind: r.type as ReminderKind,
      title: r.label,
      dueAt: isoSeconds(r.dueAt),
      doneAt: r.doneAt ? isoSeconds(r.doneAt) : null,
      status,
    };
  }
}
