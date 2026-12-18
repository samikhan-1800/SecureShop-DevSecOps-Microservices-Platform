import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { createProxyMiddleware } from 'http-proxy-middleware';
import jwt from 'jsonwebtoken';
import { errorHandler, internalHeaders } from './lib/http';
import { instrument } from './lib/observability';

export const COOKIE_NAME = 'ss_token';
export const JWT_ISSUER = 'secureshop-auth';
export const JWT_AUDIENCE = 'secureshop';

export interface GatewayConfig {
  services: {
    auth: string;
    product: string;
    cart: string;
    order: string;
    payment: string;
    notification: string;
  };
  jwtSecret: string;
  internalToken: string;
  cookieSecure: boolean;
  version: string;
  rateLimitPerMinute?: number;
  authRateLimitPerMinute?: number;
}

interface Claims {
  sub: string;
  email: string;
  name: string;
  role: string;
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export function createApp(cfg: GatewayConfig): Express {
  const app = express();
  // One hop: the Nginx Ingress controller.
  app.set('trust proxy', 1);
  instrument(app);
  app.use(helmet());

  // Never trust identity / internal headers coming from the internet.
  app.use((req, _res, next) => {
    for (const h of ['x-user-id', 'x-user-email', 'x-user-name', 'x-user-role', 'x-internal-token']) delete req.headers[h];
    req.headers['x-request-id'] = String(req.id);
    next();
  });

  // CSRF defence in depth (the session cookie is already SameSite=Strict):
  // state-changing requests from another origin are refused.
  app.use('/api', (req, res, next) => {
    const origin = req.get('origin');
    if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      let sameHost = false;
      try {
        sameHost = new URL(origin).host === req.get('host');
      } catch {
        sameHost = false;
      }
      if (!sameHost) {
        res.status(403).json({ error: 'cross_origin_request_blocked' });
        return;
      }
    }
    next();
  });

  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: cfg.rateLimitPerMinute ?? 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'rate_limited' },
    }),
  );
  const authLimiter = rateLimit({
    windowMs: 60_000,
    limit: cfg.authRateLimitPerMinute ?? 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'rate_limited' },
  });

  const cookieOptions = {
    httpOnly: true,
    secure: cfg.cookieSecure,
    sameSite: 'strict' as const,
    path: '/api',
  };

  function verify(req: Request): Claims | null {
    const bearer = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    const token = bearer ?? readCookie(req.headers.cookie, COOKIE_NAME);
    if (!token) return null;
    try {
      const claims = jwt.verify(token, cfg.jwtSecret, {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      }) as jwt.JwtPayload;
      if (typeof claims.sub !== 'string') return null;
      return {
        sub: claims.sub,
        email: String(claims.email ?? ''),
        name: String(claims.name ?? ''),
        role: String(claims.role ?? 'CUSTOMER'),
      };
    } catch {
      return null;
    }
  }

  /** Validates the JWT and forwards the identity to the internal services. */
  function authenticate(req: Request, res: Response, next: NextFunction) {
    const claims = verify(req);
    if (!claims) {
      res.status(401).json({ error: 'authentication_required' });
      return;
    }
    req.headers['x-user-id'] = claims.sub;
    req.headers['x-user-email'] = claims.email;
    // Header values must be ASCII: names are URI-encoded (order-service decodes).
    req.headers['x-user-name'] = encodeURIComponent(claims.name);
    req.headers['x-user-role'] = claims.role;
    req.headers['x-internal-token'] = cfg.internalToken;
    next();
  }

  const identityHeaders = (req: Request, claims: Claims) => ({
    ...internalHeaders(cfg.internalToken, req),
    'x-user-id': claims.sub,
    'x-user-email': claims.email,
    'x-user-role': claims.role,
  });

  // ---------------------------------------------------------------- health
  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/health/ready', (_req, res) => {
    res.json({ status: 'ok' });
  });

  /** Aggregated platform health (used by the architecture page, E2E and the chaos probe). */
  app.get('/api/health', async (_req, res) => {
    const entries = await Promise.all(
      Object.entries(cfg.services).map(async ([name, url]) => {
        const started = Date.now();
        try {
          const r = await fetch(`${url}/health/ready`, { signal: AbortSignal.timeout(1500) });
          return [name, { status: r.ok ? 'up' : 'down', latencyMs: Date.now() - started }] as const;
        } catch {
          return [name, { status: 'down', latencyMs: Date.now() - started }] as const;
        }
      }),
    );
    const services = Object.fromEntries(entries);
    const healthy = entries.every(([, s]) => s.status === 'up');
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      version: cfg.version,
      services: { 'api-gateway': { status: 'up', latencyMs: 0 }, ...services },
      timestamp: new Date().toISOString(),
    });
  });

  // ---------------------------------------------------------------- auth
  const forwardAuth = (path: 'signup' | 'login') => async (req: Request, res: Response) => {
    res.locals.routeLabel = `/api/auth/${path}`;
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(`${cfg.services.auth}/${path}`, {
        method: 'POST',
        headers: internalHeaders(cfg.internalToken, req),
        body: JSON.stringify(req.body ?? {}),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      res.status(503).json({ error: 'auth_unavailable' });
      return;
    }
    const body = (await upstream.json().catch(() => ({}))) as { token?: string; user?: unknown; expiresIn?: number };
    if (!upstream.ok || !body.token) {
      res.status(upstream.ok ? 502 : upstream.status).json(body);
      return;
    }
    res.cookie(COOKIE_NAME, body.token, { ...cookieOptions, maxAge: (body.expiresIn ?? 7200) * 1000 });
    res.status(upstream.status).json({ user: body.user });
  };

  app.post('/api/auth/signup', authLimiter, express.json({ limit: '8kb' }), forwardAuth('signup'));
  app.post('/api/auth/login', authLimiter, express.json({ limit: '8kb' }), forwardAuth('login'));

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE_NAME, cookieOptions);
    res.status(204).end();
  });

  /** Fresh profile from auth-service (role, phone...), falling back to the token claims. */
  app.get('/api/auth/me', async (req, res) => {
    const claims = verify(req);
    if (!claims) {
      res.status(401).json({ error: 'authentication_required' });
      return;
    }
    const fallback = { id: claims.sub, email: claims.email, name: claims.name, role: claims.role };
    try {
      const upstream = await fetch(`${cfg.services.auth}/me`, { headers: identityHeaders(req, claims), signal: AbortSignal.timeout(3000) });
      if (upstream.status === 404) {
        // The account no longer exists: end the session.
        res.clearCookie(COOKIE_NAME, cookieOptions);
        res.status(401).json({ error: 'authentication_required' });
        return;
      }
      const body = (await upstream.json().catch(() => ({}))) as { user?: Record<string, unknown> };
      res.json({ user: upstream.ok && body.user ? { ...fallback, ...body.user } : fallback });
    } catch {
      res.json({ user: fallback });
    }
  });

  /** Profile updates return a new session so the name in the token stays current. */
  app.patch('/api/account/profile', express.json({ limit: '8kb' }), async (req, res) => {
    res.locals.routeLabel = '/api/account/profile';
    const claims = verify(req);
    if (!claims) {
      res.status(401).json({ error: 'authentication_required' });
      return;
    }
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(`${cfg.services.auth}/account/profile`, {
        method: 'PATCH',
        headers: identityHeaders(req, claims),
        body: JSON.stringify(req.body ?? {}),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      res.status(503).json({ error: 'auth_unavailable' });
      return;
    }
    const body = (await upstream.json().catch(() => ({}))) as { token?: string; user?: unknown; expiresIn?: number };
    if (upstream.ok && body.token) {
      res.cookie(COOKIE_NAME, body.token, { ...cookieOptions, maxAge: (body.expiresIn ?? 7200) * 1000 });
    }
    res.status(upstream.status).json(upstream.ok ? { user: body.user } : body);
  });

  // ---------------------------------------------------------------- proxies
  const proxy = (target: string, prefix: string) =>
    createProxyMiddleware<Request, Response>({
      target,
      changeOrigin: true,
      pathFilter: (path) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`),
      pathRewrite: { '^/api': '' },
      proxyTimeout: 10_000,
      timeout: 10_000,
      on: {
        error: (_err, _req, res) => {
          const r = res as Response;
          if (!r.headersSent) r.status(502).json({ error: 'upstream_unavailable' });
        },
      },
    });

  const label = (prefix: string) => (_req: Request, res: Response, next: NextFunction) => {
    res.locals.routeLabel = prefix;
    next();
  };

  // Catalogue: public, read-only.
  app.use('/api/products', label('/api/products'), (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ error: 'method_not_allowed' });
      return;
    }
    next();
  });
  app.use(proxy(cfg.services.product, '/api/products'));

  // Cart & orders: authenticated, identity injected by authenticate().
  app.use('/api/cart', label('/api/cart'), authenticate);
  app.use(proxy(cfg.services.cart, '/api/cart'));
  app.use('/api/orders', label('/api/orders'), authenticate);
  app.use(proxy(cfg.services.order, '/api/orders'));
  // Own profile, password and saved addresses (auth-service).
  app.use('/api/account', label('/api/account'), authenticate);
  app.use(proxy(cfg.services.auth, '/api/account'));

  // The admin API is NOT served here: it lives on the separate admin node
  // (admin-service behind its own ingress and Elastic IP).
  app.use('/api/admin', label('/api/admin'), (_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  // Payments and notifications are internal-only: no public route.
  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });
  app.use(errorHandler);
  return app;
}
