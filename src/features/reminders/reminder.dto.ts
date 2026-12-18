import { IsBoolean, IsDefined, IsIn, IsISO8601, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim, ValidateIfPresent } from '../../common/validators';

export const REMINDER_KINDS = ['vaccine', 'treatment', 'other'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

const date = { strict: true, strictSeparator: true };
const invalidDate = { context: { code: 'INVALID_DATE' } };

/** `CreateReminderRequest` du contrat. */
export class CreateReminderDto {
  @IsDefined()
  @IsIn(REMINDER_KINDS)
  kind!: ReminderKind;

  @IsDefined()
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  title!: string;

  @IsDefined()
  @IsISO8601(date, invalidDate)
  dueAt!: string;
}

/** `UpdateReminderRequest` du contrat (convention 9 : seuls les champs envoyés changent). */
export class UpdateReminderDto {
  @ValidateIfPresent()
  @IsIn(REMINDER_KINDS)
  kind?: ReminderKind;

  @ValidateIfPresent()
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  title?: string;

  @ValidateIfPresent()
  @IsISO8601(date, invalidDate)
  dueAt?: string;

  @ValidateIfPresent()
  @IsBoolean()
  done?: boolean;
}

/** Schéma `Reminder` du contrat. */
export interface ReminderDto {
  id: string;
  petId: string;
  kind: ReminderKind;
  title: string;
  dueAt: string;
  doneAt: string | null;
  status: 'upcoming' | 'overdue' | 'done';
}
