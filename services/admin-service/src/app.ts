import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { createProxyMiddleware } from 'http-proxy-middleware';
import jwt from 'jsonwebtoken';
import { errorHandler, internalHeaders } from './lib/http';
import { instrument, logger } from './lib/observability';

/**
 * admin-service: the only way into the admin API. It runs on the dedicated
 * admin node behind its own ingress / Elastic IP, so the public storefront
 * entry point never routes admin traffic at all.
 *
 *  - sign-in is delegated to auth-service and refused for non-admin accounts
 *  - its own HttpOnly cookie (ss_admin) scoped to the admin origin
 *  - every request re-checks the ADMIN role in the signed JWT
 *  - mutating calls are written to an audit log
 */

export const COOKIE_NAME = 'ss_admin';
export const JWT_ISSUER = 'secureshop-auth';
export const JWT_AUDIENCE = 'secureshop';

export interface AdminConfig {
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
  storefrontUrl?: string;
  rateLimitPerMinute?: number;
  loginRateLimitPerMinute?: number;
}

export interface AdminClaims {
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

/** Which upstream serves which admin path prefix. */
export const ROUTES: { prefix: string; service: keyof AdminConfig['services'] }[] = [
  { prefix: '/api/admin/users', service: 'auth' },
  { prefix: '/api/admin/products', service: 'product' },
  { prefix: '/api/admin/orders', service: 'order' },
  { prefix: '/api/admin/stats', service: 'order' },
  { prefix: '/api/admin/notifications', service: 'notification' },
  { prefix: '/api/admin/email', service: 'notification' },
];

async function fetchJson(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(4000) });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, body };
}

