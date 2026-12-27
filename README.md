# GoldenHour — privacy-conscious cyber-fraud response prototype

GoldenHour is a React/TypeScript + Express demonstration for organizing synthetic digital-fraud reports into an urgency assessment, evidence list, timeline, response checklist and complaint drafts. Its threat registry is synthetic, and the assessments are heuristic demonstrations, not validated fraud determinations or official reports.

## Run locally

Use Node.js 24 (tested) and npm.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. The default server listens only on loopback. Stop with Ctrl+C. No cloud account, Gemini key, or paid deployment is required. For a production-mode local smoke test, `npm run build`, then set `NODE_ENV=production` and run `npm start`.

## Data flow and privacy boundary

1. **Default:** the browser submits typed or pasted incident text to the GoldenHour server. The deterministic pipeline applies best-effort credential masking and extracts evidence locally on that server. A configured Gemini key alone does not enable external calls.
2. **Screenshots:** previews stay in browser memory. There is no OCR in this version. Transcribe relevant text manually; the API rejects image uploads and empty reports rather than claiming extraction.
3. **Optional external reasoning:** the operator must explicitly set `GOLDENHOUR_ENABLE_EXTERNAL_AI=true` and configure `GEMINI_API_KEY` in an untracked environment file. Each individual request must also explicitly opt in (`useExternalAI: true` as a JSON boolean). The UI resets the opt-in after submission. Demo scenario loads never opt in.
4. The optional provider receives only an allowlisted derived payload: rule category, urgency, loss-detected boolean, fixed rule signal labels and counts of entities. Raw incident text, identifiers, money amounts, images, and generated complaint documents are not included. Even derived signals can convey sensitive context; use synthetic examples only. The optional model suggests a category/urgency in the trace, but cannot rewrite local risk decisions, evidence or complaint drafts.
5. The API returns `processing.externalAiAttempted`, `processing.externalAiUsed` and `processing.screenshotOcr` so callers can distinguish local processing, optional external reasoning, and provider failure. The health endpoint reports whether external AI is available and explicitly reports OCR as unavailable.

**Limitations:** server-local means the server receives text, not that all processing happens in the browser. Credential masking is best effort, not anonymization or a guarantee against personal-data exposure. Do not submit real evidence to this prototype. It is not a production service with authentication, encrypted evidence storage, TLS or retention governance. The optional Gemini model has not been verified against a live provider; tests inject a fake reasoner without any network calls to Gemini. The project does not submit complaints, contact banks, freeze funds, or replace official channels.

## Verification

```sh
npm test
npm run lint
npm run build
```

The HTTP regression suite verifies default-deny behavior with a dummy configured key, literal per-request opt-in, no image forwarding, honest screenshot handling, derived-field-only provider requests, no persisted consent, deterministic authority over risk decisions, and provider failure/invalid-output fallback. Tests use synthetic text and a fake provider.

## Interview takeaway

A configured API key is not consent. I enforced two independent gates for optional third-party processing, minimized the transmitted data to an allowlisted set of rule signals, and kept the rule engine authoritative. I tested the privacy boundary at the HTTP endpoint, including attempts to bypass the opt-in and failures of the optional provider.
