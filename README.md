# Multi-Document Workbench

Upload several documents (PDF, TXT, CSV), write an instruction, and get a structured comparison: a summary, a side-by-side table, discrepancies with their source documents, and missing information.

The AI never compares raw documents. It first extracts facts from each document separately, then compares only those facts. Every fact can therefore be traced back to one document.

## Setup

You need Node.js 22 or newer.

```bash
git clone https://github.com/sachin-11/multi-doc-workbench-v2.git
cd multi-doc-workbench-v2
```

Terminal 1, backend on http://localhost:3000:

```bash
cd backend
npm ci
cp .env.example .env
npm run dev
```

Terminal 2, frontend on http://localhost:5173:

```bash
cd frontend
npm ci
npm run dev
```

The default `LLM_PROVIDER=mock` needs no API key. To use Claude, edit `backend/.env` and restart the backend:

| Variable | Purpose |
|---|---|
| `PORT` | Backend port, default `3000`. If you change it, start the frontend with `BACKEND_URL=http://localhost:<port>`. |
| `LLM_PROVIDER` | `mock` (offline, deterministic) or `anthropic` |
| `ANTHROPIC_API_KEY` | Required for `anthropic` |
| `ANTHROPIC_WORKSPACE_ID` | Only if the API key is not scoped to a workspace |

### Try it with the samples

Upload the three files in `samples/`, choose the example "Find contradictions between the documents and explain each one." and click **Analyze**. The files are fictional and contain planted differences:

| | `application_form.txt` | `bank_statement.csv` | `licence.pdf` |
|---|---|---|---|
| Name | Rahul Mehta | Rahul **Mehtaa** | Rahul Mehta |
| Address | Indore | **Bhopal** | Indore |
| Licence number | MP-TRD-2021-45**87** | not stated | MP-TRD-2021-45**78** |
| Revenue | Rs 50 lakh | not stated | not stated |

### Tests

Run `npm test` and `npm run typecheck` in `backend/` and in `frontend/`. Tests use the mock LLM, so they need no key or network.

## Architecture

```text
 Browser: React + TypeScript (Vite)
    |
    |  /api/*  (proxied by Vite in development)
    v
 Express API (TypeScript) --- zod validation, central error middleware
    |
    |-- POST /api/documents --> multer --> pipeline/ (pdf | txt | csv parser)
    |                             |            |
    |                             v            v
    |                      data/uploads/    SQLite: documents
    |                      (random names)
    |
    |-- GET  /api/documents --> SQLite: documents
    |
    '-- POST /api/analyze ----> pipeline/chunk --> ai/ (two passes)
                                                    |        |
                                                    v        v
                                             LlmClient    SQLite: analyses
                                             |-- AnthropicClient --> Claude API
                                             '-- MockClient (offline)
```

| Endpoint | Request | Response |
|---|---|---|
| `POST /api/documents` | Multipart, field `files` | `ids`, plus the status or error of each document |
| `GET /api/documents` | | All documents, without their text |
| `POST /api/analyze` | `{ documentIds, instruction }` | The saved analysis |

Errors always look like `{ "error": { "code", "message", "details" } }`.

## Pipeline flow

1. **Upload.** Extension, MIME type, size and count are checked. If any file breaks a rule, the whole request is rejected and nothing is kept.
2. **Parse.** Each type has a parser behind one interface, `parse(filePath) -> { text, pages? }`. CSV rows become `column: value` lines. An unreadable or empty file is saved with `status = 'failed'` and a readable error.
3. **Chunk.** Text over 20,000 characters is split into chunks that each carry the document id. Nothing is dropped.
4. **Pass 1, extract.** One LLM call per document returns `{ docId, facts: [{ field, value, quote }] }`.
5. **Pass 2, compare.** One call receives the facts, file names and instruction, never the document text. It returns `summary`, `comparisonTable`, `discrepancies` and `missingInformation`. Each discrepancy is marked `fact` or `interpretation`.
6. **Validate.** Both replies are checked with zod, including that every `docId` belongs to this request. An invalid reply is retried once with the validation error, then returned as a clear 502.
7. **Save.** The result and the extracted facts are stored in `analyses`.

