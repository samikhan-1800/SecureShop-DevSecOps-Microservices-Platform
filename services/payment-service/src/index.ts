import { createApp } from './app';
import { requiredEnv, start } from './lib/server';

const app = createApp({ internalToken: requiredEnv('INTERNAL_TOKEN') });

start(app, Number(process.env.PORT ?? 3005));
