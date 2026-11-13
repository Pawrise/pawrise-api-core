import type { Sex, SamplePhoto } from '../../domain/pet-rules';

/** Schéma `Pet` du contrat (convention 9 : tous les champs présents, `null` si vide). */
export interface PetDto {
  id: string;
  name: string;
  photoUrl: string | null;
  photoSample: SamplePhoto | null;
  birthDate: string | null;
  sex: Sex;
  breeds: BreedDto[];
  weightKg: number | null;
  heightCm: number | null;
  medicalNotes: string | null;
  myRole: 'chief' | 'secondary';
  collarSerial: string | null;
}

export interface BreedDto {
  code: string;
  name: string;
}
