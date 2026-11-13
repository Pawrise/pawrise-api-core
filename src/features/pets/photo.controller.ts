import { Controller, HttpCode, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import multer from 'multer';
import { Errors, ValidationError } from '../../domain/errors';
import { MAX_PHOTO_BYTES, sniffImage } from '../../domain/image-format';
import { isSamplePhoto, type SamplePhoto } from '../../domain/pet-rules';
import { PhotoStorage } from '../../infra/photo-storage';
import { PrismaService } from '../../infra/prisma.service';
import { AuthGuard, CurrentUserId } from '../shared/auth.guard';
import type { PetDto } from '../shared/pet.dto';
import { Pets } from '../shared/pets';

// Fichier gardé en mémoire (1,5 Mo au plus), vérifié puis écrit sur disque : rien n'est écrit avant le contrôle.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 5, parts: 6 },
}).single('file');

/**
 * `POST /pets/{petId}/photo`, deux formes selon le Content-Type (contrat) :
 * - `multipart/form-data`, champ `file` : ma photo (JPEG ou PNG, 1,5 Mo), stockée par l'API → `photoUrl` ;
 * - `application/json` `{ "sample": "sample_2" }` : photo d'exemple embarquée dans l'app → `photoSample`.
 *   `photoSample` est accepté comme synonyme de `sample` (nom du champ dans le `Pet` renvoyé).
 * La nouvelle photo remplace l'ancienne, dont le fichier est supprimé.
 */
@Controller('pets/:petId/photo')
@UseGuards(AuthGuard)
export class PhotoController {
  constructor(
    private readonly pets: Pets,
    private readonly photos: PhotoStorage,
    private readonly prisma: PrismaService,
  ) {}

  @Post()
  @HttpCode(200)
  async set(
    @CurrentUserId() userId: string,
    @Param('petId') petId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PetDto> {
    const before = await this.pets.getForUser(petId, userId);

    let photo: string;
    if (req.is('multipart/form-data')) {
      const file = await readUpload(req, res);
      if (!file) throw ValidationError.field('file', 'REQUIRED');
      const format = sniffImage(file.buffer);
      if (!format) throw ValidationError.field('file', 'UNSUPPORTED_FORMAT');
      photo = await this.photos.save(file.buffer, format.extension);
    } else if (req.is('application/json')) {
      photo = sampleFrom(req.body);
    } else {
      throw Errors.unsupportedMediaType();
    }

    try {
      await this.prisma.pet.update({ where: { id: before.id }, data: { photo } });
    } catch (e) {
      await this.photos.remove(photo);
      throw e;
    }
    if (before.photo !== photo) await this.photos.remove(before.photo);
    return this.pets.toDto(await this.pets.getForUser(petId, userId));
  }
}

function readUpload(req: Request, res: Response): Promise<Express.Multer.File | undefined> {
  return new Promise((resolve, reject) => {
    upload(req, res, (err: unknown) => {
      if (!err) return resolve(req.file);
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return reject(Errors.fileTooLarge());
        if (err.code === 'LIMIT_UNEXPECTED_FILE')
          return reject(ValidationError.field(err.field ?? 'file', 'UNKNOWN_FIELD'));
        return reject(ValidationError.field('file', 'INVALID'));
      }
      // Corps multipart mal formé (busboy).
      reject(ValidationError.field('file', 'INVALID'));
    });
  });
}

function sampleFrom(body: unknown): SamplePhoto {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw ValidationError.field('sample', 'REQUIRED');
  }
  const record = body as Record<string, unknown>;
  const unknown = Object.keys(record).filter((k) => k !== 'sample' && k !== 'photoSample');
  if (unknown.length > 0)
    throw new ValidationError(unknown.map((field) => ({ field, code: 'UNKNOWN_FIELD' })));
  const field = 'sample' in record ? 'sample' : 'photoSample';
  const value = record.sample ?? record.photoSample;
  if (value === undefined || value === null) throw ValidationError.field('sample', 'REQUIRED');
  if (!isSamplePhoto(value)) throw ValidationError.field(field, 'UNKNOWN_SAMPLE');
  return value;
}
