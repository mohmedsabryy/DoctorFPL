import { Redis } from "@upstash/redis";

let client: Redis | null | undefined;

/**
 * Returns the shared Upstash client, or null when the REST credentials are not
 * configured (local work without Redis, or a misconfigured deploy).
 */
export function getRedis(): Redis | null {
  if (client !== undefined) return client;

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  client = url && token ? new Redis({ url, token }) : null;
  return client;
}
