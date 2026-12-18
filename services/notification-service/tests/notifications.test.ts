import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp, formatMoney, MailError, memoryLog, render, type EmailStatus, type Mailer, type Publisher } from '../src/app';
import { renderOrderStatus, renderTest, STATUS_COPY } from '../src/templates';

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

function fakeMailer(failWith?: string): Mailer & { outbox: { to: string; subject: string; html: string }[]; verified: string[] } {
  const outbox: { to: string; subject: string; html: string }[] = [];
  const verified: string[] = [];
  const status: EmailStatus = {
    provider: 'ses',
    sandbox: true,
    sendingEnabled: true,
    sender: 'shop@example.com',
    identities: [{ identity: 'shop@example.com', type: 'EMAIL_ADDRESS', verified: true, status: 'SUCCESS' }],
    quota: { max24Hour: 200, sentLast24Hours: 3, maxPerSecond: 1 },
  };
  return {
    provider: 'ses',
    outbox,
    verified,
    async send(m) {
      if (failWith) throw new MailError(failWith, 'nope');
      outbox.push(m);
      return `ses-${outbox.length}`;
    },
    status: async () => status,
    async verify(email) {
      if (failWith) throw new MailError(failWith, 'nope');
      if (verified.includes(email)) return 'already_exists';
      verified.push(email);
      return 'pending';
    },
  };
}

const order = () => ({
  id: randomUUID(),
  receiptNumber: 'SS-20261219-ABCDEF12',
  status: 'PAID',
  totalCents: 12345,
  subtotalCents: 15000,
  discountCents: 2655,
  shippingCents: 0,
  trackingNumber: null,
  createdAt: new Date().toISOString(),
  items: [{ name: 'Lamp <b>', quantity: 2, unitPriceCents: 6172 }],
  shippingAddress: { fullName: 'Una User', line1: '1 Main St', line2: null, city: 'Springfield', state: 'IL', postalCode: '62701', country: 'US' },
});

const confirmation = () => ({ type: 'order_confirmation', userId: randomUUID(), email: 'buyer@example.com', name: 'Una User', order: order() });
const legacy = () => ({
  type: 'order_confirmation',
  userId: randomUUID(),
  email: 'buyer@example.com',
  data: { orderId: randomUUID(), totalCents: 12345, itemCount: 3 },
});

const post = (app: ReturnType<typeof createApp>, body: object) =>
  request(app).post('/notifications').set('x-internal-token', INTERNAL).send(body);
const asAdmin = <T extends request.Test>(t: T) =>
  t.set('x-internal-token', INTERNAL).set('x-user-id', randomUUID()).set('x-user-role', 'ADMIN');

describe('notification-service', () => {
  it('formats money', () => {
    expect(formatMoney(12345)).toBe('$123.45');
  });

  it('e-mails the customer and copies the ops topic', async () => {
    const publisher = fakePublisher();
    const mailer = fakeMailer();
    const app = createApp({ publisher, mailer, internalToken: INTERNAL, storefrontUrl: 'http://shop.test' });
    const body = confirmation();
    const res = await post(app, body);

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ channel: 'sns', email: { status: 'sent', messageId: 'ses-1' }, sns: { status: 'sent' } });
    expect(mailer.outbox[0].to).toBe('buyer@example.com');
    expect(mailer.outbox[0].subject).toContain(body.order.id.slice(0, 8).toUpperCase());
    expect(mailer.outbox[0].html).toContain('$123.45');
    expect(mailer.outbox[0].html).toContain(`http://shop.test/orders/${body.order.id}`);
    expect(mailer.outbox[0].html).toContain('Lamp &lt;b&gt;');
    expect(publisher.sent[0].message).toContain('$123.45');

    const recent = await request(app).get('/notifications/recent').set('x-internal-token', INTERNAL);
    expect(recent.body.items).toHaveLength(1);
  });

  it('renders every fulfilment status update', async () => {
    const mailer = fakeMailer();
    const app = createApp({ publisher: fakePublisher(), mailer, internalToken: INTERNAL });
    for (const status of Object.keys(STATUS_COPY)) {
      const res = await post(app, { ...confirmation(), type: 'order_status', note: 'Left the warehouse', order: { ...order(), status, trackingNumber: '1Z99' } });
      expect(res.status).toBe(202);
    }
    const shipped = mailer.outbox.find((m) => m.subject.endsWith('has shipped'))!;
    expect(shipped.html).toContain('1Z99');
    expect(shipped.html).toContain('Left the warehouse');
    const unknown = renderOrderStatus({ order: { ...order(), status: 'LOST' } });
    expect(unknown.subject).toMatch(/was updated$/);
  });

  it('still accepts the previous order payload and sends welcome e-mails', async () => {
    const mailer = fakeMailer();
    const app = createApp({ publisher: fakePublisher(), mailer, internalToken: INTERNAL, storefrontUrl: 'http://shop.test' });
    expect((await post(app, legacy())).status).toBe(202);
    const res = await post(app, { type: 'welcome', userId: randomUUID(), email: 'new@example.com', name: 'Nia New' });
    expect(res.status).toBe(202);
    expect(mailer.outbox[1].subject).toBe('Welcome to SecureShop, Nia!');
    expect(render({ type: 'welcome', userId: randomUUID(), email: 'a@b.co', name: 'A' }).orderId).toBeNull();
  });

  it('skips e-mail when it is not configured and still publishes to SNS', async () => {
    const app = createApp({ publisher: fakePublisher(), internalToken: INTERNAL });
    const res = await post(app, confirmation());
    expect(res.status).toBe(202);
    expect(res.body.email).toEqual({ status: 'skipped', error: 'email_disabled' });
    const noRecipient = await post(createApp({ publisher: fakePublisher(), mailer: fakeMailer(), internalToken: INTERNAL }), {
      ...legacy(),
      email: undefined,
    });
    expect(noRecipient.body.email.error).toBe('no_recipient');
  });

  it('records SES failures (e.g. sandbox recipients) without losing the SNS copy', async () => {
    const app = createApp({ publisher: fakePublisher(), mailer: fakeMailer('recipient_not_verified'), internalToken: INTERNAL });
    const res = await post(app, confirmation());
    expect(res.status).toBe(202);
    expect(res.body.email).toEqual({ status: 'failed', error: 'recipient_not_verified' });
  });

  it('answers 502 when no channel delivered', async () => {
    const app = createApp({ publisher: fakePublisher(true), mailer: fakeMailer('send_failed'), internalToken: INTERNAL });
    const res = await post(app, confirmation());
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('publish_failed');
  });

  it('is internal-only and validates input', async () => {
    const app = createApp({ publisher: fakePublisher(), internalToken: INTERNAL });
    expect((await request(app).post('/notifications').send(confirmation())).status).toBe(401);
    expect((await post(app, { ...confirmation(), type: 'spam' })).status).toBe(400);
    expect((await post(app, { ...confirmation(), email: 'not-an-email' })).status).toBe(400);
  });

  it('caps the in-memory delivery log', async () => {
    const log = memoryLog(2);
    for (let i = 0; i < 3; i++) {
      await log.add({ id: String(i), type: 't', userId: 'u', recipient: null, subject: 's', orderId: null, email: { status: 'skipped' }, sns: { status: 'sent' }, sentAt: '' });
    }
    expect((await log.recent(10)).map((r) => r.id)).toEqual(['2', '1']);
  });
});

