import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp, JWT_AUDIENCE, JWT_ISSUER, type Address, type User, type UserRepository } from '../src/app';
import { HttpError } from '../src/lib/http';

const INTERNAL = 'internal-test-token';
const SECRET = 'jwt-test-secret';

function memoryRepo(): UserRepository & { users: User[]; addressRows: Address[]; healthy: boolean } {
  const users: User[] = [];
  const addressRows: Address[] = [];
  return {
    users,
    addressRows,
    healthy: true,
    async findByEmail(email) {
      return users.find((u) => u.email === email) ?? null;
    },
    async findById(id) {
      return users.find((u) => u.id === id) ?? null;
    },
    async create(data) {
      if (users.some((u) => u.email === data.email)) throw new HttpError(409, 'email_taken');
      const user: User = { id: randomUUID(), createdAt: new Date(), role: 'CUSTOMER', phone: null, ...data };
      users.push(user);
      return user;
    },
    async update(id, data) {
      const u = users.find((x) => x.id === id)!;
      Object.assign(u, data);
      return { ...u };
    },
    async list({ q, role, skip, take }) {
      const all = users
        .filter((u) => !role || u.role === role)
        .filter((u) => !q || `${u.email} ${u.name}`.toLowerCase().includes(q.toLowerCase()));
      return {
        items: all.slice(skip, skip + take).map((u) => ({ ...u, addressCount: addressRows.filter((a) => a.userId === u.id).length })),
        total: all.length,
      };
    },
    async countSince(since) {
      return users.filter((u) => u.createdAt >= since).length;
    },
    addresses: {
      async list(userId) {
        return addressRows.filter((a) => a.userId === userId).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
      },
      async find(userId, id) {
        return addressRows.find((a) => a.userId === userId && a.id === id) ?? null;
      },
      async save(userId, data, id) {
        if (data.isDefault) addressRows.filter((a) => a.userId === userId).forEach((a) => (a.isDefault = false));
        const existing = id ? addressRows.find((a) => a.id === id) : undefined;
        if (existing) {
          Object.assign(existing, data, { line2: data.line2 ?? null });
          return { ...existing };
        }
        const row: Address = { ...data, line2: data.line2 ?? null, id: randomUUID(), userId, createdAt: new Date() };
        addressRows.push(row);
        return { ...row };
      },
      async remove(userId, id) {
        const i = addressRows.findIndex((a) => a.userId === userId && a.id === id);
        if (i >= 0) addressRows.splice(i, 1);
      },
    },
    async ping() {
      if (!this.healthy) throw new Error('db down');
    },
  };
}

function setup(notifyWelcome?: Parameters<typeof createApp>[0]['notifyWelcome']) {
  const repo = memoryRepo();
  const app = createApp({ users: repo, jwtSecret: SECRET, internalToken: INTERNAL, bcryptRounds: 4, notifyWelcome });
  return { repo, app };
}

type App = ReturnType<typeof setup>['app'];
const as = (t: request.Test, userId: string, role = 'CUSTOMER') =>
  t.set('x-internal-token', INTERNAL).set('x-user-id', userId).set('x-user-role', role);

async function newUser(app: App, email = `u-${randomUUID()}@example.com`, pw = 'password-1') {
  const res = await request(app).post('/signup').set('x-internal-token', INTERNAL).send({ email, password: pw, name: 'Pat Doe' });
  return res.body.user.id as string;
}

const address = {
  label: 'Home',
  fullName: 'Pat Doe',
  phone: '+1 555 0100',
  line1: '1 Main Street',
  city: 'Springfield',
  state: 'IL',
  postalCode: '62701',
  country: 'United States',
};

const signup = (app: ReturnType<typeof setup>['app'], body: object) =>
  request(app).post('/signup').set('x-internal-token', INTERNAL).send(body);

