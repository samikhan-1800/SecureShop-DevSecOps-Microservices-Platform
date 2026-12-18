import Redis from 'ioredis';
import { createApp, disabledMailer, memoryLog } from './app';
import { logger } from './lib/observability';
import { requiredEnv, start } from './lib/server';
import { redisLog, sesMailer } from './mailer';
import { logPublisher, snsPublisher } from './publishers';

const region = process.env.AWS_REGION ?? 'us-east-1';
const topicArn = process.env.SNS_TOPIC_ARN;
const publisher = topicArn ? snsPublisher(topicArn, region) : logPublisher();
// SES is used whenever the service runs on AWS (EMAIL_PROVIDER=ses in the manifest).
const mailer = process.env.EMAIL_PROVIDER === 'ses' ? sesMailer(region, process.env.SES_FROM_EMAIL || undefined) : disabledMailer();

let redis: Redis | undefined;
if (process.env.REDIS_PASSWORD) {
  redis = new Redis({
    host: process.env.REDIS_HOST ?? 'redis',
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
  });
  redis.on('error', (err) => logger.warn({ err: err.message }, 'redis error'));
}

logger.info({ channel: publisher.channel, email: mailer.provider, log: redis ? 'redis' : 'memory' }, 'notification channels selected');

const app = createApp({
  publisher,
  mailer,
  log: redis ? redisLog(redis) : memoryLog(),
  internalToken: requiredEnv('INTERNAL_TOKEN'),
  storefrontUrl: process.env.STOREFRONT_URL || undefined,
});

start(app, Number(process.env.PORT ?? 3006), async () => {
  await redis?.quit();
});
