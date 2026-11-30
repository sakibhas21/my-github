# Webhook integration reference

Maia's public workflow webhook is a server integration surface. It accepts `POST` requests and supports immediate dispatch acknowledgements or a configured response delivered over the same request as Server-Sent Events (SSE).

## Contents

- [Security boundary](#security-boundary)
- [Request formats](#request-formats)
- [Response modes](#response-modes)
- [Errors and disconnects](#errors-and-disconnects)
- [Dependency-free TypeScript client](#dependency-free-typescript-client)
- [Concise server-proxy route](#concise-server-proxy-route)

## Security boundary

Treat the deployed webhook URL as a capability secret:

- Store it in a server environment variable.
- Call it only from an application-owned, authenticated server endpoint.
- Apply the application's authorization, validation, rate limits, and abuse controls before forwarding.
- Do not place the URL in frontend bundles, rendered pages, browser calls, analytics, or user-configurable fields.

## Request formats

Webhook admission uses `POST`; saved-result retrieval uses `GET`. Admission accepts:

- `application/json`
- `application/x-www-form-urlencoded`
- `multipart/form-data`

JSON, URL-encoded, and multipart inputs may contain nested data. Multipart requests may include files. The current request limit is 100 MB, but applications should impose their own smaller limits where appropriate.

Describe expected fields and files when designing the Maia workflow. That description is an integration contract between the application and workflow, not a universal schema enforced by the webhook service.

## Response modes

Version 2 is the contract implemented on the `mind-connection-server` branch. Verify rollout against the actual endpoint. Legacy endpoints can omit receipts; never infer a result URL from a webhook URL or invocation ID.

| Choice | POST response | Data delivery |
| --- | --- | --- |
| No configured webhook response | Early HTTP 200 success plus receipt | Result URL reports completion status only |
| Configured response, ordinary request | HTTP 200 SSE with immediate `accepted` receipt | `response` and `done`, or `waiting` with the receipt |
| Configured response, `Prefer: respond-async` | HTTP 202 receipt and `Preference-Applied: respond-async` | Poll the saved response |

Every new receipt contains `protocolVersion: 2`, `invocationID`, `workflowRunID`, `state`, absolute `resultUrl`, compatibility `resultPath`, and `expiresAt: null` while nonterminal. `Location` also contains the result URL. Persist the receipt before waiting for completion; keep it server-side.

A custom outbound action remains a separate delivery choice. It is optional for polling. Configure a webhook response to retrieve application-specific data: GET does not automatically return all internal workflow outputs.

### SSE

Heartbeat comments arrive approximately every 15 seconds. They do not report workflow progress. The sequence is:

```text
event: accepted
data: {"protocolVersion":2,"invocationID":"invocation","workflowRunID":"run","state":"accepted","resultUrl":"https://webhook.example/hooks/SECRET/runs/SECRET","expiresAt":null}

: heartbeat

event: waiting
data: {"protocolVersion":2,"invocationID":"invocation","workflowRunID":"run","state":"pending","resultUrl":"https://webhook.example/hooks/SECRET/runs/SECRET","expiresAt":null}

```

If the response becomes ready within the observer window, `response` and then `done` replace `waiting`. The response event preserves `status`, `contentType`, `headers`, `body`, optional base64 `encoding`, and a versioned `outcome`. A `waiting` event closes observation without declaring completion. Disconnecting the caller also ends only observation.

The observer window includes admission and ends at least 30 seconds before the deployed webhook timeout. Heartbeats do not extend a Cloud Run timeout.

## Saved result retrieval

`GET` the exact `resultUrl` from the receipt. It only reads execution state and the saved response. It never dispatches admission, invokes a model, resumes execution, runs an end monad or charges workflow credits.

| HTTP | Meaning |
| --- | --- |
| 202 | Queued/running/paused/awaiting input; honor `Retry-After` |
| 200, `state: done` | Saved configured response, or completion metadata if none configured |
| 200, `state: error` / `stopped` | Failed/cancelled execution outcome |
| 410 | Recognized result URL expired |
| 404 | Unknown, invalid, revoked or incorrectly scoped capability |
| 503 | Temporarily unavailable; honor `Retry-After`, do not mark the workflow failed |

An unresolved admission is explicitly `admission_uncertain`. GET never repeats POST to resolve it.

The versioned envelope contains `protocolVersion`, `invocationID`, `workflowRunID`, `state`, `expiresAt`, and for terminal runs `response` (possibly null). `response` preserves its configured `status`, `contentType`, relevant `headers`, `encoding` (`json`, `text` or `base64`) and exact `body`. The configured response can have a non-2xx status inside a successful HTTP 200 polling response. Preserve that distinction. Text whitespace and JSON contents are unchanged; decode base64 to bytes.

URLs remain valid throughout execution and pauses. Expiry is exactly seven days (604,800 seconds) after the authoritative completion, failure or cancellation timestamp. Repeated reads return the same expiry; polling cannot extend it. Expiration blocks capability access, without deleting workflow history or checkpoints. Independently expiring URLs inside the saved body can expire earlier.

Use `Cache-Control: private, no-store`. Do not log request URLs, receipts or result tokens. Keep the Maia capability URL out of the browser; proxy through authenticated application job endpoints.

## Errors and disconnects

Never automatically retry a public webhook POST. If a caller disconnects before receiving a receipt, execution may already have been admitted and its status remains uncertain. A receipt enables safe GET polling; absence of a receipt does not justify inventing a recovery URL. Aborting POST observation or polling stops waiting, not workflow execution.

Pre-admission errors are normal HTTP responses. A 503 with a versioned receipt can mean admission is uncertain: save the receipt and read its status later. `error`/`stopped` are terminal workflow states; temporary storage failures are HTTP 503 instead. Legacy endpoints keep their old acknowledgement/SSE behavior and may have no result URL.

## Dependency-free TypeScript client

Copy [assets/maia-webhook-client.ts](../assets/maia-webhook-client.ts) into trusted server code. It provides:

- `callMaiaWebhook(url, input, { preferAsync, onReceipt, signal })`: exactly one POST, optional immediate receipt callback, bounded SSE handoff and legacy compatibility.
- `getMaiaWebhookResult(resultUrl, { signal })`: exactly one GET.
- `waitForMaiaWebhookResult(resultUrl, { timeoutMs, signal })`: default two-minute bound, increasing delays capped at ten seconds, honoring `Retry-After`. If the server asks for a longer delay it returns pending/unavailable so the application can schedule a later read.
- `decodeMaiaResponse(response)`: exact text/JSON pass-through or binary decoding.

```ts
import { callMaiaWebhook, getMaiaWebhookResult } from './maia-webhook-client.ts';
const accepted = await callMaiaWebhook(process.env.MAIA_WEBHOOK_URL!, { sourceId: '123' }, {
  preferAsync: true,
  onReceipt: receipt => jobs.saveReceipt(applicationJobID, receipt),
});
// Later, after authenticating and authorizing the application job owner:
const result = await getMaiaWebhookResult(savedReceipt.resultUrl);
```

## Concise server-proxy route

Copy [assets/server-proxy.ts](../assets/server-proxy.ts). Inject durable application job storage and authentication. The start endpoint creates an application-owned ID and stores Maia's receipt; the read endpoint checks the owner and returns selected outcome fields. Neither returns the raw receipt, Maia `Location`, webhook URL or result URL to the browser. Apply application input validation and rate limits before forwarding. Do not automatically repeat a POST when an application request fails.


### Deployment availability

Test and production share the connection server while keeping separate Mind services and queues. A normal backend deployment makes that backend live; there is no separate activation command. Initial webhook acceptance and the server-held workflow execution are separate HTTP requests. Integrations continue calling their webhook URL.

Shared-channel support in source does not establish that production has been deployed. Detect the result protocol from the returned receipt; preserve legacy handling when no result URL is provided.
