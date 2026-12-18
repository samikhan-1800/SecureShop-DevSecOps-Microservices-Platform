import { randomUUID } from 'node:crypto';
import express, { type Express } from 'express';
import helmet from 'helmet';
import client from 'prom-client';
import { z } from 'zod';
import { errorHandler, HttpError, isUuid, notFound, requireAdmin, requireInternal } from './lib/http';
import { instrument, registry } from './lib/observability';
import {
  renderOrderConfirmation,
  renderOrderStatus,
  renderTest,
  renderWelcome,
  shortId,
  type Rendered,
} from './templates';

export { formatMoney } from './templates';

/** Ops fan-out (Amazon SNS topic). */
export interface Publisher {
  readonly channel: 'sns' | 'log';
  publish(subject: string, message: string, attributes: Record<string, string>): Promise<string>;
}

export interface EmailStatus {
  provider: 'ses' | 'disabled';
  sandbox: boolean | null;
  sendingEnabled: boolean | null;
  sender: string | null;
  identities: { identity: string; type: string; verified: boolean; status: string }[];
  quota: { max24Hour: number; sentLast24Hours: number; maxPerSecond: number } | null;
}

/** Customer e-mail (Amazon SES). */
export interface Mailer {
  readonly provider: 'ses' | 'disabled';
  /** Throws MailError when the message cannot be sent. */
  send(message: { to: string; subject: string; html: string; text: string }): Promise<string>;
  status(): Promise<EmailStatus>;
  /** Starts SES verification: AWS e-mails a confirmation link to the address. */
  verify(email: string): Promise<'pending' | 'already_exists'>;
}

export class MailError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface DeliveryResult {
  status: 'sent' | 'failed' | 'skipped';
  messageId?: string;
  error?: string;
}

export interface SentNotification {
  id: string;
  type: string;
  userId: string;
  recipient: string | null;
  subject: string;
  orderId: string | null;
  email: DeliveryResult;
  sns: DeliveryResult;
  sentAt: string;
}

/** Shared delivery log (Redis in the cluster, so every replica sees the same history). */
export interface DeliveryLog {
  add(record: SentNotification): Promise<void>;
  recent(limit: number): Promise<SentNotification[]>;
}

export function memoryLog(max = 200): DeliveryLog {
  const items: SentNotification[] = [];
  return {
    async add(record) {
      items.unshift(record);
      items.length = Math.min(items.length, max);
    },
    recent: async (limit) => items.slice(0, limit),
  };
}

export function disabledMailer(): Mailer {
  return {
    provider: 'disabled',
    async send() {
      throw new MailError('email_disabled', 'e-mail delivery is not configured');
    },
    status: async () => ({ provider: 'disabled', sandbox: null, sendingEnabled: null, sender: null, identities: [], quota: null }),
    async verify() {
      throw new MailError('email_disabled', 'e-mail delivery is not configured');
    },
  };
}

const sent = new client.Counter({
  name: 'notifications_sent_total',
  help: 'Notifications by type, channel and result',
  labelNames: ['type', 'channel', 'result'] as const,
  registers: [registry],
});

const uuid = z.string().refine(isUuid);
const email = z.string().trim().toLowerCase().email().max(254);

const address = z
  .object({
    fullName: z.string(),
    line1: z.string(),
    line2: z.string().nullable().optional(),
    city: z.string(),
    state: z.string(),
    postalCode: z.string(),
    country: z.string(),
  })
  .passthrough();

const orderSchema = z
  .object({
    id: uuid,
    receiptNumber: z.string().optional(),
    status: z.string().optional(),
    totalCents: z.number().int().nonnegative(),
    subtotalCents: z.number().int().nonnegative().optional(),
    discountCents: z.number().int().nonnegative().optional(),
    shippingCents: z.number().int().nonnegative().optional(),
    trackingNumber: z.string().nullable().optional(),
    createdAt: z.string().optional(),
    items: z.array(z.object({ name: z.string(), quantity: z.number().int(), unitPriceCents: z.number().int() })).max(100).optional(),
    shippingAddress: address.nullable().optional(),
  })
  .passthrough();

const orderNotification = z.object({
  type: z.enum(['order_confirmation', 'order_status']),
  userId: uuid,
  email: email.optional(),
  name: z.string().max(80).optional(),
  note: z.string().max(300).optional(),
  order: orderSchema,
});

/** Payload sent by order-service before the fulfilment release (kept for rolling updates). */
const legacyOrderConfirmation = z.object({
  type: z.literal('order_confirmation'),
  userId: uuid,
  email: email.optional(),
  data: z.object({ orderId: uuid, totalCents: z.number().int().nonnegative(), itemCount: z.number().int().positive() }),
});

const welcome = z.object({ type: z.literal('welcome'), userId: uuid, email, name: z.string().min(1).max(80) });

const notifySchema = z.union([orderNotification, legacyOrderConfirmation, welcome]);
type Notify = z.infer<typeof notifySchema>;

