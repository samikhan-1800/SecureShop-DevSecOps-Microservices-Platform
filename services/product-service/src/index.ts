import { PrismaClient } from '@prisma/client';
import { createApp } from './app';
import { start } from './lib/server';
import { prismaProductRepository } from './repository';

const prisma = new PrismaClient();
const app = createApp({ products: prismaProductRepository(prisma) });

start(app, Number(process.env.PORT ?? 3002), () => prisma.$disconnect());
