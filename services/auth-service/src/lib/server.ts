import type { Express } from 'express';
import { logger } from './observability';

export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

/**
 * Starts the HTTP server and shuts down gracefully on SIGTERM (Kubernetes
 * rolling updates / node drains): stop accepting, finish in-flight requests,
 * release resources, exit.
 */
export function start(app: Express, port: number, onShutdown: () => Promise<void> = async () => {}): void {
  const server = app.listen(port, () => logger.info({ port }, 'listening'));
  // Longer than the ingress' upstream keep-alive to avoid 502s on reused sockets.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    setTimeout(() => process.exit(1), 15_000).unref();
    server.close(() => {
      onShutdown()
        .catch((err: unknown) => logger.error({ err }, 'error during shutdown'))
        .finally(() => process.exit(0));
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
