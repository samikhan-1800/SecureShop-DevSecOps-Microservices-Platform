import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, formatMoney, type Publisher } from '../src/app';

const INTERNAL = 'internal-test-token';

function fakePublisher(fail = false): Publisher & { sent: { subject: string; message: string }[] } {
  const sent: { subject: string; message: string }[] = [];
  return {
    channel: 'sns',
    sent,
    async publish(subject, message) {
      if (fail) throw new Error('sns down');
      sent.push({ subject, message });
      return `msg-${sent.length}`;
    },
  };
}

const payload = () => ({
  type: 'order_confirmation',
  userId: randomUUID(),
  email: 'buyer@example.com',
  data: { orderId: randomUUID(), totalCents: 12345, itemCount: 3 },
});

describe('notification-service', () => {
  it('formats money', () => {
    expect(formatMoney(12345)).toBe('$123.45');
  });

  it('publishes an order confirmation', async () => {
    const publisher = fakePublisher();
    const app = createApp({ publisher, internalToken: INTERNAL });
    const body = payload();
    const res = await request(app).post('/notifications').set('x-internal-token', INTERNAL).send(body);

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ channel: 'sns', messageId: 'msg-1' });
    expect(publisher.sent[0].subject).toContain(body.data.orderId.slice(0, 8).toUpperCase());
    expect(publisher.sent[0].message).toContain('$123.45');

    const recent = await request(app).get('/notifications/recent').set('x-internal-token', INTERNAL);
    expect(recent.body.items).toHaveLength(1);
  });

  it('reports publish failures as 502', async () => {
    const app = createApp({ publisher: fakePublisher(true), internalToken: INTERNAL });
    const res = await request(app).post('/notifications').set('x-internal-token', INTERNAL).send(payload());
    expect(res.status).toBe(502);
  });

  it('is internal-only and validates input', async () => {
    const app = createApp({ publisher: fakePublisher(), internalToken: INTERNAL });
    expect((await request(app).post('/notifications').send(payload())).status).toBe(401);
    const bad = await request(app)
      .post('/notifications')
      .set('x-internal-token', INTERNAL)
      .send({ ...payload(), type: 'spam' });
    expect(bad.status).toBe(400);
  });
});