## Assumptions

- There is one trusted user on a local machine, so all documents are visible to whoever can open the app.
- Documents contain selectable text, and each CSV has a header row.
- The 20,000-character cap applies to each chunk, not to the document. Longer text is split rather than cut off.
- The instruction is also sent in pass 1, so that extraction focuses on what the user asked about.
- One analysis covers at most 20 documents and 600,000 characters. Larger requests are rejected.

## What is done

- Multi-file upload with a status or error per file
- PDF, TXT and CSV parsing with failure handling
- Two-pass analysis with schema validation and one retry
- Claude and offline mock providers behind one interface
- Results page with "Extracted fact" and "AI interpretation" badges, and copy as Markdown
- Sample documents, and automated tests for uploads, parsers, chunking, validation, retry and analysis

## Known limitations

- **Quotes are not verified.** The model is told to copy them exactly, but the code does not check them against the document.
- **At most 50 facts are requested per document,** so a large CSV is not compared row by row.
- **Scanned PDFs fail,** because there is no OCR.
- **Requests are synchronous.** Parsing and analysis run inside the HTTP request, and there is no progress or cancel.
- **There is no delete or history.** Files and analyses stay in `backend/data/` until removed by hand, and past analyses have no endpoint or screen.
- **The mock provider only understands `field: value` lines** and compares them literally.
- **UI coverage is light.** Frontend tests cover file checks and Markdown output, not the components.

## Security considerations

In place:

- **File checks:** only `.pdf`, `.txt` and `.csv` with a matching MIME type, at most 5 files of 5 MB each. The browser supplies the MIME type, so the parsers also reject files without a PDF signature and text files with binary content.
- **Random filenames:** uploads are stored as `<uuid>.<type>` in `backend/data/uploads/`. The client's filename is never used as a path, and no route serves the folder.
- **No raw text in logs:** the app does not log document text, extracted facts or LLM replies. Validation errors are logged without the rejected content.
- **Keys in the environment:** the API key is read from `backend/.env`, which git ignores, and is never sent to the browser.
- **Prompt injection:** prompts tell the model to treat documents as data, and the model has no tools. This lowers the risk but does not remove it, so check important results against the documents.
- **Other:** request bodies are validated, SQL statements are parameterised, and unexpected errors return a generic message.

Not in place: authentication, rate limiting, malware scanning and encryption at rest. Do not expose this version to the internet.

With `LLM_PROVIDER=anthropic`, document text is sent to the Claude API. The model used, `claude-opus-5-6`, requires 30-day data retention. Check that this is acceptable before uploading real personal or financial data.

## How to productionise

| Area | Now | Production |
|---|---|---|
| File storage | Local disk | S3 with a private bucket, encryption, expiry rules and pre-signed uploads |
| Database | SQLite | Postgres with migrations and an owner on every row |
| Parsing and analysis | Inside the request | A queue (such as SQS or BullMQ) with workers, a `processing` status, and retries. Parsers run in isolated workers with time and memory limits. |
| Scanned PDFs | Marked as failed | OCR (such as Textract or Tesseract) when a PDF has no text |
| Access | None | Login, with every query limited to the user's own documents |
| Abuse and cost | Size limits only | Rate limits per user, spending caps and malware scanning |
| Observability | Console output | Tracing per request and LLM call (latency, tokens, retries), without document text |
| AI quality | Manual checks | Verified quotes, and a labelled evaluation set run on every prompt or model change |

## AI tools used

- **In the product:** Claude Opus 5.6 (`claude-opus-5-6`) through the official Anthropic TypeScript SDK, for extraction and comparison.
- **In development:** Claude Code, running Claude Opus 5.6, wrote the code, tests, sample files and this README from step-by-step prompts by the author. It also ran the tests, a browser check of the UI and trial analyses against the live API. Commits it helped with carry a `Co-Authored-By` line.
