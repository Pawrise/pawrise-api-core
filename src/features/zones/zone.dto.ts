import {
  IsBoolean,
  IsDefined,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim, ValidateIfPresent } from '../../common/validators';

const finite = { allowNaN: false, allowInfinity: false };
const range = { context: { code: 'OUT_OF_RANGE' } };

/** `CreateZoneRequest` du contrat (zone sécurisée seulement, RG32). */
export class CreateZoneDto {
  @IsDefined()
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ValidateIfPresent()
  @IsString()
  @IsNotEmpty()
  @MaxLength(8)
  emoji?: string;

  @IsDefined()
  @IsNumber(finite)
  @Min(-90, range)
  @Max(90, range)
  latitude!: number;

  @IsDefined()
  @IsNumber(finite)
  @Min(-180, range)
  @Max(180, range)
  longitude!: number;

  @IsDefined()
  @IsInt()
  @Min(20, range)
  @Max(2000, range)
  radiusM!: number;

  @ValidateIfPresent()
  @IsBoolean()
  alertsEnabled?: boolean;
}

/** `UpdateZoneRequest` du contrat (convention 9). */
export class UpdateZoneDto {
  @ValidateIfPresent()
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ValidateIfPresent()
  @IsString()
  @IsNotEmpty()
  @MaxLength(8)
  emoji?: string;

  @ValidateIfPresent()
  @IsNumber(finite)
  @Min(-90, range)
  @Max(90, range)
  latitude?: number;

  @ValidateIfPresent()
  @IsNumber(finite)
  @Min(-180, range)
  @Max(180, range)
  longitude?: number;

  @ValidateIfPresent()
  @IsInt()
  @Min(20, range)
  @Max(2000, range)
  radiusM?: number;

  @ValidateIfPresent()
  @IsBoolean()
  alertsEnabled?: boolean;
}

/** Schéma `Zone` du contrat. */
export interface ZoneDto {
  id: string;
  petId: string;
  name: string;
  emoji: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  alertsEnabled: boolean;
  petInside: boolean | null;
}