export function render(input: Notify, storefrontUrl?: string): Rendered & { orderId: string | null } {
  if (input.type === 'welcome') return { ...renderWelcome({ name: input.name, storefrontUrl }), orderId: null };
  if ('data' in input) {
    const order = { id: input.data.orderId, totalCents: input.data.totalCents };
    return { ...renderOrderConfirmation({ order, storefrontUrl }), orderId: order.id };
  }
  const args = { name: input.name, order: input.order, storefrontUrl };
  const rendered = input.type === 'order_status' ? renderOrderStatus({ ...args, note: input.note }) : renderOrderConfirmation(args);
  return { ...rendered, orderId: input.order.id };
}

export function createApp(deps: {
  publisher: Publisher;
  internalToken: string;
  mailer?: Mailer;
  log?: DeliveryLog;
  storefrontUrl?: string;
}): Express {
  const mailer = deps.mailer ?? disabledMailer();
  const log = deps.log ?? memoryLog();
  const admin = requireAdmin(deps.internalToken);
  const app = express();
  instrument(app);
  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));

  async function sendEmail(type: string, to: string | undefined, message: Rendered): Promise<DeliveryResult> {
    if (mailer.provider === 'disabled') return { status: 'skipped', error: 'email_disabled' };
    if (!to) return { status: 'skipped', error: 'no_recipient' };
    try {
      const messageId = await mailer.send({ to, ...message });
      sent.inc({ type, channel: 'email', result: 'sent' });
      return { status: 'sent', messageId };
    } catch (err) {
      sent.inc({ type, channel: 'email', result: 'failed' });
      return { status: 'failed', error: err instanceof MailError ? err.code : 'send_failed' };
    }
  }

  async function publishOps(type: string, subject: string, text: string, attributes: Record<string, string>): Promise<DeliveryResult> {
    try {
      const messageId = await deps.publisher.publish(subject, text, attributes);
      sent.inc({ type, channel: deps.publisher.channel, result: 'sent' });
      return { status: 'sent', messageId };
    } catch {
      sent.inc({ type, channel: deps.publisher.channel, result: 'failed' });
      return { status: 'failed', error: 'publish_failed' };
    }
  }

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/health/ready', (_req, res) => {
    res.json({ status: 'ok', channel: deps.publisher.channel, email: mailer.provider });
  });

  app.post('/notifications', requireInternal(deps.internalToken), async (req, res) => {
    const input = notifySchema.parse(req.body);
    const message = render(input, deps.storefrontUrl);
    const [emailResult, snsResult] = await Promise.all([
      sendEmail(input.type, input.email, message),
      publishOps(input.type, message.subject, message.text, {
        type: input.type,
        ...(message.orderId ? { orderId: message.orderId } : {}),
      }),
    ]);
    const record: SentNotification = {
      id: randomUUID(),
      type: input.type,
      userId: input.userId,
      recipient: input.email ?? null,
      subject: message.subject,
      orderId: message.orderId,
      email: emailResult,
      sns: snsResult,
      sentAt: new Date().toISOString(),
    };
    await log.add(record).catch((err: unknown) => req.log.warn({ err }, 'could not write delivery log'));
    req.log.info(
      { notificationId: record.id, type: record.type, email: emailResult.status, emailError: emailResult.error, sns: snsResult.status },
      'notification processed',
    );
    const delivered = emailResult.status === 'sent' || snsResult.status === 'sent';
    if (!delivered) {
      res.status(502).json({ error: 'publish_failed', record });
      return;
    }
    res.status(202).json({ ...record, channel: deps.publisher.channel, messageId: snsResult.messageId ?? emailResult.messageId });
  });

  app.get('/notifications/recent', requireInternal(deps.internalToken), async (_req, res) => {
    res.json({ items: await log.recent(50) });
  });

  // ------------------------------------------------------------ admin
  app.get('/admin/notifications', ...admin, async (req, res) => {
    const limit = z.coerce.number().int().min(1).max(200).default(100).parse(req.query.limit);
    const items = await log.recent(limit);
    res.json({
      items,
      summary: {
        total: items.length,
        emailed: items.filter((i) => i.email.status === 'sent').length,
        failed: items.filter((i) => i.email.status === 'failed').length,
        skipped: items.filter((i) => i.email.status === 'skipped').length,
      },
    });
  });

  app.get('/admin/email/status', ...admin, async (_req, res) => {
    try {
      res.json({ ...(await mailer.status()), opsChannel: deps.publisher.channel });
    } catch {
      throw new HttpError(502, 'email_status_unavailable');
    }
  });

  app.post('/admin/email/verify', ...admin, async (req, res) => {
    const body = z.object({ email }).parse(req.body);
    try {
      const result = await mailer.verify(body.email);
      req.log.info({ result }, 'SES identity verification requested');
      res.status(202).json({ email: body.email, result });
    } catch (err) {
      throw new HttpError(err instanceof MailError && err.code === 'email_disabled' ? 503 : 502, err instanceof MailError ? err.code : 'verify_failed');
    }
  });

  app.post('/admin/email/test', ...admin, async (req, res) => {
    const body = z.object({ email }).parse(req.body);
    const result = await sendEmail('test', body.email, renderTest());
    await log.add({
      id: randomUUID(),
      type: 'test',
      userId: res.locals.userId as string,
      recipient: body.email,
      subject: renderTest().subject,
      orderId: null,
      email: result,
      sns: { status: 'skipped' },
      sentAt: new Date().toISOString(),
    });
    res.status(result.status === 'sent' ? 202 : 502).json(result);
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

export { shortId };
