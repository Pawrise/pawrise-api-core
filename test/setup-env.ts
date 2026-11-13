import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://pawrise_core:pawrise_core@localhost:54331/pawrise_core_test';
process.env.PUBLIC_BASE_URL = 'http://api.test';
process.env.JWT_ISSUER = 'https://auth.pawrise.fr';
process.env.JWT_AUDIENCE = 'pawrise-api';
process.env.PHOTO_DIR = mkdtempSync(join(tmpdir(), 'pawrise-photos-'));
delete process.env.INTERNAL_TOKEN;
delete process.env.DEV_ROUTES;
