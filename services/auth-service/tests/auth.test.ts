import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp, JWT_AUDIENCE, JWT_ISSUER, type User, type UserRepository } from '../src/app';
import { HttpError } from '../src/lib/http';

const INTERNAL = 'internal-test-token';
const SECRET = 'jwt-test-secret';

function memoryRepo(): UserRepository & { users: User[]; healthy: boolean } {
  const users: User[] = [];
  return {
    users,
    healthy: true,
    async findByEmail(email) {
      return users.find((u) => u.email === email) ?? null;
    },
    async findById(id) {
      return users.find((u) => u.id === id) ?? null;
    },
    async create(data) {
      if (users.some((u) => u.email === data.email)) throw new HttpError(409, 'email_taken');
      const user = { id: randomUUID(), createdAt: new Date(), ...data };
      users.push(user);
      return user;
    },
    async ping() {
      if (!this.healthy) throw new Error('db down');
    },
  };
}

function setup() {
  const repo = memoryRepo();
  const app = createApp({ users: repo, jwtSecret: SECRET, internalToken: INTERNAL, bcryptRounds: 4 });
  return { repo, app };
}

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
});
