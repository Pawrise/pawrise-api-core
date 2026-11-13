import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { Errors, ValidationError } from '../../domain/errors';
import { alertsFor, telemetrySummary } from '../../domain/health-simulation';
import { ageInYears } from '../../domain/pet-rules';
import { Clock } from '../../infra/clock';
import { HealthService } from '../health/health.service';
import { orderedBreeds, Pets, weightKg } from '../shared/pets';
import { InternalTokenGuard } from './internal-token.guard';

/**
 * Les trois tools Core API du chatbot (pawrise-assistant, `HttpCoreApi`, ADR-004), avec
 * `PAWRISE_CORE_API_URL=http://localhost:3000/internal`. `ref` = identifiant du chien.
 * Réponses en snake_case : elles doivent valider les modèles pydantic `PetProfile`, `TelemetrySummary`
 * et `Alert` (extra="forbid"), donc exactement ces champs. Même chien, même scénario que les apps.
 */
@Controller('internal/pets/:ref')
@UseGuards(InternalTokenGuard)
export class InternalController {
  constructor(
    private readonly pets: Pets,
    private readonly health: HealthService,
    private readonly clock: Clock,
  ) {}

  @Get('profile')
  async profile(@Param('ref') ref: string) {
    const pet = await this.pets.getInternal(ref);
    const breed = orderedBreeds(pet)[0]?.name;
    return {
      pet_ref: pet.id,
      name: pet.name,
      species: 'dog' as const,
      breed: breed ?? 'race inconnue',
      // Le modèle exige un nombre : 0 quand l'information n'est pas renseignée (écart signalé dans le README).
      age_years: pet.birthDate ? ageInYears(pet.birthDate, this.clock.now()) : 0,
      weight_kg: weightKg(pet) ?? 0,
      declared_conditions: pet.medicalNotes ? [pet.medicalNotes] : [],
    };
  }

  /** Résumé des 1 à 7 derniers jours contre la baseline (jours 7 à 29) ; 404 `NO_TELEMETRY` sans collier. */
  @Get('telemetry')
  async telemetry(@Param('ref') ref: string, @Query('period_days') periodDays?: unknown) {
    const days = parsePeriodDays(periodDays);
    const pet = await this.pets.getInternal(ref);
    const sim = this.health.simulation(pet);
    if (!sim) throw Errors.noTelemetry();
    const t = telemetrySummary(sim, days);
    return {
      pet_ref: pet.id,
      period_days: t.periodDays,
      activity_delta_pct: t.activityDeltaPct,
      sleep_delta_pct: t.sleepDeltaPct,
      resting_hr_bpm: t.restingHrBpm,
      night_hr_peak_bpm: t.nightHrPeakBpm,
      baseline_ready: t.baselineReady,
    };
  }

  /** Alertes des `period_days` derniers jours (scénario `anomaly` : celles du jour) ; liste vide sans collier. */
  @Get('alerts')
  async alerts(@Param('ref') ref: string, @Query('period_days') periodDays?: unknown) {
    const days = parsePeriodDays(periodDays);
    const pet = await this.pets.getInternal(ref);
    const sim = this.health.simulation(pet);
    if (!sim) return [];
    return alertsFor(sim)
      .filter((a) => a.daysAgo < days)
      .map((a) => ({
        alert_id: `sim-${pet.id.slice(0, 8)}-${a.key}`,
        kind: a.kind,
        level: a.level,
        days_ago: a.daysAgo,
        summary: a.summary,
      }));
  }
}

/** Même bornes que le faux Core API de pawrise-assistant : 1 à 30, 7 par défaut. */
function parsePeriodDays(value: unknown): number {
  if (value === undefined) return 7;
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 30)
    throw ValidationError.field('period_days', 'INVALID_PERIOD_DAYS');
  return n;
}
