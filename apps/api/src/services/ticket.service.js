import { ticketModel } from '../models/ticket.model.js';
import { env } from '../config/env.js';
import { db } from '../config/database.js';
import { pixConfigured } from '../payments/pix-provider.js';
export const ticketService = {
  cancel: (user, ticketId) => ticketModel.cancel(user.id, ticketId),
  async instructions() {
    const pixEnabled = await pixConfigured(db, env);
    return { instructions: ticketModel.paymentInstructions(pixEnabled), pixEnabled };
  },
};
