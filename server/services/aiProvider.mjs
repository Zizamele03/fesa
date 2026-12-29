import { setTimeout as wait } from 'node:timers/promises';

const DEFAULT_ENDPOINT = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';

function positiveInt(value, fallback, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

function serviceError(status, retryAfter = null) {
  const error = new Error(status === 504
    ? 'The AI service took too long. Please try again.'
    : 'The AI service is temporarily unavailable.');
  error.status = status;
  error.retryAfter = retryAfter;
  return error;
}

function retryDelay(header, now) {
  if (!header) return 750;
  const seconds = Number(header);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  return Number.isFinite(delay) ? Math.max(0, delay) : 750;
}

function getEndpoint(raw) {
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('Invalid AI endpoint configuration.');
  }
  return url.href.replace(/\/$/, '');
}

export function createAiClient({ env = process.env, fetchImpl = globalThis.fetch, sleep = wait } = {}) {
  let active = 0;
  return async function complete({ messages, maxTokens = 4000, timeoutMs }) {
    const maxConcurrent = positiveInt(env.AI_MAX_CONCURRENT, 3, 1, 20);
    if (active >= maxConcurrent) throw serviceError(503);
    if (!env.AI_API_KEY) throw serviceError(503);
    let endpoint;
    try { endpoint = getEndpoint(env.AI_API_ENDPOINT || DEFAULT_ENDPOINT); }
    catch { throw serviceError(503); }

    // One total deadline across attempts, including any retry delay.
    const totalMs = Math.min(positiveInt(env.AI_TIMEOUT_MS, 45000, 1000, 120000), positiveInt(timeoutMs, 120000, 1000, 120000));
    const attemptMs = positiveInt(env.AI_ATTEMPT_TIMEOUT_MS, 25000, 500, 120000);
    const deadline = Date.now() + totalMs;
    const primary = env.AI_MODEL || DEFAULT_MODEL;
    const fallback = env.AI_FALLBACK_MODEL?.trim();
    let model = primary;
    let retried = false;
    let last;
    active += 1;
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw serviceError(504);
        const signal = AbortSignal.timeout(Math.min(remaining, attemptMs));
        try {
          const body = { model, messages, temperature: 0, max_tokens: maxTokens };
          if (!endpoint.includes('generativelanguage.googleapis.com')) {
            body.response_format = { type: 'json_object' };
          }
          const response = await fetchImpl(`${endpoint}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${env.AI_API_KEY}`,
            },
            body: JSON.stringify(body),
            signal,
            redirect: 'error',
          });
          if (!response.ok) {
            const retryAfter = response.headers.get('retry-after');
            // Do not read or log provider error bodies (which can contain PII).
            void response.body?.cancel().catch(() => {});
            throw serviceError(response.status, retryAfter);
          }
          const data = await response.json();
          const content = data?.choices?.[0]?.message?.content;
          if (typeof content !== 'string' || !content.trim()) throw serviceError(502);
          return content;
        } catch (error) {
          last = signal.aborted ? serviceError(504) :
            (Number.isInteger(error.status) ? error : serviceError(503));
          if (last.status === 429 && fallback && model === primary && fallback !== primary) {
            model = fallback;
            continue;
          }
          const transient = last.status === 429 || last.status >= 500;
          // At most one short retry, not minutes of quota waiting.
          if (!transient || retried || attempt === 2) throw last;
          const delay = retryDelay(last.retryAfter, Date.now());
          if (delay > 3000 || delay >= deadline - Date.now()) throw last;
          retried = true;
          await sleep(delay);
        }
      }
      throw last || serviceError(503);
    } catch (error) {
      // Only a bounded status leaves the provider layer. No raw body, URL or key.
      if (error.status === 504) throw serviceError(504);
      if (error.status === 429) throw serviceError(429);
      throw serviceError(503);
    } finally {
      active -= 1;
    }
  };
}

export const chatCompletion = createAiClient();
