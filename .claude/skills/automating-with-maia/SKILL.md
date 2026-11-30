---
name: automating-with-maia
description: Design and integrate webhook-backed applications with Maia workflows, including flexible webhook inputs, bounded POST-over-SSE responses, saved webhook results, asynchronous processing, supported connections and data sources, and custom HTTP actions. Use when you are building a website, service, or app that should offload backend automation to Maia through a deployed webhook.
---

# Automating with Maia

Use Maia as an automation backend behind an application-owned server endpoint. Keep the Maia webhook URL secret, make webhook calls only from trusted server code, and let the application authenticate its own users.

## Integration workflow

Follow these steps in order:

1. Identify the specific operation the application should offload to Maia.
2. Define the example input fields and files Maia should expect. Treat these as guidance for workflow design, not as a validation schema imposed by Maia.
3. Check Maia's built-in abilities, supported connections, and supported data sources before proposing a custom HTTP action. Read [references/actions-and-custom-actions.md](references/actions-and-custom-actions.md) for the current overview.
4. Choose one delivery approach:
   - **Bounded synchronous wait:** configure a webhook response and wait over SSE. Persist the early receipt so the application can retrieve the response if the waiting window ends.
   - **Accept and retrieve later:** configure a webhook response for application data, send `Prefer: respond-async`, and persist the returned receipt on the server. Poll its result URL; a custom callback action is optional.
   - **Outbound delivery:** use a supported connection or saved custom action to send results to another system. Without a configured webhook response, the result URL exposes completion status only.
5. If a custom action is genuinely needed, complete its setup first. Give the user the custom-action prompt, ask them to save Maia's suggestion, and stop until they confirm it is saved.
6. Give the user a separate workflow-building and webhook-deployment prompt. If a custom action was saved, refer to its platform and action titles exactly.
7. Ask the user to return the deployed webhook URL.
8. Store that URL in a server environment variable and integrate it through an authenticated server endpoint. Read [references/webhook-integration.md](references/webhook-integration.md) for the protocol and copy-ready TypeScript.

## Choose the response mode

Define the configured response's status, content type and exact JSON, text or binary body. The workflow produces that response once; retrieving its result URL only reads the saved response and never runs another end monad or charges workflow credits.

Use a bounded synchronous wait when the current request needs the answer. The SSE `accepted` event gives an early receipt; `waiting` means execution remains pending and the application should read the saved result later. Heartbeat comments indicate connection liveness, not workflow progress.

Use asynchronous acceptance when the application can poll. A configured webhook response is required for application-specific result data, even asynchronously. Without one, retrieval reports completion, failure or cancellation without exposing all internal workflow outputs. Keep polling bounded (the example defaults to two minutes), then let the application check again later.

Version 2 result URLs remain valid while queued, running, checkpointed or awaiting input, then for **seven days after completion, failure or cancellation**. Polling never extends this window. External URLs inside a saved response may expire sooner. An abort stops waiting, not the workflow.

The backend supports test and production routing through a shared connection server. Production availability depends on deploying the updated production backends; code readiness alone is not a rollout. The version 2 contract has been qualified on Maia's test channel; do not assume every deployed endpoint supports it. Missing result URLs mean a legacy endpoint. Do not invent a recovery URL or automatically repeat the POST.

## Decide whether a custom action is needed

Prefer, in order:

1. Maia's built-in capabilities.
2. A supported native connection.
3. A supported data source.
4. An existing saved custom platform and action.
5. A new custom HTTP action.

A custom action is appropriate for an HTTP operation that is not already covered, including retrieving current application data, creating or updating records through an application API, sending generated content, uploading a file, or calling a callback endpoint.

When a new outbound custom action is actually needed, wait for confirmation that it was reviewed and saved before presenting its workflow prompt. Polling a saved response does not require a custom action. Follow the two-stage flow in [references/actions-and-custom-actions.md](references/actions-and-custom-actions.md).

## Prepare the workflow prompt

Adapt this prompt to the application. Remove bracketed instructions that do not apply:

```text
Create a workflow named "[WORKFLOW NAME]" with a webhook trigger.

Purpose:
[Describe the operation Maia should perform and the desired outcome.]

Expected webhook input examples:
- [field]: [meaning and example value]
- [nested.field]: [meaning and example value]
- [file field, if any]: [what the file contains]

These fields describe what this integration plans to send; do not reject useful extra
context solely because it is not listed here.

Workflow behavior:
1. [Describe each meaningful step and decision.]
2. [Name any built-in capability, supported connection, supported data source, or
   already-saved custom platform/action that Maia should use.]
3. [For a saved custom action, state when it runs and which workflow data or artifact
   maps to each request field.]

Delivery mode:
[Choose exactly one:]
- Configure a webhook response for synchronous waiting or asynchronous result retrieval.
  Return HTTP [STATUS] with Content-Type [CONTENT TYPE].
  The response body must follow this contract: [EXACT OUTPUT CONTRACT].
- Do not configure a webhook response. Dispatch the workflow immediately and use
  [SAVED PLATFORM — ACTION TITLE] to deliver the result when [CONDITION].

After creating the workflow, deploy its webhook trigger and give me the webhook URL.
```

For both synchronous and polling integrations, define the application response explicitly. For outbound delivery, describe the saved action mapping. A workflow may expose completion status without a configured response, but cannot return application data that way.

## Integrate from trusted server code

Treat webhook and result URLs as capability secrets:

- Keep the webhook URL in server configuration and persist result receipts in the application database behind an application-owned job ID.
- Expose an application-owned endpoint protected by the application's authentication and authorization.
- Validate application-specific input at that endpoint.
- Forward only the required data and files to Maia.
- Never place Maia capability URLs in frontend bundles, rendered HTML, browser responses, logs, traces, analytics or user-configurable URL fields. Browser clients use authenticated application job endpoints.
- Do not automatically retry a disconnected webhook POST; a retry could start the workflow twice.

Use [references/webhook-integration.md](references/webhook-integration.md) for request formats, acknowledgement and SSE semantics, error handling, abort behavior, and a server-proxy example.

## Handoff checklist

Before considering the integration complete, verify:

- The operation and example webhook inputs are clear.
- Native Maia capabilities were considered before custom actions.
- Any required custom action was saved before the workflow prompt was given.
- The response mode matches the application's needs.
- Any application-specific saved response has a precise output contract.
- A polling integration handles pending, error, stopped, expired and temporarily unavailable results; an outbound integration owns its delivery action.
- The deployed webhook URL is stored only on the trusted server.
- HTTP errors, SSE errors, aborts, and premature disconnects are handled without automatic retries.
