import { randomUUID } from 'node:crypto';
import express, { type Express } from 'express';
import helmet from 'helmet';
import client from 'prom-client';
import { z } from 'zod';
import { errorHandler, isUuid, notFound, requireInternal } from './lib/http';
import { instrument, registry } from './lib/observability';

export interface Publisher {
  readonly channel: 'sns' | 'log';
  publish(subject: string, message: string, attributes: Record<string, string>): Promise<string>;
}

export interface SentNotification {
  id: string;
  type: string;
  userId: string;
  channel: Publisher['channel'];
  subject: string;
  messageId: string;
  sentAt: string;
}

const sent = new client.Counter({
  name: 'notifications_sent_total',
  help: 'Notifications by type, channel and result',
  labelNames: ['type', 'channel', 'result'] as const,
  registers: [registry],
});

const notifySchema = z.object({
  type: z.literal('order_confirmation'),
  userId: z.string().refine(isUuid),
  email: z.string().email().optional(),
  data: z.object({
    orderId: z.string().refine(isUuid),
    totalCents: z.number().int().nonnegative(),
    itemCount: z.number().int().positive(),
  }),
});

export const formatMoney = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

export function render(input: z.infer<typeof notifySchema>) {
  const shortId = input.data.orderId.slice(0, 8).toUpperCase();
  return {
    subject: `SecureShop order ${shortId} confirmed`,
    message: [
      `Thanks for your order!`,
      ``,
      `Order:  ${shortId}`,
      `Items:  ${input.data.itemCount}`,
      `Total:  ${formatMoney(input.data.totalCents)}`,
      ``,
      `This is a simulated notification from the SecureShop demo platform.`,
    ].join('\n'),
  };
}

export function createApp(deps: { publisher: Publisher; internalToken: string }): Express {
  const recent: SentNotification[] = [];
  const app = express();
  instrument(app);
  app.use(helmet());
  app.use(express.json({ limit: '4kb' }));

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/health/ready', (_req, res) => {
    res.json({ status: 'ok', channel: deps.publisher.channel });
  });

  app.post('/notifications', requireInternal(deps.internalToken), async (req, res) => {
    const input = notifySchema.parse(req.body);
    const { subject, message } = render(input);
    try {
      const messageId = await deps.publisher.publish(subject, message, {
        type: input.type,
        orderId: input.data.orderId,
      });
      const record: SentNotification = {
        id: randomUUID(),
        type: input.type,
        userId: input.userId,
        channel: deps.publisher.channel,
        subject,
        messageId,
        sentAt: new Date().toISOString(),
      };
      recent.unshift(record);
      recent.length = Math.min(recent.length, 50);
      sent.inc({ type: input.type, channel: deps.publisher.channel, result: 'sent' });
      req.log.info({ notificationId: record.id, channel: record.channel, orderId: input.data.orderId }, 'notification sent');
      res.status(202).json(record);
    } catch (err) {
      sent.inc({ type: input.type, channel: deps.publisher.channel, result: 'failed' });
      req.log.error({ err }, 'notification publish failed');
      res.status(502).json({ error: 'publish_failed' });
    }
  });

  app.get('/notifications/recent', requireInternal(deps.internalToken), (_req, res) => {
    res.json({ items: recent });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
