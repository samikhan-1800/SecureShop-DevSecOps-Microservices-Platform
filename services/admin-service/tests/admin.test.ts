import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { COOKIE_NAME, createApp, JWT_AUDIENCE, JWT_ISSUER, readCookie, ROUTES, type AdminConfig } from '../src/app';

const SECRET = 'jwt-test-secret';
const INTERNAL = 'internal-test-token';

/** Fake upstream: login + stats endpoints, everything else echoes the request. */
function upstreamServer(opts: { healthy?: boolean; broken?: boolean } = {}): Promise<{ url: string; server: Server }> {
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
    const role = req.body.email === 'admin@example.com' ? 'ADMIN' : 'CUSTOMER';
    res.json({ user: { id: 'u1', email: req.body.email, role }, token: 'signed.admin.jwt', expiresIn: 60 });
  });
  app.get(['/admin/users/stats', '/admin/stats', '/admin/products', '/admin/email/status'], (req, res) => {
    if (opts.broken) {
      res.status(500).json({ error: 'internal_error' });
      return;
    }
    res.json({ from: req.path, role: req.get('x-user-role') });
  });
  app.use((req, res) => {
    res.json({ method: req.method, url: req.originalUrl, headers: req.headers });
  });
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }));
  });
}

const token = (claims: object = {}, secret = SECRET) =>
  jwt.sign({ email: 'admin@example.com', name: 'Admin', role: 'ADMIN', ...claims }, secret, {
    subject: randomUUID(),
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: 60,
  });
const asAdmin = (claims: object = {}) => `${COOKIE_NAME}=${token(claims)}`;

