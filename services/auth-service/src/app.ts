import bcrypt from 'bcryptjs';
import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { errorHandler, HttpError, isUuid, notFound, requireAdmin, requireInternal, requireUser } from './lib/http';
import { instrument } from './lib/observability';

export type Role = 'CUSTOMER' | 'ADMIN';

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: Role;
  phone: string | null;
  createdAt: Date;
  updatedAt?: Date;
}

export interface AddressInput {
  label: string;
  fullName: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export interface Address extends AddressInput {
  id: string;
  userId: string;
  line2: string | null;
  createdAt: Date;
}

export interface UserPage {
  items: (User & { addressCount: number })[];
  total: number;
}

export interface UserRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  /** Must throw HttpError(409) when the e-mail is already registered. */
  create(data: { email: string; name: string; passwordHash: string }): Promise<User>;
  update(id: string, data: Partial<Pick<User, 'name' | 'phone' | 'passwordHash' | 'role'>>): Promise<User>;
  list(query: { q?: string; role?: Role; skip: number; take: number }): Promise<UserPage>;
  countSince(since: Date): Promise<number>;
  addresses: {
    list(userId: string): Promise<Address[]>;
    find(userId: string, id: string): Promise<Address | null>;
    /** Creates or updates; when `isDefault` is set every other address of the user is un-defaulted. */
    save(userId: string, data: AddressInput, id?: string): Promise<Address>;
    remove(userId: string, id: string): Promise<void>;
  };
  ping(): Promise<void>;
}

/** Fire-and-forget welcome e-mail (notification-service). */
export type WelcomeNotifier = (user: { id: string; email: string; name: string }, req: Request) => Promise<void>;

export interface AuthDeps {
  users: UserRepository;
  jwtSecret: string;
  internalToken: string;
  tokenTtlSeconds?: number;
  bcryptRounds?: number;
  notifyWelcome?: WelcomeNotifier;
}

export const JWT_ISSUER = 'secureshop-auth';
export const JWT_AUDIENCE = 'secureshop';

const password = z.string().min(8, 'password must be at least 8 characters').max(72);
const phone = z
  .string()
  .trim()
  .max(32)
  .regex(/^[+()\d\s-]{6,32}$/, 'enter a valid phone number');

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password,
  name: z.string().trim().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(72),
});

const profileSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    phone: phone.nullable().optional().or(z.literal('').transform(() => null)),
  })
  .refine((v) => v.name !== undefined || v.phone !== undefined, 'nothing to update');

const passwordSchema = z.object({ currentPassword: z.string().min(1).max(72), newPassword: password });

const addressSchema = z.object({
  label: z.string().trim().min(1).max(30).default('Home'),
  fullName: z.string().trim().min(1).max(80),
  phone,
  line1: z.string().trim().min(1).max(120),
  line2: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => v || null),
  city: z.string().trim().min(1).max(60),
  state: z.string().trim().min(1).max(60),
  postalCode: z.string().trim().min(2).max(16),
  country: z.string().trim().min(2).max(60),
  isDefault: z.boolean().default(false),
});

const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(['CUSTOMER', 'ADMIN']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const publicUser = (u: User) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  phone: u.phone,
  createdAt: u.createdAt,
});

