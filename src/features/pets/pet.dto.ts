import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  Max,
  MaxLength,
} from 'class-validator';
import { IsBirthDate, Trim, ValidateIfNotNull, ValidateIfPresent } from '../../common/validators';
import { SEXES, type Sex } from '../../domain/pet-rules';

const finite = { allowNaN: false, allowInfinity: false };

/** `CreatePetRequest` du contrat (additionalProperties: false → champ inconnu refusé). */
export class CreatePetDto {
  @IsDefined()
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ValidateIfNotNull()
  @IsBirthDate()
  birthDate?: string | null;

  @IsDefined()
  @IsIn(SEXES)
  sex!: Sex;

  @ValidateIfPresent()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  breedCodes?: string[];

  @ValidateIfNotNull()
  @IsNumber(finite)
  @IsPositive()
  @Max(999)
  weightKg?: number | null;

  @ValidateIfNotNull()
  @IsNumber(finite)
  @IsPositive()
  @Max(999)
  heightCm?: number | null;

  @ValidateIfNotNull()
  @IsString()
  @MaxLength(2000)
  medicalNotes?: string | null;
}

/** `UpdatePetRequest` : seuls les champs envoyés changent (convention 9). */
export class UpdatePetDto {
  @ValidateIfPresent()
  @IsDefined()
  @IsString()
  @Trim()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ValidateIfNotNull()
  @IsBirthDate()
  birthDate?: string | null;

  @ValidateIfPresent()
  @IsDefined()
  @IsIn(SEXES)
  sex?: Sex;

  @ValidateIfPresent()
  @IsDefined()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  breedCodes?: string[];

  /** Ajoute une pesée ; `null` refusé (400). */
  @ValidateIfPresent()
  @IsDefined()
  @IsNumber(finite)
  @IsPositive()
  @Max(999)
  weightKg?: number;

  @ValidateIfNotNull()
  @IsNumber(finite)
  @IsPositive()
  @Max(999)
  heightCm?: number | null;

  @ValidateIfNotNull()
  @IsString()
  @MaxLength(2000)
  medicalNotes?: string | null;
}
