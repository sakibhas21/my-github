import { callMaiaWebhook, getMaiaWebhookResult } from './maia-webhook-client.ts';
import type { Receipt } from './maia-webhook-client.ts';
// Implement these with your application's durable database and authentication.
// The receipt includes secrets: never serialize Job records directly to clients.
type Job = { id: string; owner: string; receipt?: Receipt; state: string };
type Dependencies = {
  webhookURL: string;
  fetchImpl?: typeof fetch;
  authenticatedUser: (req: Request) => Promise<string>;
  jobs: { create: (job: Job) => Promise<void>; saveReceipt: (id: string, receipt: Receipt) => Promise<void>;
    findOwned: (id: string, owner: string) => Promise<Job | null> };
};
export function createProxy(deps: Dependencies) {
  return {
    async start(req: Request): Promise<Response> {
      const owner = await deps.authenticatedUser(req);
      const input = await req.json(); // Apply your application's input validation here.
      const id = crypto.randomUUID();
      await deps.jobs.create({ id, owner, state: 'submitting' });
      let result;
      try { result = await callMaiaWebhook(deps.webhookURL, input, { preferAsync: true, fetchImpl: deps.fetchImpl,
        onReceipt: receipt => deps.jobs.saveReceipt(id, receipt) }); }
      catch { return Response.json({ jobID: id, state: 'admission_uncertain' }, { status: 202 }); }
      // A legacy endpoint may not supply a result URL; never fabricate one.
      return Response.json({ jobID: id, state: result.kind === 'legacy-accepted' ? 'legacy-accepted' : 'pending' }, { status: 202 });
    },
    async read(req: Request, jobID: string): Promise<Response> {
      const owner = await deps.authenticatedUser(req);
      const job = await deps.jobs.findOwned(jobID, owner);
      if (!job) return new Response(null, { status: 404 });
      if (!job.receipt) return Response.json({ jobID, state: 'admission_uncertain' }, { status: 202 });
      const result = await getMaiaWebhookResult(job.receipt.resultUrl, { signal: req.signal, fetchImpl: deps.fetchImpl });
      // Return explicit safe fields, not the receipt, resultUrl, resultPath or Location.
      return Response.json({ jobID, state: result.outcome?.state || result.kind,
        response: result.outcome?.response, error: result.outcome?.error, expiresAt: result.outcome?.expiresAt },
        { status: ['pending', 'unavailable'].includes(result.kind) ? 202 : result.kind === 'expired' ? 410 : result.kind === 'missing' ? 404 : 200,
          headers: { 'Cache-Control': 'private, no-store' } });
    },
  };
}
