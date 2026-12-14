import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { ENV, type Env } from '../config/env';

/** Nom d'un fichier stocké : UUID aléatoire (non devinable) + extension, rien d'autre (pas de chemin). */
export const PHOTO_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

/** Préfixe public des photos, servies par l'API elle-même (hors `/v1`, comme le ferait un CDN). */
export const PHOTO_ROUTE = '/media/pets';

/**
 * Photos des chiens sur disque (dossier PHOTO_DIR, ignoré par git). Remplaçable plus tard par un stockage
 * objet : seul le nom du fichier est gardé en base (`pet.photo`), l'URL est construite à la lecture.
 */
@Injectable()
export class PhotoStorage implements OnModuleInit {
  private readonly logger = new Logger(PhotoStorage.name);
  readonly dir: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.dir = isAbsolute(env.PHOTO_DIR) ? env.PHOTO_DIR : resolve(process.cwd(), env.PHOTO_DIR);
  }

  async onModuleInit(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  async save(bytes: Buffer, extension: 'jpg' | 'png'): Promise<string> {
    const name = `${randomUUID()}.${extension}`;
    await writeFile(join(this.dir, name), bytes, { flag: 'wx', mode: 0o644 });
    return name;
  }

  /** Suppression au mieux : un fichier orphelin ne doit pas faire échouer la requête. */
  async remove(name: string | null | undefined): Promise<void> {
    if (!name || !PHOTO_FILE.test(name)) return;
    try {
      await rm(join(this.dir, name), { force: true });
    } catch (e) {
      this.logger.warn(`Photo non supprimée (${name}) : ${(e as Error).message}`);
    }
  }

  /**
   * Suppression exigée (purge d'un compte, RGPD art. 17) : un échec fait échouer l'appelant, qui réessaie.
   * Un fichier déjà absent n'est pas une erreur (purge idempotente).
   */
  async removeOrFail(name: string): Promise<void> {
    if (!PHOTO_FILE.test(name)) return;
    await rm(join(this.dir, name), { force: true });
  }

  isStoredFile(photo: string | null): photo is string {
    return photo !== null && PHOTO_FILE.test(photo);
  }

  url(name: string): string {
    return `${this.env.PUBLIC_BASE_URL}${PHOTO_ROUTE}/${name}`;
  }
}
