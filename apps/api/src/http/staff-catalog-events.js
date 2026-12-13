import { AppError } from '../lib/errors.js';
import { isAdminRole } from '../lib/admin-roles.js';

const subscribers = new Set();
const notification = 'data: catalog\n\n';

export function authorizeStaffCatalog({ user }) {
  if (!user?.active || !(isAdminRole(user.role) || ['GATE', 'TICKET_SELLER'].includes(user.role))) {
    throw new AppError(403, 'STAFF_CATALOG_REQUIRED', 'Acesso restrito à equipe de jogos.');
  }
  return {};
}

export function openStaffCatalogEvents(res) {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  const send = frame => {
    if (res.destroyed || res.writableEnded) return;
    if (!res.write(frame)) res.destroy();
  };
  const end = () => res.end();
  const heartbeat = setInterval(() => send(': keep-alive\n\n'), 15000).unref();
  const expiry = setTimeout(end, 5 * 60000).unref();
  const subscriber = { send, end };
  subscribers.add(subscriber);
  res.once('close', () => {
    subscribers.delete(subscriber);
    clearInterval(heartbeat);
    clearTimeout(expiry);
  });
  // A new connection also invalidates the local catalogue after a disconnect.
  send(notification);
}

export function notifyStaffCatalogChanged() {
  for (const subscriber of subscribers) subscriber.send(notification);
}

export function closeStaffCatalogEvents() {
  for (const subscriber of subscribers) subscriber.end();
}
