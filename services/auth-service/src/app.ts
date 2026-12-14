import bcrypt from 'bcryptjs';
import express, { type Express } from 'express';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { errorHandler, HttpError, notFound, requireInternal, requireUser } from './lib/http';
import { instrument } from './lib/observability';

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: Date;
}

export interface UserRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  /** Must throw HttpError(409) when the e-mail is already registered. */
  create(data: { email: string; name: string; passwordHash: string }): Promise<User>;
  ping(): Promise<void>;
}

export interface AuthDeps {
  users: UserRepository;
  jwtSecret: string;
  internalToken: string;
  tokenTtlSeconds?: number;
  bcryptRounds?: number;
}

export const JWT_ISSUER = 'secureshop-auth';
export const JWT_AUDIENCE = 'secureshop';

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8, 'password must be at least 8 characters').max(72),
  name: z.string().trim().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(72),
});

const publicUser = (u: User) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.createdAt });

export function createApp(deps: AuthDeps): Express {
  const rounds = deps.bcryptRounds ?? 10;
  const ttl = deps.tokenTtlSeconds ?? 2 * 60 * 60;
  // Compared against when the e-mail is unknown, so response time does not
  // reveal whether an account exists.
  const dummyHash = bcrypt.hashSync('secureshop-timing-equaliser', rounds);

  const issueToken = (u: User) =>
    jwt.sign({ email: u.email, name: u.name }, deps.jwtSecret, {
      subject: u.id,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: ttl,
      algorithm: 'HS256',
    });

  const app = express();
  instrument(app);
  app.use(helmet());
  app.use(express.json({ limit: '16kb' }));

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      await deps.users.ping();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.post('/signup', requireInternal(deps.internalToken), async (req, res) => {
    const body = signupSchema.parse(req.body);
    if (await deps.users.findByEmail(body.email)) {
      throw new HttpError(409, 'email_taken');
    }
    const passwordHash = await bcrypt.hash(body.password, rounds);
    const user = await deps.users.create({ email: body.email, name: body.name, passwordHash });
    req.log.info({ userId: user.id }, 'user registered');
    res.status(201).json({ user: publicUser(user), token: issueToken(user), expiresIn: ttl });
  });

  app.post('/login', requireInternal(deps.internalToken), async (req, res) => {
    const body = loginSchema.parse(req.body);
    const user = await deps.users.findByEmail(body.email);
    const valid = await bcrypt.compare(body.password, user?.passwordHash ?? dummyHash);
    if (!user || !valid) {
      req.log.warn('failed login');
      throw new HttpError(401, 'invalid_credentials');
    }
    res.json({ user: publicUser(user), token: issueToken(user), expiresIn: ttl });
  });

  app.get('/me', ...requireUser(deps.internalToken), async (_req, res) => {
    const user = await deps.users.findById(res.locals.userId as string);
    if (!user) throw new HttpError(404, 'user_not_found');
    res.json({ user: publicUser(user) });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
