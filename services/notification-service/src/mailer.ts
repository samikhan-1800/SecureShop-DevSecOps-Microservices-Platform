import {
  AlreadyExistsException,
  CreateEmailIdentityCommand,
  GetAccountCommand,
  ListEmailIdentitiesCommand,
  MessageRejected,
  SendEmailCommand,
  SESv2Client,
} from '@aws-sdk/client-sesv2';
import type Redis from 'ioredis';
import { MailError, type DeliveryLog, type Mailer, type SentNotification } from './app';
import { logger } from './lib/observability';

/**
 * Customer e-mail through Amazon SES (v2 API). Credentials come from the
 * node's instance role via IMDSv2 - no AWS keys in the cluster.
 *
 * The sender is SES_FROM_EMAIL, or else the first verified e-mail identity in
 * the account (looked up and cached), so enabling e-mail is a single
 * "verify this address" click in the admin console.
 *
 * While the account is in the SES sandbox, recipients must be verified too;
 * such failures are reported as `recipient_not_verified`.
 */
export function sesMailer(region: string, fromEmail?: string): Mailer {
  const ses = new SESv2Client({ region });
  let cached: { sender: string | null; at: number } | null = null;

  async function identities() {
    const out = await ses.send(new ListEmailIdentitiesCommand({ PageSize: 100 }));
    return (out.EmailIdentities ?? []).map((i) => ({
      identity: i.IdentityName ?? '',
      type: i.IdentityType ?? 'UNKNOWN',
      verified: i.VerificationStatus === 'SUCCESS',
      status: i.VerificationStatus ?? 'UNKNOWN',
    }));
  }

  async function sender(): Promise<string | null> {
    if (fromEmail) return fromEmail;
    if (cached && Date.now() - cached.at < 5 * 60_000 && cached.sender) return cached.sender;
    const found = (await identities()).find((i) => i.verified && i.type === 'EMAIL_ADDRESS');
    cached = { sender: found?.identity ?? null, at: Date.now() };
    return cached.sender;
  }

  return {
    provider: 'ses',
    async send({ to, subject, html, text }) {
      const from = await sender();
      if (!from) throw new MailError('no_verified_sender', 'no verified SES sender identity');
      try {
        const out = await ses.send(
          new SendEmailCommand({
            FromEmailAddress: `SecureShop <${from}>`,
            Destination: { ToAddresses: [to] },
            Content: {
              Simple: {
                Subject: { Data: subject, Charset: 'UTF-8' },
                Body: { Html: { Data: html, Charset: 'UTF-8' }, Text: { Data: text, Charset: 'UTF-8' } },
              },
            },
          }),
        );
        return out.MessageId ?? 'unknown';
      } catch (err) {
        if (err instanceof MessageRejected) {
          const code = /not verified/i.test(err.message) ? 'recipient_not_verified' : 'message_rejected';
          throw new MailError(code, err.message);
        }
        logger.warn({ err: (err as Error).message }, 'SES send failed');
        throw new MailError('send_failed', (err as Error).message);
      }
    },
    async status() {
      const [account, ids] = await Promise.all([ses.send(new GetAccountCommand({})), identities()]);
      return {
        provider: 'ses',
        sandbox: account.ProductionAccessEnabled === undefined ? null : !account.ProductionAccessEnabled,
        sendingEnabled: account.SendingEnabled ?? null,
        sender: await sender(),
        identities: ids,
        quota: account.SendQuota
          ? {
              max24Hour: account.SendQuota.Max24HourSend ?? 0,
              sentLast24Hours: account.SendQuota.SentLast24Hours ?? 0,
              maxPerSecond: account.SendQuota.MaxSendRate ?? 0,
            }
          : null,
      };
    },
    async verify(email) {
      try {
        await ses.send(new CreateEmailIdentityCommand({ EmailIdentity: email }));
        cached = null;
        return 'pending';
      } catch (err) {
        if (err instanceof AlreadyExistsException) return 'already_exists';
        throw new MailError('verify_failed', (err as Error).message);
      }
    },
  };
}

const KEY = 'notifications:log';

/** Delivery log in Redis: one list shared by every replica, capped at 500 entries. */
export function redisLog(redis: Redis): DeliveryLog {
  return {
    async add(record) {
      await redis.multi().lpush(KEY, JSON.stringify(record)).ltrim(KEY, 0, 499).exec();
    },
    async recent(limit) {
      const raw = await redis.lrange(KEY, 0, limit - 1);
      return raw.map((r) => JSON.parse(r) as SentNotification);
    },
  };
}
