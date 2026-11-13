import { Injectable } from '@nestjs/common';

/** Heure courante, remplaçable en test. */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}