export function createApp(cfg: AdminConfig): Express {
  const app = express();
  app.set('trust proxy', 1);
  instrument(app);
  app.use(helmet());

  app.use((req, _res, next) => {
    for (const h of ['x-user-id', 'x-user-email', 'x-user-name', 'x-user-role', 'x-internal-token']) delete req.headers[h];
    req.headers['x-request-id'] = String(req.id);
    next();
  });

  // CSRF defence in depth (the cookie is already SameSite=Strict).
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
      limit: cfg.rateLimitPerMinute ?? 600,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'rate_limited' },
    }),
  );
  const loginLimiter = rateLimit({
    windowMs: 60_000,
    limit: cfg.loginRateLimitPerMinute ?? 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'rate_limited' },
  });

  const cookieOptions = { httpOnly: true, secure: cfg.cookieSecure, sameSite: 'strict' as const, path: '/api' };

  function verify(req: Request): AdminClaims | null {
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
      return { sub: claims.sub, email: String(claims.email ?? ''), name: String(claims.name ?? ''), role: String(claims.role ?? '') };
    } catch {
      return null;
    }
  }

  const identity = (req: Request, c: AdminClaims) => ({
    ...internalHeaders(cfg.internalToken, req),
    'x-user-id': c.sub,
    'x-user-email': c.email,
    'x-user-role': 'ADMIN',
  });

  /** Valid session AND the ADMIN role, on every single request. */
  function requireAdmin(req: Request, res: Response, next: NextFunction) {
    const claims = verify(req);
    if (!claims) {
      res.status(401).json({ error: 'authentication_required' });
      return;
    }
    if (claims.role !== 'ADMIN') {
      res.status(403).json({ error: 'not_an_admin' });
      return;
    }
    // Identity only: the request keeps its own content-type (e.g. image uploads).
    req.headers['x-internal-token'] = cfg.internalToken;
    req.headers['x-user-id'] = claims.sub;
    req.headers['x-user-email'] = claims.email;
    req.headers['x-user-role'] = 'ADMIN';
    res.locals.admin = claims;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      (req.log ?? logger).info({ audit: true, admin: claims.email, method: req.method, path: req.originalUrl }, 'admin action');
    }
    next();
  }

  // ---------------------------------------------------------------- health
  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/health/ready', (_req, res) => {
    res.json({ status: 'ok' });
  });

  async function platformHealth() {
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
    const healthy = entries.every(([, s]) => s.status === 'up');
    return {
      status: healthy ? 'ok' : 'degraded',
      version: cfg.version,
      services: { 'admin-service': { status: 'up', latencyMs: 0 }, ...Object.fromEntries(entries) },
      timestamp: new Date().toISOString(),
    };
  }

  app.get('/api/health', async (_req, res) => {
    const health = await platformHealth();
    res.status(health.status === 'ok' ? 200 : 503).json(health);
  });

  // ---------------------------------------------------------------- session
  app.post('/api/auth/login', loginLimiter, express.json({ limit: '8kb' }), async (req, res) => {
    res.locals.routeLabel = '/api/auth/login';
    let upstream: { ok: boolean; status: number; body: Record<string, unknown> };
    try {
      upstream = await fetchJson(`${cfg.services.auth}/login`, {
        method: 'POST',
        headers: internalHeaders(cfg.internalToken, req),
        body: JSON.stringify(req.body ?? {}),
      });
    } catch {
      res.status(503).json({ error: 'auth_unavailable' });
      return;
    }
    const token = typeof upstream.body.token === 'string' ? upstream.body.token : undefined;
    if (!upstream.ok || !token) {
      res.status(upstream.ok ? 502 : upstream.status).json(upstream.body);
      return;
    }
    const user = upstream.body.user as { role?: string; email?: string } | undefined;
    if (user?.role !== 'ADMIN') {
      req.log.warn({ email: user?.email }, 'non-admin tried to sign in to the admin console');
      res.status(403).json({ error: 'not_an_admin' });
      return;
    }
    req.log.info({ audit: true, admin: user.email }, 'admin signed in');
    res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: Number(upstream.body.expiresIn ?? 7200) * 1000 });
    res.json({ user });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE_NAME, cookieOptions);
    res.status(204).end();
  });

  app.get('/api/auth/me', requireAdmin, (_req, res) => {
    const c = res.locals.admin as AdminClaims;
    res.json({ user: { id: c.sub, email: c.email, name: c.name, role: c.role } });
  });

  /** Storefront link for the console ("view in shop"). */
  app.get('/api/admin/config', requireAdmin, (_req, res) => {
    res.json({ storefrontUrl: cfg.storefrontUrl ?? null, version: cfg.version });
  });

  /**
   * Dashboard in one round trip. Each section degrades independently: one
   * slow or failing service never blanks the whole dashboard.
   */
  app.get('/api/admin/overview', requireAdmin, async (req, res) => {
    const headers = identity(req, res.locals.admin as AdminClaims);
    const section = async (url: string) => {
      try {
        const r = await fetchJson(url, { headers });
        return r.ok ? { data: r.body, error: null } : { data: null, error: String(r.body.error ?? `http_${r.status}`) };
      } catch {
        return { data: null, error: 'unavailable' };
      }
    };
    const [users, orders, products, email, health] = await Promise.all([
      section(`${cfg.services.auth}/admin/users/stats`),
      section(`${cfg.services.order}/admin/stats`),
      section(`${cfg.services.product}/admin/products`),
      section(`${cfg.services.notification}/admin/email/status`),
      platformHealth(),
    ]);
    res.json({ users, orders, products, email, health });
  });

  // ---------------------------------------------------------------- proxies
  // Product photos (S3 via product-service) are public: served same-origin so
  // the console can show them (product-service sends CORP same-site).
  app.use(
    createProxyMiddleware<Request, Response>({
      target: cfg.services.product,
      changeOrigin: true,
      pathFilter: (path, req) => req.method === 'GET' && /^\/api\/products\/[0-9a-f-]{36}\/image$/i.test(path),
      pathRewrite: { '^/api': '' },
      proxyTimeout: 15_000,
      timeout: 15_000,
      on: {
        error: (_err, _req, res) => {
          const r = res as Response;
          if (!r.headersSent) r.status(502).json({ error: 'upstream_unavailable' });
        },
      },
    }),
  );

  for (const route of ROUTES) {
    app.use(route.prefix, (_req, res, next) => {
      res.locals.routeLabel = route.prefix;
      next();
    }, requireAdmin);
    app.use(
      createProxyMiddleware<Request, Response>({
        target: cfg.services[route.service],
        changeOrigin: true,
        pathFilter: (path) => path === route.prefix || path.startsWith(`${route.prefix}/`) || path.startsWith(`${route.prefix}?`),
        pathRewrite: { '^/api': '' },
        proxyTimeout: 15_000,
        timeout: 15_000,
        on: {
          error: (_err, _req, res) => {
            const r = res as Response;
            if (!r.headersSent) r.status(502).json({ error: 'upstream_unavailable' });
          },
        },
      }),
    );
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });
  app.use(errorHandler);
  return app;
}
