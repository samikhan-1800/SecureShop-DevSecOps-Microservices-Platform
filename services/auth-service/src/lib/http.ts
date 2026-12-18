import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from './observability';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/**
 * Only callers holding the shared internal token (the api-gateway and other
 * services) may call this service. Requests arriving any other way - e.g. a
 * pod spoofing x-user-id - are rejected.
 */
export function requireInternal(internalToken: string): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const presented = req.get('x-internal-token');
    if (!internalToken || !presented || !safeEqual(presented, internalToken)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  };
}

/** requireInternal + the end-user identity the gateway derived from the JWT. */
export function requireUser(internalToken: string): RequestHandler[] {
  return [
    requireInternal(internalToken),
    (req: Request, res: Response, next: NextFunction) => {
      const userId = req.get('x-user-id');
      if (!isUuid(userId)) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      res.locals.userId = userId;
      res.locals.userEmail = req.get('x-user-email') ?? '';
      next();
    },
  ];
}

/**
 * requireUser + the "ADMIN" role the gateway copied from the verified JWT.
 * The role header is stripped from internet traffic by the gateway, and only
 * callers holding the internal token reach this check at all.
 */
export function requireAdmin(internalToken: string): RequestHandler[] {
  return [
    ...requireUser(internalToken),
    (req: Request, res: Response, next: NextFunction) => {
      if (req.get('x-user-role') !== 'ADMIN') {
        res.status(403).json({ error: 'forbidden' });
        return;
      }
      next();
    },
  ];
}

/** Headers for service-to-service calls (auth + request-id propagation). */
export function internalHeaders(internalToken: string, req?: Request): Record<string, string> {
  const headers: Record<string, string> = {
    'x-internal-token': internalToken,
    'content-type': 'application/json',
  };
  if (req?.id !== undefined) headers['x-request-id'] = String(req.id);
  return headers;
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: 'not_found' });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'validation_error',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
    return;
  }
  const status = (err as { status?: unknown })?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(status).json({ error: 'bad_request' });
    return;
  }
  (req.log ?? logger).error({ err }, 'unhandled error');
  res.status(500).json({ error: 'internal_error' });
}
