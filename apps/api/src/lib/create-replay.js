import { createHash } from 'node:crypto';
import { AppError } from './errors.js';

export function createReplay(key, actorId, action, input) {
  if (!key) return null;
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return {
    async find(client) {
      const record = await client.auditLog.findUnique({ where: { id: key } });
      if (!record) return null;
      if (record.actorId !== actorId || record.action !== action || record.details?.fingerprint !== fingerprint)
        throw new AppError(409, 'CREATE_REQUEST_CHANGED', 'Este cadastro já foi enviado com outros dados.');
      return record.entityId;
    },
    log(entityId, details) { return { id: key, actorId, action, entityId, details: { ...details, fingerprint } }; },
  };
}
