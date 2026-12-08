import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { createAppleSignIn, processAppleRevocation } from '../lib/apple-sign-in.js';

export const appleSignIn = createAppleSignIn(env);

export function startAppleRevocationWorker() {
  let running;
  function poll() {
    if (running) return;
    running = processAppleRevocation(db, appleSignIn)
      .catch(() => console.error('APPLE_REVOCATION_QUEUE_ERROR'))
      .finally(() => { running = undefined; });
  }
  const timer = setInterval(poll, 10_000).unref();
  poll();
  return async () => { clearInterval(timer); await running; };
}
