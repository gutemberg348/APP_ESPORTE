import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { createWithdrawalStore } from '../models/withdrawal.store.js';
export const withdrawalService = createWithdrawalStore(db, { directClubReceipts: env.PAYMENT_MODE === 'pagbank' });
