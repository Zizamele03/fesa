function boundedInt(value, fallback, max) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= max ? n : fallback;
}

// Process-local fixed-window quotas. No forwarding-header trust by default;
// reverse-proxy identity and shared counters must be configured at deployment.
export function createApiBudget({ env = process.env, now = Date.now } = {}) {
  const minuteLimit = boundedInt(env.API_REQUESTS_PER_MINUTE, 12, 1000);
  const dailyLimit = boundedInt(env.API_REQUESTS_PER_DAY, 120, 100000);
  const clients = new Map();
  let minute = -1;
  let day = -1;
  let dailyCount = 0;
  return (req, res, next) => {
    if (req.method !== 'POST') return next();
    const time = now();
    const currentMinute = Math.floor(time / 60000);
    const currentDay = Math.floor(time / 86400000);
    if (currentMinute !== minute) { clients.clear(); minute = currentMinute; }
    if (currentDay !== day) { dailyCount = 0; day = currentDay; }
    const client = req.ip || req.socket?.remoteAddress || 'unknown';
    const count = clients.get(client) || 0;
    if (dailyCount >= dailyLimit) {
      res.set('Retry-After', String(Math.ceil(((day + 1) * 86400000 - time) / 1000)));
      return res.status(429).json({ success: false, retryable: true, error: 'Fesa has reached its daily AI request budget. Please try again later.' });
    }
    if (count >= minuteLimit || (!clients.has(client) && clients.size >= 5000)) {
      res.set('Retry-After', String(Math.ceil(((minute + 1) * 60000 - time) / 1000)));
      return res.status(429).json({ success: false, retryable: true, error: 'Too many requests. Please wait a minute before trying again.' });
    }
    dailyCount += 1;
    clients.set(client, count + 1);
    return next();
  };
}
