import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { createFinanceStore } from '../models/finance.store.js';
export const financeService = createFinanceStore(db, { directClubReceipts: env.PAYMENT_MODE === 'pagbank' });
