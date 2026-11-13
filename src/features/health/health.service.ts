import { Injectable } from '@nestjs/common';
import { ValidationError } from '../../domain/errors';
import {
  INDICATORS,
  emptySeries,
  PERIODS,
  seriesFor,
  simulateHealth,
  simulatedCollarStatus,
  type IndicatorCode,
  type Period,
  type SimulatedHealth,
} from '../../domain/health-simulation';
import { Clock } from '../../infra/clock';
import { scenarioOf, type LoadedPet } from '../shared/pets';

/**
 * Santé du chien, générée à partir de son scénario simulé (en attendant TimescaleDB et l'IA-ENGINE).
 * Contrat : sans collier, pas de mesure → indicateurs, score, état et synthèse à `null`.
 */
@Injectable()
export class HealthService {
  constructor(private readonly clock: Clock) {}

  /** Simulation du chien, ou `null` s'il n'a pas de collier (aucune mesure possible). */
  simulation(pet: LoadedPet): SimulatedHealth | null {
    if (pet.collarAssignments.length === 0) return null;
    return simulateHealth(pet.name, scenarioOf(pet));
  }

  dashboard(pet: LoadedPet) {
    const sim = this.simulation(pet);
    if (!sim) {
      return {
        score: null,
        state: null,
        summary: null,
        indicators: {
          heartRate: null,
          atrialFibrillation: null,
          activity: null,
          sleep: null,
          temperature: null,
        },
        collar: null,
      };
    }
    const i = sim.indicators;
    return {
      score: sim.score,
      state: sim.state,
      summary: sim.summary,
      indicators: {
        heartRate: { state: i.heart_rate.state, heartRateBpm: Math.round(i.heart_rate.current) },
        atrialFibrillation: {
          state: i.atrial_fibrillation.state,
          irregularBeatDetected: i.atrial_fibrillation.current > 0,
        },
        activity: { state: i.activity.state, activityMin: Math.round(i.activity.current) },
        sleep: { state: i.sleep.state, sleepMin: Math.round(i.sleep.current) },
        temperature: { state: i.temperature.state, temperatureC: i.temperature.current },
      },
      collar: simulatedCollarStatus(this.clock.now()),
    };
  }

  indicator(pet: LoadedPet, code: IndicatorCode, period: Period) {
    const sim = this.simulation(pet);
    if (!sim) {
      const now = this.clock.now();
      return {
        indicator: code,
        period,
        unit: UNITS[code],
        state: null,
        current: null,
        message: null,
        detail: null,
        normalRange: null,
        points: emptySeries(period, now),
      };
    }
    const ind = sim.indicators[code];
    return {
      indicator: code,
      period,
      unit: ind.unit,
      state: ind.state,
      current: ind.current,
      message: ind.message,
      detail: ind.detail,
      normalRange: ind.normalRange,
      points: seriesFor(ind, period, this.clock.now()),
    };
  }
}

const UNITS = {
  heart_rate: 'bpm',
  atrial_fibrillation: 'count',
  activity: 'min',
  sleep: 'min',
  temperature: 'celsius',
} as const;

export function parseIndicator(value: string): IndicatorCode {
  if (!(INDICATORS as readonly string[]).includes(value))
    throw ValidationError.field('indicator', 'INVALID_INDICATOR');
  return value as IndicatorCode;
}

export function parsePeriod(value: unknown): Period {
  if (value === undefined) return 'today';
  if (typeof value !== 'string' || !(PERIODS as readonly string[]).includes(value)) {
    throw ValidationError.field('period', 'INVALID_PERIOD');
  }
  return value as Period;
}
