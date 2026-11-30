# Supported capabilities and custom actions

Use this reference to decide whether Maia already covers an operation and, when it does not, to guide the user through custom-action setup.

## Contents

- [Supported connections](#supported-connections)
- [Data sources](#data-sources)
- [When to use a custom action](#when-to-use-a-custom-action)
- [Required two-stage flow](#required-two-stage-flow)
- [Two-stage example: asynchronous callback](#two-stage-example-asynchronous-callback)

## Supported connections

Use this list as a concise overview of Maia's connection capabilities. Actual availability depends on the user's plan, enabled connections, and connected accounts.

- Gmail — Read Emails, Send Email, Draft Email
- Outlook Email — Read Emails, Send Email, Draft Email
- Google Sheets — Read Spreadsheet, Create Spreadsheet, Write to Spreadsheet
- Google Docs — Read Document, Update Document, Create Document
- Notion — Search Notion, Read Page, Query Database, Create Page, Create Database, Update Page, Get Comments, Add Comment
- X (Twitter) — Create Post, Search Posts, Get Home Timeline, Get User Posts, Get Post Details, Get Post Replies, Get Profile Stats
- TikTok — Get Profile, Get Videos, Get Video Details, Upload Video, Upload Photo Post
- Airtable — Search Airtable, List Bases, Get Base Schema, List Records, Get Record, Create Record, Update Record, Get Comments, Add Comment
- Google Drive — Search Files, Search Folders, Create Folder, Read Files
- Google Calendar — Get Events, Create Event, Update Event, Get Availability
- Outlook Calendar — Get Events, Create Event, Update Event, Get Availability
- Google Analytics — Get Account Summaries, Get Property Details, List Google Ads Links, List Property Annotations, Get Custom Dimensions And Metrics, Get Report Metadata, Check Report Compatibility, List Key Events, Run Report, Run Realtime Report, Run Funnel Report

## Data sources

Check these before creating a custom action for research or enrichment. Availability can depend on the user's plan.

- Leads — Search People, Search Companies, Enrich People, Enrich Companies
- Keywords — Keyword Overview, Related Keywords
- YouTube — Search Videos, Get Videos
- Google Trends — Get Interest, Get Related Searches, Get Trending Now
- Reddit — Search Posts, Get Subreddit Posts, Get User Posts, Get Post Details, Get Subreddit Info

## When to use a custom action

Use a custom action only when Maia needs an HTTP operation that is not covered by a built-in capability, supported connection, supported data source, or suitable action the user already saved.

Custom actions may run at any workflow stage. For example, they can:

- Retrieve current data from the user's backend at execution time.
- Create or update database records through the application's API.
- Send generated content to another service.
- Upload files.
- Notify or call a callback endpoint after processing.

Current custom HTTP actions support:

- `GET`, `POST`, `PUT`, and `PATCH`.
- JSON and multipart request bodies.
- Headers, path parameters, query parameters, nested body fields, and file fields.

Reuse an existing custom platform/action when one already fits. Do not create custom actions to duplicate web search, browsing, document generation, image generation, supported native connections, or supported data sources.

## Required two-stage flow

Custom-action setup and workflow setup are separate user interactions. Never collapse them into one prompt.

### Stage 1: set up and save the custom action

Before writing the prompt, obtain or prepare:

- Platform name and purpose.
- Action titles.
- HTTP method and endpoint for each action.
- Authentication header or query placeholders, without asking the user to paste secrets into chat.
- Path, query, header, and body parameters.
- JSON or multipart body format.
- File fields, when relevant.
- Representative success and error responses from the API.

Give the user a copy-paste prompt based on this template:

```text
Please suggest a custom action platform with these details.

Platform
- Name: [PLATFORM NAME]
- Purpose: [WHAT THIS API ENABLES]
- Base URL, if shared by the actions: [BASE URL]
- Authentication: [HEADER OR QUERY NAME] = [SECRET PLACEHOLDER]

Action: [ACTION TITLE]
- Purpose: [WHAT THE ACTION DOES]
- Method and endpoint: [GET|POST|PUT|PATCH] [FULL URL OR PATH]
- Path parameters: [NAME, TYPE, REQUIRED/OPTIONAL, DESCRIPTION — or none]
- Query parameters: [NAME, TYPE, REQUIRED/OPTIONAL, DESCRIPTION — or none]
- Headers: [NON-SECRET HEADER VALUES AND SECRET PLACEHOLDERS]
- Body type: [JSON|MULTIPART|NO BODY]
- Body fields: [NESTED FIELD PATH, TYPE, REQUIRED/OPTIONAL, DESCRIPTION — or none]
- File fields: [FIELD NAME, ALLOWED FILE PURPOSE — or none]
- Expected success response: [STATUS AND REPRESENTATIVE BODY]
- Expected error responses: [REPRESENTATIVE STATUSES AND BODIES]

[Repeat the Action section for each additional action.]

Suggest the platform and actions for my review. Do not build the workflow yet.
```

Then tell the user:

```text
Paste that prompt into Maia. Maia will suggest the custom platform and actions and
present them for review. Open the suggestion, fill any secret placeholders in the
modal, and save it. Tell me when it is saved; I will provide the separate workflow
and webhook prompt only after that confirmation.
```

Stop and wait. A suggestion is not available to workflows until the user reviews and saves it.

### Stage 2: build the workflow and deploy the webhook

Only after the user confirms the action was saved, give a separate prompt based on this template:

```text
Create a workflow named "[WORKFLOW NAME]" with a webhook trigger.

The workflow receives examples of these fields/files:
[INPUT FIELD AND FILE EXAMPLES]

Perform these steps:
1. [WORKFLOW STEP]
2. Use the saved custom action "[PLATFORM NAME] — [ACTION TITLE]" when [TIMING OR
   CONDITION]. Map [WORKFLOW DATA OR ARTIFACT] to [ACTION PARAMETER OR FILE FIELD].
3. [ADDITIONAL STEPS]

Delivery:
[Configure the exact webhook response for synchronous waiting or asynchronous polling,
or identify the saved outbound action that delivers the result. If no response is
configured, result retrieval exposes completion status only.]

Deploy the webhook trigger and give me the webhook URL.
```

Refer to the saved platform and action titles exactly. State when each action runs and which workflow values or artifacts it receives.

## Two-stage example: asynchronous callback

A callback is optional when the application can poll a saved webhook response. For polling, configure a webhook response and use `Prefer: respond-async`; the result URL reads saved data without executing another end monad. Use this two-stage setup when the workflow must actively call an external endpoint.

Suppose the application needs Maia to process an uploaded document and create a record in the application's backend without keeping the caller waiting.

First, prepare an authenticated application endpoint such as `POST https://api.example.com/maia/records`. Then give the user this custom-action setup prompt:

```text
Please suggest a custom platform named "Example App Backend".
Its purpose is to let Maia write processed results to my application API.

Action: Create Processed Record
- Method and endpoint: POST https://api.example.com/maia/records
- Authentication header: Authorization = Bearer <CALLBACK_API_TOKEN>
- Body type: multipart
- Body fields:
  - sourceId: string, required, the source record identifier
  - summary: string, required, Maia's generated summary
  - metadata: object, optional, structured processing metadata
- File fields:
  - outputFile: optional, a file generated by the workflow
- Expected success response: 201 with {"id":"record-id","status":"created"}
- Expected error responses: 400 validation error, 401 authentication error,
  409 duplicate sourceId, or 500 server error

Suggest this platform and action for my review. Do not build the workflow yet.
```

Ask the user to paste it into Maia, fill `<CALLBACK_API_TOKEN>` in the modal, save the suggestion, and confirm that it is saved. Do not provide the next prompt yet.

After the user confirms, provide:

```text
Create a workflow named "Process Uploaded Document" with a webhook trigger.

Expected input examples:
- sourceId: the application's record identifier
- document: the file to process

Extract and summarize the document. Then use the saved action
"Example App Backend — Create Processed Record". Map sourceId from the webhook,
the generated summary, useful structured metadata, and the generated output file.

Do not configure a webhook response; this is fire-and-forget delivery.
Deploy the webhook trigger and give me the webhook URL.
```

The public Maia webhook can now acknowledge dispatch immediately. The saved custom action owns authenticated result delivery after processing.