describe('notification-service: admin', () => {
  it('is admin-only', async () => {
    const app = createApp({ publisher: fakePublisher(), internalToken: INTERNAL });
    expect((await request(app).get('/admin/notifications')).status).toBe(401);
    const customer = await request(app)
      .get('/admin/notifications')
      .set('x-internal-token', INTERNAL)
      .set('x-user-id', randomUUID())
      .set('x-user-role', 'CUSTOMER');
    expect(customer.status).toBe(403);
  });

  it('shows the delivery log with a summary', async () => {
    const app = createApp({ publisher: fakePublisher(), mailer: fakeMailer(), internalToken: INTERNAL });
    await post(app, confirmation());
    await post(app, { ...legacy(), email: undefined });
    const res = await asAdmin(request(app).get('/admin/notifications?limit=10'));
    expect(res.body.summary).toEqual({ total: 2, emailed: 1, failed: 0, skipped: 1 });
    expect((await asAdmin(request(app).get('/admin/notifications?limit=0'))).status).toBe(400);
  });

  it('reports SES status, verifies addresses and sends test e-mails', async () => {
    const mailer = fakeMailer();
    const app = createApp({ publisher: fakePublisher(), mailer, internalToken: INTERNAL });
    const status = await asAdmin(request(app).get('/admin/email/status'));
    expect(status.body).toMatchObject({ provider: 'ses', sandbox: true, sender: 'shop@example.com', opsChannel: 'sns' });

    const v1 = await asAdmin(request(app).post('/admin/email/verify')).send({ email: 'Ops@Example.com' });
    expect(v1.status).toBe(202);
    expect(v1.body).toEqual({ email: 'ops@example.com', result: 'pending' });
    expect((await asAdmin(request(app).post('/admin/email/verify')).send({ email: 'ops@example.com' })).body.result).toBe('already_exists');

    const test = await asAdmin(request(app).post('/admin/email/test')).send({ email: 'ops@example.com' });
    expect(test.status).toBe(202);
    expect(mailer.outbox[0].subject).toBe(renderTest().subject);
    expect((await asAdmin(request(app).get('/admin/notifications'))).body.items[0].type).toBe('test');
  });

  it('explains when e-mail is disabled or SES fails', async () => {
    const disabled = createApp({ publisher: fakePublisher(), internalToken: INTERNAL });
    expect((await asAdmin(request(disabled).get('/admin/email/status'))).body.provider).toBe('disabled');
    expect((await asAdmin(request(disabled).post('/admin/email/verify')).send({ email: 'a@b.co' })).status).toBe(503);
    expect((await asAdmin(request(disabled).post('/admin/email/test')).send({ email: 'a@b.co' })).status).toBe(502);

    const broken = createApp({ publisher: fakePublisher(), mailer: fakeMailer('verify_failed'), internalToken: INTERNAL });
    expect((await asAdmin(request(broken).post('/admin/email/verify')).send({ email: 'a@b.co' })).status).toBe(502);
    const statusFails = createApp({
      publisher: fakePublisher(),
      mailer: { ...fakeMailer(), status: async () => Promise.reject(new Error('aws down')) },
      internalToken: INTERNAL,
    });
    expect((await asAdmin(request(statusFails).get('/admin/email/status'))).status).toBe(502);
  });
});
