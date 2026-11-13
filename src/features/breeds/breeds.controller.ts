import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ValidationError } from '../../domain/errors';
import { searchKey } from '../../domain/pet-rules';
import { PrismaService } from '../../infra/prisma.service';
import { AuthGuard } from '../shared/auth.guard';
import type { BreedDto } from '../shared/pet.dto';

/** Races du chien (`species_code = dog`, D2). Quelques dizaines de lignes : filtrées en mémoire. */
@Controller('breeds')
@UseGuards(AuthGuard)
export class BreedsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query('q') q?: unknown, @Query('limit') limitParam?: unknown): Promise<{ items: BreedDto[] }> {
    if (q !== undefined && (typeof q !== 'string' || q.length > 100)) {
      throw ValidationError.field('q', typeof q === 'string' ? 'TOO_LONG' : 'INVALID_TYPE');
    }
    const limit = parseLimit(limitParam);
    const breeds = await this.prisma.breed.findMany({
      where: { speciesCode: 'dog' },
      select: { code: true, name: true },
    });

    const needle = searchKey(q ?? '');
    const sorted = breeds.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
    // « Croisé » (`mixed`) en tête quand `q` est vide (D2) ; sinon tri par nom.
    const items = needle
      ? sorted.filter((b) => searchKey(b.name).includes(needle))
      : [...sorted.filter((b) => b.code === 'mixed'), ...sorted.filter((b) => b.code !== 'mixed')];
    return { items: items.slice(0, limit) };
  }
}

function parseLimit(value: unknown): number {
  if (value === undefined) return 50;
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 100) throw ValidationError.field('limit', 'INVALID_LIMIT');
  return n;
}
