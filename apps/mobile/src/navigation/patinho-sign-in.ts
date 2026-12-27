import { Platform } from 'react-native';
import type { PatinhoDestination } from '../services/patinho';

const key = 'nacional.patinho-destination';

export function readPatinhoDestination(): PatinhoDestination | null {
  if (Platform.OS !== 'web') return null;
  try {
    const target = JSON.parse(window.sessionStorage.getItem(key) || 'null');
    switch (target?.kind) {
      case 'match':
      case 'product':
        return typeof target.id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target.id)
          ? { kind: target.kind, id: target.id } : null;
      case 'tickets':
      case 'orders':
      case 'plans':
      case 'shop':
        return { kind: target.kind };
      default: return null;
    }
  } catch { return null; }
}

export function rememberPatinhoDestination(target: PatinhoDestination | null) {
  if (Platform.OS !== 'web') return;
  try {
    if (target) window.sessionStorage.setItem(key, JSON.stringify(target));
    else window.sessionStorage.removeItem(key);
  } catch { /* Continue within the current visit if tab storage is unavailable. */ }
}