export function createApp(deps: AuthDeps): Express {
  const rounds = deps.bcryptRounds ?? 10;
  const ttl = deps.tokenTtlSeconds ?? 2 * 60 * 60;
  // Compared against when the e-mail is unknown, so response time does not
  // reveal whether an account exists.
  const dummyHash = bcrypt.hashSync('secureshop-timing-equaliser', rounds);

  const issueToken = (u: User) =>
    jwt.sign({ email: u.email, name: u.name, role: u.role }, deps.jwtSecret, {
      subject: u.id,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: ttl,
      algorithm: 'HS256',
    });

  const session = (u: User) => ({ user: publicUser(u), token: issueToken(u), expiresIn: ttl });

  async function currentUser(id: string): Promise<User> {
    const user = await deps.users.findById(id);
    if (!user) throw new HttpError(404, 'user_not_found');
    return user;
  }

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

  // ------------------------------------------------------------ sessions
  app.post('/signup', requireInternal(deps.internalToken), async (req, res) => {
    const body = signupSchema.parse(req.body);
    if (await deps.users.findByEmail(body.email)) {
      throw new HttpError(409, 'email_taken');
    }
    const passwordHash = await bcrypt.hash(body.password, rounds);
    const user = await deps.users.create({ email: body.email, name: body.name, passwordHash });
    req.log.info({ userId: user.id }, 'user registered');
    deps.notifyWelcome?.(user, req).catch((err: unknown) => req.log.warn({ err }, 'welcome e-mail failed'));
    res.status(201).json(session(user));
  });

  app.post('/login', requireInternal(deps.internalToken), async (req, res) => {
    const body = loginSchema.parse(req.body);
    const user = await deps.users.findByEmail(body.email);
    const valid = await bcrypt.compare(body.password, user?.passwordHash ?? dummyHash);
    if (!user || !valid) {
      req.log.warn('failed login');
      throw new HttpError(401, 'invalid_credentials');
    }
    res.json(session(user));
  });

  // ------------------------------------------------------------ own account
  const user = requireUser(deps.internalToken);

  app.get('/me', ...user, async (_req, res) => {
    res.json({ user: publicUser(await currentUser(res.locals.userId as string)) });
  });

  app.get('/account/profile', ...user, async (_req, res) => {
    res.json({ user: publicUser(await currentUser(res.locals.userId as string)) });
  });

  /** Returns a fresh session so the name inside the token is never stale. */
  app.patch('/account/profile', ...user, async (req, res) => {
    const body = profileSchema.parse(req.body);
    await currentUser(res.locals.userId as string);
    const updated = await deps.users.update(res.locals.userId as string, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.phone !== undefined ? { phone: body.phone } : {}),
    });
    res.json(session(updated));
  });

  app.put('/account/password', ...user, async (req, res) => {
    const body = passwordSchema.parse(req.body);
    const me = await currentUser(res.locals.userId as string);
    if (!(await bcrypt.compare(body.currentPassword, me.passwordHash))) {
      throw new HttpError(400, 'wrong_password');
    }
    if (body.currentPassword === body.newPassword) throw new HttpError(400, 'password_unchanged');
    await deps.users.update(me.id, { passwordHash: await bcrypt.hash(body.newPassword, rounds) });
    req.log.info({ userId: me.id }, 'password changed');
    res.status(204).end();
  });

  app.get('/account/addresses', ...user, async (_req, res) => {
    res.json({ items: await deps.users.addresses.list(res.locals.userId as string) });
  });

  app.post('/account/addresses', ...user, async (req, res) => {
    const userId = res.locals.userId as string;
    const body = addressSchema.parse(req.body);
    const existing = await deps.users.addresses.list(userId);
    if (existing.length >= 10) throw new HttpError(400, 'address_limit_reached');
    // The first address is always the default one.
    const saved = await deps.users.addresses.save(userId, { ...body, isDefault: body.isDefault || existing.length === 0 });
    res.status(201).json({ address: saved });
  });

  app.put('/account/addresses/:id', ...user, async (req, res) => {
    const userId = res.locals.userId as string;
    const id = String(req.params.id);
    const current = isUuid(id) ? await deps.users.addresses.find(userId, id) : null;
    if (!current) throw new HttpError(404, 'address_not_found');
    const body = addressSchema.parse(req.body);
    // The default flag can be moved to another address, never simply removed.
    const saved = await deps.users.addresses.save(userId, { ...body, isDefault: body.isDefault || current.isDefault }, id);
    res.json({ address: saved });
  });

  app.delete('/account/addresses/:id', ...user, async (req, res) => {
    const userId = res.locals.userId as string;
    const id = String(req.params.id);
    const current = isUuid(id) ? await deps.users.addresses.find(userId, id) : null;
    if (!current) throw new HttpError(404, 'address_not_found');
    await deps.users.addresses.remove(userId, id);
    if (current.isDefault) {
      const [next] = await deps.users.addresses.list(userId);
      if (next) await deps.users.addresses.save(userId, { ...next, isDefault: true }, next.id);
    }
    res.status(204).end();
  });

  // ------------------------------------------------------------ admin
  const admin = requireAdmin(deps.internalToken);

  app.get('/admin/users', ...admin, async (req, res) => {
    const query = listSchema.parse(req.query);
    const page = await deps.users.list({
      q: query.q || undefined,
      role: query.role,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    res.json({
      items: page.items.map((u) => ({ ...publicUser(u), addressCount: u.addressCount })),
      total: page.total,
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  app.get('/admin/users/stats', ...admin, async (_req, res) => {
    const [all, admins, lastWeek] = await Promise.all([
      deps.users.list({ skip: 0, take: 1 }),
      deps.users.list({ role: 'ADMIN', skip: 0, take: 1 }),
      deps.users.countSince(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)),
    ]);
    res.json({ total: all.total, admins: admins.total, customers: all.total - admins.total, newLast7Days: lastWeek });
  });

  app.get('/admin/users/:id', ...admin, async (req, res) => {
    const id = String(req.params.id);
    const found = isUuid(id) ? await deps.users.findById(id) : null;
    if (!found) throw new HttpError(404, 'user_not_found');
    res.json({ user: publicUser(found), addresses: await deps.users.addresses.list(id) });
  });

  app.patch('/admin/users/:id', ...admin, async (req, res) => {
    const id = String(req.params.id);
    const { role } = z.object({ role: z.enum(['CUSTOMER', 'ADMIN']) }).parse(req.body);
    const found = isUuid(id) ? await deps.users.findById(id) : null;
    if (!found) throw new HttpError(404, 'user_not_found');
    if (id === res.locals.userId && role !== 'ADMIN') throw new HttpError(400, 'cannot_demote_self');
    const updated = await deps.users.update(id, { role });
    req.log.info({ userId: id, role }, 'role changed');
    res.json({ user: publicUser(updated) });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
