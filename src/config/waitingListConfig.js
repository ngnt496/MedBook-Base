const MAX_ACTIVE_WAITING_ENTRIES_PER_PATIENT = Number(
  process.env.MAX_ACTIVE_WAITING_ENTRIES_PER_PATIENT || 2
);

const DEFAULT_BATCH_SIZE = Number(process.env.WAITLIST_DEFAULT_BATCH_SIZE || 3);
const DEFAULT_OFFER_TTL_MINUTES = Number(process.env.WAITLIST_DEFAULT_OFFER_TTL_MINUTES || 60);

/**
 * Determine batch size (Top N) and offer TTL (minutes) based on urgency
 * (hours remaining until slot start).
 */
function getDynamicOfferPolicy(hoursUntilSlot) {
  if (hoursUntilSlot <= 4) {
    return { batchSize: 5, ttlMinutes: 15 };
  }
  if (hoursUntilSlot <= 24) {
    return { batchSize: 4, ttlMinutes: 30 };
  }
  return { batchSize: DEFAULT_BATCH_SIZE, ttlMinutes: DEFAULT_OFFER_TTL_MINUTES };
}

module.exports = {
  MAX_ACTIVE_WAITING_ENTRIES_PER_PATIENT,
  DEFAULT_BATCH_SIZE,
  DEFAULT_OFFER_TTL_MINUTES,
  getDynamicOfferPolicy,
};
