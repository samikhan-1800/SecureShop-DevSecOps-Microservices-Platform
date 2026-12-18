import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { COOKIE_NAME, createApp, JWT_AUDIENCE, JWT_ISSUER, readCookie, type GatewayConfig } from '../src/app';

const SECRET = 'jwt-test-secret';
const INTERNAL = 'internal-test-token';

/** Upstream that echoes what it received - lets tests see exactly what the gateway forwards. */
function echoServer(opts: { healthy?: boolean } = {}): Promise<{ url: string; server: Server }> {
  const app = express();
  app.use(express.json());
  app.get('/health/ready', (_req, res) => {
    res.status(opts.healthy === false ? 503 : 200).json({ status: 'ok' });
  });
  app.post('/login', (req, res) => {
    if (req.body.password !== 'right-password') {
      res.status(401).json({ error: 'invalid_credentials' });
      return;
    }
    res.json({ user: { id: 'u1', email: req.body.email }, token: 'signed.jwt.token', expiresIn: 60 });
  });
  app.get('/me', (req, res) => {
    if (req.get('x-user-email') === 'gone@example.com') {
      res.status(404).json({ error: 'user_not_found' });
      return;
    }
    if (req.get('x-user-email') === 'fresh@example.com') {
      res.json({ user: { id: req.get('x-user-id'), email: 'fresh@example.com', name: 'Fresh Name', role: 'CUSTOMER', phone: '+1 555' } });
      return;
    }
    res.json({ method: req.method, url: req.originalUrl, headers: req.headers });
  });
  app.patch('/account/profile', (req, res) => {
    if (!req.body.name) {
      res.status(400).json({ error: 'validation_error' });
      return;
    }
    res.json({ user: { name: req.body.name, role: req.get('x-user-role') }, token: 'renewed.jwt.token', expiresIn: 60 });
  });
  app.use((req, res) => {
    res.json({ method: req.method, url: req.originalUrl, headers: req.headers });
  });
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }));
  });
}

const token = (claims: object = {}, secret = SECRET) =>
  jwt.sign({ email: 'u@example.com', name: 'U', ...claims }, secret, {
    subject: randomUUID(),
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: 60,
  });

