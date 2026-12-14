/**
 * Erreurs métier typées (convention 4 de pawrise-doc) : chacune porte son statut HTTP et un `code` stable,
 * en MAJUSCULES_SNAKE, que l'app lit pour afficher son propre message. Le domaine ne dépend pas de NestJS :
 * c'est `ProblemDetailsFilter` qui convertit ces erreurs en `application/problem+json`.
 */
export interface FieldError {
  field: string;
  code: string;
}

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    readonly detail?: string,
  ) {
    super(detail ?? title);
  }
}

export class ValidationError extends AppError {
  constructor(readonly errors: FieldError[]) {
    super(400, 'VALIDATION_FAILED', 'Validation failed');
  }

  static field(field: string, code: string): ValidationError {
    return new ValidationError([{ field, code }]);
  }
}

export class UnauthorizedError extends AppError {
  constructor() {
    super(401, 'UNAUTHORIZED', 'Unauthorized');
  }
}

export const Errors = {
  petNotFound: () => new AppError(404, 'PET_NOT_FOUND', 'Pet not found'),
  notPetChief: () => new AppError(403, 'NOT_PET_CHIEF', 'Only the chief owner can do this'),
  collarNotAssigned: () => new AppError(404, 'COLLAR_NOT_ASSIGNED', 'Collar not assigned'),
  collarAlreadyAssigned: (serial: string) =>
    new AppError(
      409,
      'COLLAR_ALREADY_ASSIGNED',
      'Collar already assigned',
      `Collar ${serial} is assigned to another pet.`,
    ),
  chiefTransferRequired: (petNames: string) =>
    new AppError(409, 'CHIEF_TRANSFER_REQUIRED', 'Chief role transfer required', petNames),
  noTelemetry: () => new AppError(404, 'NO_TELEMETRY', 'No telemetry for this pet'),
  fileTooLarge: () => new AppError(413, 'FILE_TOO_LARGE', 'File too large'),
  unsupportedMediaType: () => new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported media type'),
} as const;
