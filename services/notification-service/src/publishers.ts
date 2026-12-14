import { randomUUID } from 'node:crypto';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import type { Publisher } from './app';
import { logger } from './lib/observability';

/**
 * Publishes to the SNS topic Terraform created. Credentials come from the
 * node's instance role via IMDSv2 (hop limit 2), so no AWS keys exist in the
 * cluster at all.
 */
export function snsPublisher(topicArn: string, region: string): Publisher {
  const sns = new SNSClient({ region });
  return {
    channel: 'sns',
    async publish(subject, message, attributes) {
      const out = await sns.send(
        new PublishCommand({
          TopicArn: topicArn,
          Subject: subject.slice(0, 100),
          Message: message,
          MessageAttributes: Object.fromEntries(
            Object.entries(attributes).map(([k, v]) => [k, { DataType: 'String', StringValue: v }]),
          ),
        }),
      );
      return out.MessageId ?? 'unknown';
    },
  };
}

/** Local/dev fallback: "sends" by logging. */
export function logPublisher(): Publisher {
  return {
    channel: 'log',
    async publish(subject, _message, attributes) {
      logger.info({ subject, ...attributes }, 'simulated notification');
      return `log-${randomUUID()}`;
    },
  };
}
