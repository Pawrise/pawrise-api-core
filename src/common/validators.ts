import { Transform } from 'class-transformer';
import { registerDecorator, ValidateIf, type ValidationOptions } from 'class-validator';
import { birthDateProblem } from '../domain/pet-rules';

/** Date de naissance `YYYY-MM-DD` réelle et pas dans le futur ; le message de la contrainte est le code d'erreur. */
export function IsBirthDate(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    let lastCode = 'INVALID_DATE';
    registerDecorator({
      name: 'pawriseBirthDate',
      target: target.constructor,
      propertyName: String(propertyName),
      options,
      validator: {
        validate(value: unknown) {
          const code = birthDateProblem(value, new Date());
          if (code) lastCode = code;
          return code === null;
        },
        defaultMessage: () => lastCode,
      },
    });
  };
}

/**
 * Champ facultatif d'un PATCH qui ne peut pas valoir `null` (convention 9) :
 * absent → ignoré ; présent (même `null`) → validé, donc `null` donne REQUIRED.
 */
export function ValidateIfPresent(): PropertyDecorator {
  return ValidateIf((_object: object, value: unknown) => value !== undefined);
}

/** Champ facultatif qui accepte `null` (effacement) : validé seulement s'il a une valeur. */
export function ValidateIfNotNull(): PropertyDecorator {
  return ValidateIf((_object: object, value: unknown) => value !== undefined && value !== null);
}

/** Retire les espaces autour d'une chaîne avant validation. */
export function Trim(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
}
