import { randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import client from 'prom-client';

const serviceName = process.env.SERVICE_NAME ?? 'unknown-service';

/** Structured JSON logs on stdout -> collected by the Alloy DaemonSet -> Loki. */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  base: { service: serviceName },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-internal-token"]',
      'res.headers["set-cookie"]',
      '*.password',
      '*.card',
    ],
    censor: '[redacted]',
  },
});

/** Per-service Prometheus registry (scraped through the API-server proxy). */
export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

/**
 * Low-cardinality route label: the matched Express route pattern
 * (e.g. /products/:id), an explicit res.locals.routeLabel, or "unmatched"
 * so scanners hitting random URLs cannot explode the metric series count.
 */
export function routeLabel(req: Request, res: Response): string {
  if (typeof res.locals.routeLabel === 'string') return res.locals.routeLabel;
  const routePath = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof routePath === 'string') return `${req.baseUrl}${routePath}`;
  return 'unmatched';
}

/** Request logging, request ids, RED metrics and the /metrics endpoint. */
export function instrument(app: Express): void {
  app.disable('x-powered-by');

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && /^[\w-]{1,128}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: {
        ignore: (req) => req.url === '/metrics' || (req.url ?? '').startsWith('/health'),
      },
    }),
  );

  app.use((req, res, next) => {
    const end = httpDuration.startTimer({ method: req.method });
    res.on('finish', () => {
      end({ route: routeLabel(req, res), status_code: String(res.statusCode) });
    });
    next();
  });

  app.get('/metrics', async (_req, res) => {
    res.set('Content-Type', registry.contentType);
    res.send(await registry.metrics());
  });
}
