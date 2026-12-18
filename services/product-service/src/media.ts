import { GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { MediaStore } from './app';

/**
 * Product photos in a private S3 bucket (Terraform: secureshop-media-<account>).
 * Credentials come from the node's instance role via IMDSv2 - no AWS keys in
 * the cluster. The bucket is never public: images are served through
 * product-service (GET /products/:id/image), which also lets the browser
 * cache them for a day.
 */
export function s3MediaStore(bucket: string | undefined, region: string): MediaStore {
  if (!bucket) {
    return {
      enabled: false,
      async put() {
        throw new Error('media storage is not configured');
      },
      get: async () => null,
    };
  }
  const s3 = new S3Client({ region });
  return {
    enabled: true,
    async put(key, body, contentType) {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: 'public, max-age=86400, immutable',
          ServerSideEncryption: 'AES256',
        }),
      );
    },
    async get(key) {
      try {
        const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!out.Body) return null;
        return {
          body: Buffer.from(await out.Body.transformToByteArray()),
          contentType: out.ContentType ?? 'application/octet-stream',
        };
      } catch (err) {
        if (err instanceof NoSuchKey) return null;
        throw err;
      }
    },
  };
}
