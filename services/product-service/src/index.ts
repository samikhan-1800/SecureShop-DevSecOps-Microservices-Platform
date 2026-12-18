import { PrismaClient } from '@prisma/client';
import { createApp } from './app';
import { logger } from './lib/observability';
import { start } from './lib/server';
import { s3MediaStore } from './media';
import { prismaProductRepository } from './repository';

const prisma = new PrismaClient();
const media = s3MediaStore(process.env.MEDIA_BUCKET, process.env.AWS_REGION ?? 'us-east-1');
logger.info({ media: media.enabled ? 's3' : 'disabled' }, 'media storage selected');

const app = createApp({
  products: prismaProductRepository(prisma),
  media,
  internalToken: process.env.INTERNAL_TOKEN ?? '',
});

start(app, Number(process.env.PORT ?? 3002), () => prisma.$disconnect());
