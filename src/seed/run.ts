// `npm run db:seed` : races (toujours) et stock de colliers de développement (hors production).
import '../load-env';
import { PrismaClient } from '@prisma/client';
import { DEV_COLLARS, seedDevCollars, seedReferenceData, BREEDS } from './reference-data';

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    await seedReferenceData(prisma);
    console.log(`Races : ${BREEDS.length}`);
    if (process.env.NODE_ENV !== 'production') {
      await seedDevCollars(prisma);
      console.log(`Colliers de dev : ${DEV_COLLARS.join(', ')}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main();
