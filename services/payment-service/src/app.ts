import { randomBytes } from 'node:crypto';
import express, { type Express } from 'express';
import helmet from 'helmet';
import client from 'prom-client';
import { z } from 'zod';
import { errorHandler, HttpError, isUuid, notFound, requireInternal } from './lib/http';
import { instrument, registry } from './lib/observability';
import { decide } from './payments';

export interface Payment {
  id: string;
  orderRef: string;
  amountCents: number;
  status: 'approved' | 'declined';
  reason?: string;
  last4: string;
  createdAt: string;
}

const paymentsTotal = new client.Counter({
  name: 'payments_total',
  help: 'Payment attempts by outcome',
  labelNames: ['status'] as const,
  registers: [registry],
});

const chargeSchema = z.object({
  orderRef: z.string().refine(isUuid, 'orderRef must be a UUID'),
  amountCents: z.number().int().positive(),
  card: z.object({
    number: z.string().trim().min(12).max(23),
    expiry: z.string().trim().regex(/^\d{2}\/\d{2}$/),
    cvc: z.string().trim().regex(/^\d{3,4}$/),
    name: z.string().trim().min(1).max(80),
  }),
});

/**
 * Mock payment processor. Card data is validated and immediately discarded:
 * only the last 4 digits are kept, and request bodies are never logged.
 */
export function createApp(deps: { internalToken: string; now?: () => Date }): Express {
  const ledger = new Map<string, Payment>();
  const now = deps.now ?? (() => new Date());

  const app = express();
  instrument(app);
  app.use(helmet());
  app.use(express.json({ limit: '4kb' }));

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/health/ready', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/payments', requireInternal(deps.internalToken), (req, res) => {
    const body = chargeSchema.parse(req.body);
    const decision = decide(body.card, body.amountCents, now());
    const digits = body.card.number.replace(/\D/g, '');
    const payment: Payment = {
      id: `pay_${randomBytes(10).toString('hex')}`,
      orderRef: body.orderRef,
      amountCents: body.amountCents,
      status: decision.status,
      ...(decision.status === 'declined' ? { reason: decision.reason } : {}),
      last4: digits.slice(-4),
      createdAt: now().toISOString(),
    };
    ledger.set(payment.id, payment);
    if (ledger.size > 1000) ledger.delete(ledger.keys().next().value as string);
    paymentsTotal.inc({ status: payment.status });
    req.log.info({ paymentId: payment.id, orderRef: payment.orderRef, status: payment.status }, 'payment processed');
    res.status(200).json(payment);
  });

  app.get('/payments/:id', requireInternal(deps.internalToken), (req, res) => {
    const payment = ledger.get(String(req.params.id));
    if (!payment) throw new HttpError(404, 'payment_not_found');
    res.json(payment);
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