describe('api-gateway', () => {
  let upstream: { url: string; server: Server };
  let down: { url: string; server: Server };
  let cfg: GatewayConfig;

  beforeAll(async () => {
    upstream = await echoServer();
    down = await echoServer({ healthy: false });
    const u = upstream.url;
    cfg = {
      services: { auth: u, product: u, cart: u, order: u, payment: u, notification: u },
      jwtSecret: SECRET,
      internalToken: INTERNAL,
      cookieSecure: false,
      version: 'test',
    };
  });

  afterAll(() => {
    upstream.server.close();
    down.server.close();
  });

  it('proxies the public catalogue with the /api prefix removed', async () => {
    const res = await request(createApp(cfg)).get('/api/products?q=lamp');
    expect(res.status).toBe(200);
    expect(res.body.url).toBe('/products?q=lamp');
    expect(res.body.headers['x-internal-token']).toBeUndefined();
  });

  it('keeps the catalogue read-only', async () => {
    expect((await request(createApp(cfg)).post('/api/products').send({})).status).toBe(405);
  });

  it('requires a valid session for cart and orders', async () => {
    const app = createApp(cfg);
    expect((await request(app).get('/api/cart')).status).toBe(401);
    expect((await request(app).get('/api/orders').set('Cookie', `${COOKIE_NAME}=garbage`)).status).toBe(401);
    expect((await request(app).get('/api/cart').set('Cookie', `${COOKIE_NAME}=${token({}, 'wrong-secret')}`)).status).toBe(401);
    const none = jwt.sign({ sub: randomUUID() }, '', { algorithm: 'none' });
    expect((await request(app).get('/api/cart').set('Authorization', `Bearer ${none}`)).status).toBe(401);
  });

  it('forwards the verified identity and overwrites spoofed headers', async () => {
    const t = token();
    const sub = (jwt.decode(t) as jwt.JwtPayload).sub;
    const res = await request(createApp(cfg))
      .get('/api/cart')
      .set('Cookie', `${COOKIE_NAME}=${t}`)
      .set('x-user-id', 'attacker')
      .set('x-internal-token', 'forged');
    expect(res.status).toBe(200);
    expect(res.body.url).toBe('/cart');
    expect(res.body.headers['x-user-id']).toBe(sub);
    expect(res.body.headers['x-internal-token']).toBe(INTERNAL);
    expect(res.body.headers['x-request-id']).toEqual(expect.any(String));
  });

  it('strips spoofed identity headers on public routes too', async () => {
    const res = await request(createApp(cfg)).get('/api/products').set('x-user-id', 'attacker');
    expect(res.body.headers['x-user-id']).toBeUndefined();
  });

  it('sets an HttpOnly SameSite=Strict cookie on login and never returns the token', async () => {
    const res = await request(createApp(cfg)).post('/api/auth/login').send({ email: 'a@b.co', password: 'right-password' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeUndefined();
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain(`${COOKIE_NAME}=signed.jwt.token`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/api');
  });

  it('passes authentication failures through', async () => {
    const res = await request(createApp(cfg)).post('/api/auth/login').send({ email: 'a@b.co', password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('returns the current user from the session and supports logout', async () => {
    const app = createApp(cfg);
    const me = await request(app).get('/api/auth/me').set('Cookie', `${COOKIE_NAME}=${token({ name: 'Ada' })}`);
    expect(me.body.user.name).toBe('Ada');
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    const out = await request(app).post('/api/auth/logout');
    expect(out.status).toBe(204);
    expect(String(out.headers['set-cookie'])).toContain(`${COOKIE_NAME}=;`);
  });

  it('blocks cross-origin state-changing requests', async () => {
    const res = await request(createApp(cfg))
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@b.co', password: 'right-password' });
    expect(res.status).toBe(403);
  });

  it('does not expose internal-only services', async () => {
    const app = createApp(cfg);
    expect((await request(app).post('/api/payments').send({})).status).toBe(404);
    expect((await request(app).get('/api/notifications/recent')).status).toBe(404);
  });

  it('aggregates platform health', async () => {
    const ok = await request(createApp(cfg)).get('/api/health');
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('ok');
    expect(Object.keys(ok.body.services)).toEqual(
      expect.arrayContaining(['api-gateway', 'auth', 'product', 'cart', 'order', 'payment', 'notification']),
    );

    const degraded = await request(createApp({ ...cfg, services: { ...cfg.services, payment: down.url } })).get('/api/health');
    expect(degraded.status).toBe(503);
    expect(degraded.body.services.payment.status).toBe('down');
  });

  it('rate-limits login attempts', async () => {
    const app = createApp({ ...cfg, authRateLimitPerMinute: 2 });
    for (let i = 0; i < 2; i++) await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'nope' });
    expect((await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'nope' })).status).toBe(429);
  });

  it('parses cookies', () => {
    expect(readCookie('a=1; ss_token=abc%3D; b=2', 'ss_token')).toBe('abc=');
    expect(readCookie(undefined, 'x')).toBeUndefined();
  });

  it('forwards the role and name, and serves a fresh profile', async () => {
    const app = createApp(cfg);
    const forwarded = await request(app)
      .get('/api/orders')
      .set('Cookie', `${COOKIE_NAME}=${token({ role: 'ADMIN', name: 'Zoë Ö' })}`)
      .set('x-user-role', 'ADMIN');
    expect(forwarded.body.headers['x-user-role']).toBe('ADMIN');
    expect(forwarded.body.headers['x-user-name']).toBe(encodeURIComponent('Zoë Ö'));
    const spoofed = await request(app).get('/api/products').set('x-user-role', 'ADMIN');
    expect(spoofed.body.headers['x-user-role']).toBeUndefined();

    const fresh = await request(app).get('/api/auth/me').set('Cookie', `${COOKIE_NAME}=${token({ email: 'fresh@example.com' })}`);
    expect(fresh.body.user).toMatchObject({ name: 'Fresh Name', phone: '+1 555', role: 'CUSTOMER' });
    const gone = await request(app).get('/api/auth/me').set('Cookie', `${COOKIE_NAME}=${token({ email: 'gone@example.com' })}`);
    expect(gone.status).toBe(401);
    const authDown = await request(createApp({ ...cfg, services: { ...cfg.services, auth: 'http://127.0.0.1:9' } }))
      .get('/api/auth/me')
      .set('Cookie', `${COOKIE_NAME}=${token({ name: 'Cached' })}`);
    expect(authDown.body.user.name).toBe('Cached');
  });

  it('renews the session cookie after a profile update', async () => {
    const app = createApp(cfg);
    const t = token();
    const ok = await request(app).patch('/api/account/profile').set('Cookie', `${COOKIE_NAME}=${t}`).send({ name: 'New Name' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ user: { name: 'New Name', role: 'CUSTOMER' } });
    expect(String(ok.headers['set-cookie'])).toContain(`${COOKIE_NAME}=renewed.jwt.token`);

    const bad = await request(app).patch('/api/account/profile').set('Cookie', `${COOKIE_NAME}=${t}`).send({});
    expect(bad.status).toBe(400);
    expect(bad.headers['set-cookie']).toBeUndefined();
    expect((await request(app).patch('/api/account/profile').send({ name: 'x' })).status).toBe(401);
    const down = await request(createApp({ ...cfg, services: { ...cfg.services, auth: 'http://127.0.0.1:9' } }))
      .patch('/api/account/profile')
      .set('Cookie', `${COOKIE_NAME}=${t}`)
      .send({ name: 'x' });
    expect(down.status).toBe(503);
  });

  it('proxies account routes with identity and never serves the admin API', async () => {
    const app = createApp(cfg);
    const res = await request(app).get('/api/account/addresses').set('Cookie', `${COOKIE_NAME}=${token()}`);
    expect(res.body.url).toBe('/account/addresses');
    expect((await request(app).get('/api/account/addresses')).status).toBe(401);
    const admin = await request(app).get('/api/admin/users').set('Cookie', `${COOKIE_NAME}=${token({ role: 'ADMIN' })}`);
    expect(admin.status).toBe(404);
  });
});