describe('admin-service', () => {
  let up: { url: string; server: Server };
  let down: { url: string; server: Server };
  let broken: { url: string; server: Server };
  let cfg: AdminConfig;

  beforeAll(async () => {
    up = await upstreamServer();
    down = await upstreamServer({ healthy: false });
    broken = await upstreamServer({ broken: true });
    const u = up.url;
    cfg = {
      services: { auth: u, product: u, cart: u, order: u, payment: u, notification: u },
      jwtSecret: SECRET,
      internalToken: INTERNAL,
      cookieSecure: false,
      version: 'test',
      storefrontUrl: 'http://shop.test',
    };
  });

  afterAll(() => {
    up.server.close();
    down.server.close();
    broken.server.close();
  });

  it('signs admins in with an HttpOnly cookie and refuses customers', async () => {
    const app = createApp(cfg);
    const ok = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'right-password' });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeUndefined();
    const cookie = String(ok.headers['set-cookie']);
    expect(cookie).toContain(`${COOKIE_NAME}=signed.admin.jwt`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');

    const customer = await request(app).post('/api/auth/login').send({ email: 'shopper@example.com', password: 'right-password' });
    expect(customer.status).toBe(403);
    expect(customer.body.error).toBe('not_an_admin');
    expect(customer.headers['set-cookie']).toBeUndefined();

    const wrong = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'nope' });
    expect(wrong.status).toBe(401);

    const authDown = await request(createApp({ ...cfg, services: { ...cfg.services, auth: 'http://127.0.0.1:9' } }))
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'right-password' });
    expect(authDown.status).toBe(503);
  });

  it('requires a valid ADMIN token on every admin route', async () => {
    const app = createApp(cfg);
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/admin/users').set('Cookie', `${COOKIE_NAME}=garbage`)).status).toBe(401);
    expect((await request(app).get('/api/admin/users').set('Cookie', `${COOKIE_NAME}=${token({}, 'wrong')}`)).status).toBe(401);
    expect((await request(app).get('/api/admin/users').set('Cookie', asAdmin({ role: 'CUSTOMER' }))).status).toBe(403);
    // The storefront cookie is not accepted here.
    expect((await request(app).get('/api/admin/users').set('Cookie', `ss_token=${token()}`)).status).toBe(401);

    const me = await request(app).get('/api/auth/me').set('Cookie', asAdmin({ name: 'Ada' }));
    expect(me.body.user).toMatchObject({ name: 'Ada', role: 'ADMIN' });
    const out = await request(app).post('/api/auth/logout');
    expect(String(out.headers['set-cookie'])).toContain(`${COOKIE_NAME}=;`);
  });

  it.each(ROUTES.map((r) => r.prefix))('proxies %s with the admin identity and overwrites spoofing', async (prefix) => {
    const res = await request(createApp(cfg))
      .get(`${prefix}?x=1`)
      .set('Cookie', asAdmin())
      .set('x-user-role', 'CUSTOMER')
      .set('x-internal-token', 'forged');
    expect(res.status).toBe(200);
    if (res.body.url) {
      expect(res.body.url).toBe(`${prefix.replace('/api', '')}?x=1`);
      expect(res.body.headers['x-user-role']).toBe('ADMIN');
      expect(res.body.headers['x-internal-token']).toBe(INTERNAL);
      expect(res.body.headers['x-user-email']).toBe('admin@example.com');
    }
  });

  it('forwards uploads and writes untouched', async () => {
    const res = await request(createApp(cfg))
      .put('/api/admin/products/abc/image')
      .set('Cookie', asAdmin())
      .set('content-type', 'image/png')
      .send(Buffer.from([1, 2, 3]));
    expect(res.body).toMatchObject({ method: 'PUT', url: '/admin/products/abc/image' });
    expect(res.body.headers['content-type']).toBe('image/png');
  });

  it('builds the dashboard overview and degrades per section', async () => {
    const ok = await request(createApp(cfg)).get('/api/admin/overview').set('Cookie', asAdmin());
    expect(ok.body.users).toEqual({ data: { from: '/admin/users/stats', role: 'ADMIN' }, error: null });
    expect(ok.body.orders.data.from).toBe('/admin/stats');
    expect(ok.body.health.status).toBe('ok');

    const partial = await request(
      createApp({ ...cfg, services: { ...cfg.services, order: broken.url, notification: 'http://127.0.0.1:9' } }),
    )
      .get('/api/admin/overview')
      .set('Cookie', asAdmin());
    expect(partial.status).toBe(200);
    expect(partial.body.orders).toEqual({ data: null, error: 'internal_error' });
    expect(partial.body.email).toEqual({ data: null, error: 'unavailable' });
    expect(partial.body.users.error).toBeNull();
  });

  it('serves console config and aggregated health', async () => {
    const config = await request(createApp(cfg)).get('/api/admin/config').set('Cookie', asAdmin());
    expect(config.body).toEqual({ storefrontUrl: 'http://shop.test', version: 'test' });

    expect((await request(createApp(cfg)).get('/api/health')).status).toBe(200);
    const degraded = await request(createApp({ ...cfg, services: { ...cfg.services, payment: down.url } })).get('/api/health');
    expect(degraded.status).toBe(503);
    expect(degraded.body.services['admin-service'].status).toBe('up');
  });

  it('answers 502 when an upstream is unreachable', async () => {
    const res = await request(createApp({ ...cfg, services: { ...cfg.services, auth: 'http://127.0.0.1:9' } }))
      .get('/api/admin/users')
      .set('Cookie', asAdmin());
    expect(res.status).toBe(502);
  });

  it('blocks cross-origin writes, rate-limits sign-in and 404s the rest', async () => {
    const app = createApp({ ...cfg, loginRateLimitPerMinute: 2 });
    const cross = await request(app).post('/api/auth/logout').set('Origin', 'https://evil.example');
    expect(cross.status).toBe(403);
    expect((await request(app).post('/api/auth/logout').set('Origin', 'not a url')).status).toBe(403);
    for (let i = 0; i < 2; i++) await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'x' });
    expect((await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'x' })).status).toBe(429);
    expect((await request(app).get('/api/cart')).status).toBe(404);
    expect((await request(app).get('/health/live')).status).toBe(200);
    expect((await request(app).get('/health/ready')).status).toBe(200);
  });

  it('serves product photos publicly but nothing else from the catalogue', async () => {
    const app = createApp(cfg);
    const id = randomUUID();
    const img = await request(app).get(`/api/products/${id}/image`);
    expect(img.status).toBe(200);
    expect(img.body.url).toBe(`/products/${id}/image`);
    expect(img.body.headers['x-internal-token']).toBeUndefined();
    expect((await request(app).get('/api/products')).status).toBe(404);
    expect((await request(app).put(`/api/products/${id}/image`)).status).toBe(404);
    const dead = createApp({ ...cfg, services: { ...cfg.services, product: 'http://127.0.0.1:9' } });
    expect((await request(dead).get(`/api/products/${id}/image`)).status).toBe(502);
  });

  it('parses cookies', () => {
    expect(readCookie('a=1; ss_admin=abc%3D; b=2', 'ss_admin')).toBe('abc=');
    expect(readCookie(undefined, 'x')).toBeUndefined();
    expect(readCookie('a=1', 'x')).toBeUndefined();
  });
});
