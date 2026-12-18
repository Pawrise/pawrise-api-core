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
  reminderNotFound: () => new AppError(404, 'REMINDER_NOT_FOUND', 'Reminder not found'),
  zoneNotFound: () => new AppError(404, 'ZONE_NOT_FOUND', 'Zone not found'),
  notificationNotFound: () => new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found'),
  alertNotFound: () => new AppError(404, 'ALERT_NOT_FOUND', 'Alert not found'),
  notChief: () => new AppError(403, 'NOT_CHIEF', 'Not chief'),
  ownerNotFound: () => new AppError(404, 'OWNER_NOT_FOUND', 'Owner not found'),
  invitationNotFound: () => new AppError(404, 'INVITATION_NOT_FOUND', 'Invitation not found'),
  invitationAlreadyPending: () =>
    new AppError(409, 'INVITATION_ALREADY_PENDING', 'Invitation already pending'),
  alreadyOwner: () => new AppError(409, 'ALREADY_OWNER', 'Already owner'),
  aiUnavailable: () => new AppError(503, 'AI_UNAVAILABLE', 'AI unavailable'),
  directoryUnavailable: () => new AppError(503, 'DIRECTORY_UNAVAILABLE', 'User directory unavailable'),
} as const;
