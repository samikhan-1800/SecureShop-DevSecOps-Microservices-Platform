import { createApp } from './app';
import { logger } from './lib/observability';
import { requiredEnv, start } from './lib/server';
import { logPublisher, snsPublisher } from './publishers';

const topicArn = process.env.SNS_TOPIC_ARN;
const publisher = topicArn ? snsPublisher(topicArn, process.env.AWS_REGION ?? 'us-east-1') : logPublisher();
logger.info({ channel: publisher.channel }, 'notification channel selected');

const app = createApp({ publisher, internalToken: requiredEnv('INTERNAL_TOKEN') });

start(app, Number(process.env.PORT ?? 3006));
