import { IsDefined, IsString, MaxLength } from 'class-validator';

/** `SetCollarRequest` du contrat. */
export class SetCollarDto {
  @IsDefined()
  @IsString()
  @MaxLength(50)
  serialNumber!: string;
}

/** Schéma `Collar` du contrat. */
export interface CollarDto {
  serialNumber: string;
  model: string;
  batteryPct: number | null;
  connected: boolean;
  lastSeenAt: string | null;
  assignedAt: string;
}
