// Trusted server code. Never expose webhook or result URLs to browser clients.
export type Receipt = { protocolVersion: 2; invocationID: string; workflowRunID: string | null;
  state: string; resultUrl: string; resultPath?: string; expiresAt: string | null };
export type SavedResponse = { status: number; contentType: string; headers?: Record<string, string>;
  encoding: 'json' | 'text' | 'base64'; body: unknown };
export type Outcome = { protocolVersion: 2; invocationID?: string; workflowRunID?: string | null;
  state: string; expiresAt: string | null; response?: SavedResponse | null; error?: unknown };
export type ResultRead = { kind: 'pending' | 'terminal' | 'expired' | 'missing' | 'unavailable';
  outcome?: Outcome; retryAfterMs: number };
export type CallResult = { kind: 'accepted' | 'waiting'; receipt: Receipt }
  | { kind: 'completed'; response: SavedResponse; outcome?: Outcome; receipt?: Receipt }
  | { kind: 'legacy-accepted'; acknowledgement: unknown };
type Options = { signal?: AbortSignal; fetchImpl?: typeof fetch };
function receiptOf(value: any): Receipt | undefined {
  return value?.protocolVersion === 2 && typeof value.resultUrl === 'string' && typeof value.invocationID === 'string' ? value : undefined;
}
function retryAfter(response: Response): number {
  const value = response.headers.get('Retry-After');
  if (!value) return 1000;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : Math.max(0, Date.parse(value) - Date.now()) || 1000;
}
export function decodeMaiaResponse(response: SavedResponse): unknown | Uint8Array {
  if (response.encoding === 'base64') {
    const bytes = atob(String(response.body)); return Uint8Array.from(bytes, c => c.charCodeAt(0));
  }
  // Text whitespace and JSON values pass through unchanged.
  return response.body;
}
function legacyResponse(value: any): SavedResponse {
  const type = value.contentType || 'application/json';
  if (value.encoding === 'base64') return { ...value, encoding: 'base64' };
  return { ...value, contentType: type, encoding: 'text' };
}
export async function callMaiaWebhook(url: string, input: unknown, options: Options & {
  preferAsync?: boolean; onReceipt?: (receipt: Receipt) => void | Promise<void>;
} = {}): Promise<CallResult> {
  const headers = new Headers();
  let body: BodyInit;
  if (input instanceof FormData || input instanceof URLSearchParams) body = input;
  else { headers.set('Content-Type', 'application/json'); body = JSON.stringify(input); }
  if (options.preferAsync) headers.set('Prefer', 'respond-async');
  // Exactly one POST. Aborting or disconnecting never grants permission to retry.
  const response = await (options.fetchImpl || fetch)(url, { method: 'POST', headers, body, signal: options.signal });
  if (!response.headers.get('Content-Type')?.includes('text/event-stream')) {
    const value = await response.json(); const receipt = receiptOf(value);
    if (receipt) { await options.onReceipt?.(receipt); return { kind: response.ok ? 'accepted' : 'waiting', receipt }; }
    if (!response.ok) throw Error(`Maia admission failed (${response.status}); do not automatically repeat the POST`);
    return { kind: 'legacy-accepted', acknowledgement: value };
  }
  if (!response.ok || !response.body) throw Error('Maia SSE unavailable');
  const reader = response.body.getReader(); const decoder = new TextDecoder();
  let buffer = '', receipt: Receipt | undefined, result: any, done = false, waiting = false;
  const event = async (block: string) => {
    let name = 'message'; const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) name = line.slice(6).trim();
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (!data.length) return;
    const value = JSON.parse(data.join('\n'));
    if (name === 'accepted' || name === 'waiting') {
      const incoming = receiptOf(value);
      if (incoming) { receipt = incoming; await options.onReceipt?.(incoming); }
      if (name === 'waiting') waiting = true;
    } else if (name === 'response') result = value;
    else if (name === 'done') done = true;
    else if (name === 'error') throw Object.assign(Error('Maia workflow error'), { outcome: value, receipt });
  };
  try {
    for (;;) {
      const chunk = await reader.read();
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      // This normalizes SSE framing only; encoded response content is untouched.
      buffer = buffer.replace(/\r\n/g, '\n');
      let split;
      while ((split = buffer.indexOf('\n\n')) !== -1) { const block = buffer.slice(0, split); buffer = buffer.slice(split + 2); await event(block); }
      if (done || waiting || chunk.done) break;
    }
  } catch (error) {
    options.signal?.throwIfAborted();
    if (receipt && !done) return { kind: 'waiting', receipt };
    throw error;
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  if (done && result) return { kind: 'completed', response: result.outcome?.response || legacyResponse(result), outcome: result.outcome, receipt };
  if (receipt) return { kind: 'waiting', receipt };
  throw Error('No receipt or complete response received; execution is uncertain. Do not repeat the POST.');
}
export async function getMaiaWebhookResult(resultUrl: string, options: Options = {}): Promise<ResultRead> {
  const response = await (options.fetchImpl || fetch)(resultUrl, { method: 'GET', signal: options.signal, cache: 'no-store' });
  const retryAfterMs = retryAfter(response);
  if (response.status === 410) return { kind: 'expired', retryAfterMs };
  if (response.status === 404) return { kind: 'missing', retryAfterMs };
  if (response.status === 503) return { kind: 'unavailable', retryAfterMs };
  if (![200, 202].includes(response.status)) throw Error(`Maia result lookup failed (${response.status})`);
  const outcome = await response.json() as Outcome;
  if (outcome.protocolVersion !== 2) throw Error('This endpoint does not provide the versioned result protocol');
  return { kind: response.status === 202 ? 'pending' : 'terminal', outcome, retryAfterMs };
}
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(signal?.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}
export async function waitForMaiaWebhookResult(resultUrl: string, options: Options & { timeoutMs?: number } = {}): Promise<ResultRead> {
  const deadline = performance.now() + (options.timeoutMs ?? 120000);
  let backoff = 1000, last: ResultRead = { kind: 'pending', retryAfterMs: 1000 };
  while (performance.now() < deadline) {
    options.signal?.throwIfAborted();
    const remaining = Math.max(1, Math.ceil(deadline - performance.now()));
    const timeout = AbortSignal.timeout(remaining);
    try { last = await getMaiaWebhookResult(resultUrl, { ...options, signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout }); }
    catch (e) { options.signal?.throwIfAborted(); if (timeout.aborted) return last; throw e; }
    if (!['pending', 'unavailable'].includes(last.kind)) return last;
    const wait = Math.max(last.retryAfterMs, Math.min(backoff, 10000));
    // Do not ignore a longer server Retry-After to force a ten-second poll.
    // Return control instead; the application can schedule a later read.
    if (wait > 10000 || performance.now() + wait >= deadline) return last;
    await delay(wait, options.signal); backoff = Math.min(10000, backoff * 1.5);
  }
  return last;
}