describe('auth-service', () => {
  it('registers a user, hashes the password and returns a valid JWT', async () => {
    const { app, repo } = setup();
    const res = await signup(app, { email: ' Ada@Example.com ', password: 'correct-horse', name: 'Ada' });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'ada@example.com', name: 'Ada' });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(repo.users[0].passwordHash).not.toContain('correct-horse');

    const claims = jwt.verify(res.body.token, SECRET, { issuer: JWT_ISSUER, audience: JWT_AUDIENCE }) as jwt.JwtPayload;
    expect(claims.sub).toBe(res.body.user.id);
    expect(claims.email).toBe('ada@example.com');
  });

  it('rejects duplicate e-mails with 409', async () => {
    const { app } = setup();
    await signup(app, { email: 'a@b.co', password: 'password-1', name: 'A' });
    const res = await signup(app, { email: 'a@b.co', password: 'password-2', name: 'B' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('email_taken');
  });

  it.each([
    [{ email: 'not-an-email', password: 'password-1', name: 'X' }],
    [{ email: 'x@y.co', password: 'short', name: 'X' }],
    [{ email: 'x@y.co', password: 'password-1', name: '' }],
  ])('validates signup input %#', async (body) => {
    const { app } = setup();
    const res = await signup(app, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('validation_error');
  });

  it('logs in with the right password and refuses the wrong one', async () => {
    const { app } = setup();
    await signup(app, { email: 'grace@example.com', password: 'hopper-1906', name: 'Grace' });

    const ok = await request(app)
      .post('/login')
      .set('x-internal-token', INTERNAL)
      .send({ email: 'GRACE@example.com', password: 'hopper-1906' });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toEqual(expect.any(String));

    const bad = await request(app)
      .post('/login')
      .set('x-internal-token', INTERNAL)
      .send({ email: 'grace@example.com', password: 'wrong-password' });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toBe('invalid_credentials');
  });

  it('gives the same answer for unknown e-mails (no account enumeration)', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/login')
      .set('x-internal-token', INTERNAL)
      .send({ email: 'nobody@example.com', password: 'whatever-1' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('invalid_credentials');
  });

  it('refuses calls that do not come through the gateway', async () => {
    const { app } = setup();
    const res = await request(app).post('/signup').send({ email: 'a@b.co', password: 'password-1', name: 'A' });
    expect(res.status).toBe(401);
    const spoofed = await request(app).get('/me').set('x-user-id', randomUUID());
    expect(spoofed.status).toBe(401);
  });

  it('returns the current user for /me', async () => {
    const { app } = setup();
    const created = await signup(app, { email: 'me@example.com', password: 'password-1', name: 'Me' });
    const res = await request(app)
      .get('/me')
      .set('x-internal-token', INTERNAL)
      .set('x-user-id', created.body.user.id);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('me@example.com');

    const missing = await request(app).get('/me').set('x-internal-token', INTERNAL).set('x-user-id', randomUUID());
    expect(missing.status).toBe(404);
  });

  it('reports readiness from the database', async () => {
    const { app, repo } = setup();
    expect((await request(app).get('/health/ready')).status).toBe(200);
    repo.healthy = false;
    expect((await request(app).get('/health/ready')).status).toBe(503);
    expect((await request(app).get('/health/live')).status).toBe(200);
  });

  it('exposes Prometheus metrics with low-cardinality route labels', async () => {
    const { app } = setup();
    await request(app).get('/definitely/not/a/route');
    const res = await request(app).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.text).toContain('http_request_duration_seconds_bucket');
    expect(res.text).toContain('route="unmatched"');
    expect(res.text).not.toContain('/definitely/not/a/route');
  });

  it('answers malformed JSON with 400, not 500', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/signup')
      .set('x-internal-token', INTERNAL)
      .set('content-type', 'application/json')
      .send('{"email":');
    expect(res.status).toBe(400);
  });

  it('puts the role in the token and sends a welcome e-mail', async () => {
    const welcomed: string[] = [];
    const { app } = setup(async (u) => {
      welcomed.push(u.email);
    });
    const res = await signup(app, { email: 'role@example.com', password: 'password-1', name: 'R' });
    const claims = jwt.verify(res.body.token, SECRET) as jwt.JwtPayload;
    expect(claims.role).toBe('CUSTOMER');
    expect(res.body.user.role).toBe('CUSTOMER');
    expect(welcomed).toEqual(['role@example.com']);
  });

  it('keeps signing up when the welcome e-mail fails', async () => {
    const { app } = setup(async () => {
      throw new Error('mail down');
    });
    const res = await signup(app, { email: 'nomail@example.com', password: 'password-1', name: 'N' });
    expect(res.status).toBe(201);
  });

  it('updates the profile and returns a fresh session', async () => {
    const { app } = setup();
    const id = await newUser(app);
    const res = await as(request(app).patch('/account/profile'), id).send({ name: 'Pat Smith', phone: '+44 20 7946 0000' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: 'Pat Smith', phone: '+44 20 7946 0000' });
    expect((jwt.verify(res.body.token, SECRET) as jwt.JwtPayload).name).toBe('Pat Smith');

    const cleared = await as(request(app).patch('/account/profile'), id).send({ phone: '' });
    expect(cleared.body.user.phone).toBeNull();
    expect((await as(request(app).patch('/account/profile'), id).send({})).status).toBe(400);
    expect((await as(request(app).patch('/account/profile'), id).send({ phone: 'call me' })).status).toBe(400);
    expect((await as(request(app).get('/account/profile'), id)).body.user.name).toBe('Pat Smith');
  });

  it('changes the password only with the current one', async () => {
    const { app } = setup();
    const id = await newUser(app, 'pw@example.com', 'first-pass-1');
    const wrong = await as(request(app).put('/account/password'), id).send({ currentPassword: 'nope', newPassword: 'second-pass-2' });
    expect(wrong.body.error).toBe('wrong_password');
    const same = await as(request(app).put('/account/password'), id).send({ currentPassword: 'first-pass-1', newPassword: 'first-pass-1' });
    expect(same.body.error).toBe('password_unchanged');
    const ok = await as(request(app).put('/account/password'), id).send({ currentPassword: 'first-pass-1', newPassword: 'second-pass-2' });
    expect(ok.status).toBe(204);
    const login = await request(app).post('/login').set('x-internal-token', INTERNAL).send({ email: 'pw@example.com', password: 'second-pass-2' });
    expect(login.status).toBe(200);
  });

  it('manages addresses with exactly one default', async () => {
    const { app } = setup();
    const id = await newUser(app);
    const first = await as(request(app).post('/account/addresses'), id).send(address);
    expect(first.status).toBe(201);
    expect(first.body.address.isDefault).toBe(true);

    const second = await as(request(app).post('/account/addresses'), id).send({ ...address, label: 'Work', isDefault: true });
    const list = await as(request(app).get('/account/addresses'), id);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
    expect(list.body.items[0].id).toBe(second.body.address.id);

    const edited = await as(request(app).put(`/account/addresses/${first.body.address.id}`), id).send({ ...address, city: 'Chicago' });
    expect(edited.body.address).toMatchObject({ city: 'Chicago', isDefault: false });

    expect((await as(request(app).delete(`/account/addresses/${second.body.address.id}`), id)).status).toBe(204);
    const after = await as(request(app).get('/account/addresses'), id);
    expect(after.body.items).toHaveLength(1);
    expect(after.body.items[0].isDefault).toBe(true);

    const stranger = await newUser(app);
    expect((await as(request(app).put(`/account/addresses/${first.body.address.id}`), stranger).send(address)).status).toBe(404);
    expect((await as(request(app).delete(`/account/addresses/${first.body.address.id}`), stranger)).status).toBe(404);
    expect((await as(request(app).delete('/account/addresses/nope'), id)).status).toBe(404);
    expect((await as(request(app).post('/account/addresses'), id).send({ ...address, postalCode: '' })).status).toBe(400);
  });

  it('caps the number of saved addresses', async () => {
    const { app } = setup();
    const id = await newUser(app);
    for (let i = 0; i < 10; i++) await as(request(app).post('/account/addresses'), id).send(address);
    const res = await as(request(app).post('/account/addresses'), id).send(address);
    expect(res.body.error).toBe('address_limit_reached');
  });

  it('lets only admins list and manage users', async () => {
    const { app, repo } = setup();
    const adminId = await newUser(app, 'boss@example.com');
    repo.users.find((u) => u.id === adminId)!.role = 'ADMIN';
    const customer = await newUser(app, 'shopper@example.com');
    await as(request(app).post('/account/addresses'), customer).send(address);

    expect((await as(request(app).get('/admin/users'), customer)).status).toBe(403);

    const list = await as(request(app).get('/admin/users?q=shopper'), adminId, 'ADMIN');
    expect(list.body).toMatchObject({ total: 1, page: 1 });
    expect(list.body.items[0]).toMatchObject({ email: 'shopper@example.com', addressCount: 1 });
    expect(list.body.items[0].passwordHash).toBeUndefined();

    const stats = await as(request(app).get('/admin/users/stats'), adminId, 'ADMIN');
    expect(stats.body).toEqual({ total: 2, admins: 1, customers: 1, newLast7Days: 2 });

    const detail = await as(request(app).get(`/admin/users/${customer}`), adminId, 'ADMIN');
    expect(detail.body.addresses).toHaveLength(1);
    expect((await as(request(app).get(`/admin/users/${randomUUID()}`), adminId, 'ADMIN')).status).toBe(404);

    const promoted = await as(request(app).patch(`/admin/users/${customer}`), adminId, 'ADMIN').send({ role: 'ADMIN' });
    expect(promoted.body.user.role).toBe('ADMIN');
    const self = await as(request(app).patch(`/admin/users/${adminId}`), adminId, 'ADMIN').send({ role: 'CUSTOMER' });
    expect(self.body.error).toBe('cannot_demote_self');
    expect((await as(request(app).patch('/admin/users/nope'), adminId, 'ADMIN').send({ role: 'ADMIN' })).status).toBe(404);
  });
});
