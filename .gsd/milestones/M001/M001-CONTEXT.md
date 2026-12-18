# M001: Aranya 2.0 — Cohesive Knowledge, Study Mastery, Agentic Synthesis & Execution Hubs

## Project Description

Aranya 2.0 streamlines and unifies Aranya's knowledge, deliberate-practice, and synthesis surfaces while adding two missing operational pillars: **Projects & Ventures (`Karma`)** and **Journal & Weekly Review (`Smriti`)**. It eliminates UI duplication across Notes and Notebook & Chat, elevates Study & Wisdom into a cloud-synced SM-2 spaced-repetition and active-recall mastery hub, turns Workspace Chat into an agentic copilot grounded in personal notes and reflections with 1-click action cards, and connects daily reflections and venture deliverables into one calm operating loop.

## Why This Milestone

Daily academic, venture, and personal reflection workflows currently hit unnecessary friction and fragmentation:
- **Notes** carries heavy chrome—including an oversized Active Recall banner above non-academic notes and an `'Operating Principles'` category that duplicates Viveka Life Lessons—while lacking direct links to specific syllabus modules or active ventures.
- **Study & Wisdom** tracks courses and lessons, yet cannot launch Active Recall sessions, edit syllabus modules or Life Lessons after creation, act on Canvas deadlines, or sync SM-2 flashcard progress across devices (currently trapped in browser `localStorage` and overwritten on regeneration).
- **Notebook & Chat** squeezes reading and Studio outputs into a narrow three-column split beneath a redundant `SutraSynthesisLoom` banner, lacks clickable inline citation previews or direct PDF drops into notebooks, and restricts Workspace Chat to passive text advice that cannot search notes or propose structured workspace actions.
- **Evening Sandhya reflections** vanish into daily records with no journal or weekly review surface, and **multi-step ventures/projects** sit awkwardly between 90-day strategic goals and flat daily tasks.

## User-Visible Outcome

- In **Notes**, the user opens a calm writing workspace free of the oversized Active Recall banner, migrates legacy `'Operating Principles'` notes into Viveka Life Lessons in one click without losing long-form prose, binds lecture notes directly to course modules, binds work/meeting notes to active projects, and launches a study session from a compact toolbar action on academic notes.
- In **Study & Wisdom**, the user sees due SM-2 flashcards and recent active-recall scores inside each course, launches multi-note or module-scoped Active Recall sessions (Flashcards, Mock Exam, Blurting, Feynman, Memory Map) that sync to Firestore across devices, edits/reorders/dates syllabus modules, promotes Canvas deadlines to tasks or Sankalpas in one click, edits Life Lessons up to 15,000 characters, and distills insights directly from daily reflections or notes.
- In **Notebook & Chat**, the user reads and interrogates sources in a full-height two-pane workspace with an on-demand collapsible Studio Drawer, drops PDFs/DOCX files directly into a notebook, clicks inline `[Source: Title]` pills to preview cited passages, exports generated flashcards straight into their course's cloud SM-2 deck, renames threads/notebooks, deletes individual artifacts/messages, and executes Gemini-proposed Tasks, Focus Blocks, Notes, and Life Lessons via 1-click confirmation cards grounded in searched workspace knowledge.
- In **Projects (`Karma`)**, the user manages active ventures, consulting, and research builds—checking off deliverables, triaging project-scoped tasks, opening linked meeting/spec notes, and running Project Focus Blocks whose logged effort automatically rolls up into linked 90-day Planning goals.
- In **Journal (`Smriti`)**, the user reviews a 28-day pillar habit consistency matrix, searches and backfills daily Sandhya reflections and gratitude entries, generates a Gemini weekly review synthesis from the week's logs and focus blocks, distills lessons to Viveka, and seeds next week's priorities into tasks in one click.

## Completion Class

**Integration & Operational.** Unit tests and static builds are necessary but insufficient: completion requires deploying updated zero-trust Firestore Security Rules to the named database (`ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a`), verifying real Firestore client subscriptions/writes without permission errors, and verifying SSE tool-calling interactions between the React client and Express Gemini backend.

## Final Integrated Acceptance

1. **Live Cloud SRS & Migration Loop:** Existing browser `localStorage` SM-2 flashcards auto-import into Firestore `studyDecks`; grading cards from Study & Wisdom or exporting flashcards from a Notebook persists across hard refreshes without wiping SM-2 intervals; legacy `'Operating Principles'` notes migrate cleanly to Viveka (`<= 15k` deleted, `> 15k` re-filed to `'Essays & Drafts'` with linked lesson).
2. **Interactive Grounded Notebook & Agentic Chat Loop:** Dropping a PDF into a Notebook grounds a cited answer whose `[Source: Title]` pill opens the source passage preview; asking Workspace Chat a question referencing personal notes/projects triggers `search_workspace_knowledge` and renders 1-click `Apply` action cards that create real Firestore tasks, focus blocks, notes, or life lessons.
3. **Karma & Smriti End-to-End Loop:** Completing an Ekagrata Focus Block started from a Karma Project increments both the Project's logged minutes and its linked 90-day Goal's completed blocks; running Guided Weekly Review in Smriti synthesizes the week's `DailyLog` entries and seeds next week's tasks into Planning/Today.

## Architectural Decisions

### Named Firestore Database Rules Deployment in `S01`
Deploy the updated zero-trust Firestore Security Rules targeting named database `ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a` via Firebase CLI configuration during the initial `HITL` slice (`S01`), covering `studyDecks`, `projects`, `weeklyReviews`, `LESSON_INSIGHT_MAX = 15000`, and cross-entity link fields.
- **Rationale:** Avoids `PERMISSION_DENIED` errors on live client subscriptions, prevents cramming growing decks/projects into 1 MiB parent docs, and allows slices `S02`–`S10` to execute `AFK` without repeated rules-deployment prompts.
- **Alternatives Considered:** Rules-locked compatibility mode stuffing new entities into existing map arrays; BFF persistence via `firebase-admin` (rejected due to extra IAM requirements on Starter Tier / local ADC).

### Standalone `Karma` Projects Workspace with Optional 90-Day Goal Rollup
Introduce `Projects` (`Karma`) as a dedicated top-level navigation section for concrete deliverables, scoped tasks, and `Ventures & Work` / `Meetings` notes, with an optional `linkedGoalId` pointing to a 90-day `Planning` goal.
- **Rationale:** Keeps strategic quarterly rhythm (`Drishti`) distinct from day-to-day venture/project execution (`Karma`) while ensuring deep-work blocks on a project automatically credit quarterly goal effort.
- **Alternatives Considered:** Embedding Projects as a fourth tab inside Planning; keeping Project focus hours completely disconnected from 90-day Goals.

### Course-Scoped Cloud SM-2 `StudyDeck` with Append/Deduplicate Updates
Maintain one canonical cloud `StudyDeck` per Course (tagging individual cards with `moduleId` and `noteId`, and falling back to standalone note decks only for unlinked notes), appending and deduplicating cards when generating with Gemini or exporting from Notebooks.
- **Rationale:** Gives each course a single unified daily due-card queue filterable by module or note, and eliminates the current bug where regenerating Gemini cards overwrites existing SM-2 repetition intervals.
- **Alternatives Considered:** Separate deck document per Note plus separate deck per Notebook; separate deck document per Syllabus Module.

### Client Knowledge Digest + In-Memory Tool Search + 1-Click Action Cards for Agentic Chat
When workspace context is enabled, send a bounded client-side Workspace Knowledge Digest with chat turns so Express runs `search_workspace_knowledge` in memory during the Gemini Interaction loop, and emit `propose_workspace_actions` over SSE to render 1-click UI confirmation cards.
- **Rationale:** Preserves Aranya's stateless JWT backend architecture (`verifyIdToken` with zero Firestore IAM dependencies) while ensuring no AI hallucination mutates tasks, schedules, or lessons without explicit user confirmation.
- **Alternatives Considered:** Server-side `firebase-admin/firestore` reads; auto-executing mutations during streaming with undo toasts.

### 15k `LifeLesson` Capacity & Non-Truncating `'Operating Principles'` Migration
Increase `LESSON_INSIGHT_MAX` from 3,000 to 15,000 characters; during 1-click `'Operating Principles'` migration, delete migrated originals `<= 15,000` characters and re-file `> 15,000` character notes under `'Essays & Drafts'` alongside a linked `LifeLesson` summary.
- **Rationale:** Accommodates richer operating principles in Viveka without losing a single character of multi-page essays or breaking Firestore validation limits.
- **Alternatives Considered:** Keeping the 3,000-char cap; re-filing all migrated notes regardless of length (leaves clutter in Notes).

## Error Handling Strategy

- **Firestore Security & Quota Guards:** Enforce client-side length/count clamping synchronized verbatim with `LIMITS` and Firestore rules before writes (`15,000` char lesson insights, `120` cards per study deck, `24,000` char per notebook custom source so 25 sources + messages/artifacts stay well under Firestore's 1 MiB document ceiling). Surface actionable toast errors via `handleFirestoreError`.
- **Idempotent Migrations:** Wrap `'Operating Principles'` migration in chunked Firestore `writeBatch` commits (`<= 200` operations per batch) so partial network failures never lose data; keep `localStorage` SRS backups marked migrated rather than destructively wiped until the Firestore write resolves.
- **SSE & Gemini Resilience:** Honor `AbortController` cancellation on chat/notebook streams; gracefully degrade when `GEMINI_API_KEY` is unconfigured (`503` banner/toast) while keeping deterministic SM-2 review, manual Weekly Review, and file text/DOCX/unpdf extraction functional offline from Gemini.

## Risks and Unknowns

- **Live Named-DB Rules Deployment (`High` — retired in `S01`):** Deploying `firestore.rules` to named database `ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a` requires authenticated Firebase CLI / project access during `S01`.
- **Firestore 1 MiB Document Ceiling on Heavy Notebooks (`Medium` — retired in `S05`):** Direct PDF uploads into a Notebook must bound extracted inline source text and optionally back Course Notebook uploads with `NoteItem` documents so 25 sources never overflow `NotebookItem`.
- **Multi-Tool Gemini Interaction Streaming (`High` — retired in `S06`):** Combining `generate_image`, `search_workspace_knowledge`, and `propose_workspace_actions` inside `ai.interactions.create` streaming must handle multi-tool turns cleanly without dropping text deltas or action payloads.

## Existing Codebase / Prior Art

- **Firestore Client Data Layer:** Real-time owner-scoped subscriptions, batch helpers, and `LIMITS` constants manage `tasks`, `focusBlocks`, `goals`, `courses`, `lifeLessons`, `notes`, `notebooks`, `aiChats`, and `dailyLogs`.
- **Zero-Trust Firestore Rules:** Strict `hasOnly` key whitelists and `affectedKeys().hasOnly(...)` update guards protect all subcollections under `users/{userId}` and must be authored through the `firestore-rules-author` specialist subagent.
- **Active Recall Engine & Studios:** Deterministic SM-2 scheduler plus five active-recall studios (Blurting, Practice Exam, Spaced Flashcards, Feynman, Concept Map) already exist and currently launch only from Notes.
- **Course–Notebook Auto-Sync:** Reconciler keeps notes denoted to a course synchronized with that course's grounded Gemini Notebook sources.
- **Gemini Interactions Visual Streamer:** Express SSE router and Interactions API loop already execute `generate_image` function calls mid-stream and persist generated visuals to disk.
- **Google OAuth BFF Invariant:** All Google-authenticated Express endpoints extract tokens exclusively via `extractGoogleAccessToken` (`X-Aranya-Google-Token`) because Cloud Run GFE strips `X-Google-*` headers.

## Relevant Requirements

- **REQ-01 (Neti Neti De-cluttering):** Remove duplicate Active Recall banner from Notes, remove `SutraSynthesisLoom` and cramped 3-column split from Notebook & Chat, and consolidate `'Operating Principles'` into Viveka.
- **REQ-02 (Study & Wisdom 2.0):** Cloud-synced Course SM-2 decks, due-card queue, session mastery history, multi-note/module Active Recall launcher, editable/reorderable syllabus modules, actionable Canvas deadlines, and editable 15k Life Lessons with distillation.
- **REQ-03 (Notebook & Chat 2.0):** Full-height 2-pane workspace with collapsible Studio Drawer, clickable `[Source]` citation previews, direct PDF/DOCX drop, 1-click SRS export, thread/artifact rename & delete, and Agentic Workspace Chat with workspace search + 1-click action cards.
- **REQ-04 (`Karma` Projects & Ventures Hub):** Dedicated workspace linking project deliverables, scoped tasks, `Ventures & Work` / `Meetings` notes, and Ekagrata focus blocks with 90-day Goal rollup.
- **REQ-05 (`Smriti` Journal & Weekly Review):** 28-day habit rhythm matrix, searchable/editable `DailyLog` Sandhya chronicle, Viveka distillation, and Gemini-assisted Guided Weekly Review seeding next week's tasks.

## Scope

### In Scope
- Firestore rules & `firebase.json` setup for `ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a`.
- Notes banner cleanup, `'Operating Principles'` → Viveka migration, and Course Module / Karma Project note linking.
- Cloud-synced SM-2 `studyDecks`, Course Study Hub, editable syllabus modules, actionable Canvas deadlines, and editable 15k Viveka Life Lessons.
- Notebook & Chat layout redesign, collapsible Studio Drawer, clickable `[Source]` previews, direct file drop, SRS push, rename/delete controls, and Agentic Chat (`search_workspace_knowledge` + `propose_workspace_actions`).
- New `Projects` (`Karma`) and `Journal` (`Smriti`) sidebar sections and views.

### Out of Scope / Non-Goals
- Full PKM graph view, `[[wikilinks]]` backlink engine, or freeform `#tag` taxonomy in Notes (explicitly skipped to keep Notes calm and structured).
- Standalone Reading/Bookmark Capture Inbox (`Svadhyaya`) or standalone Analytics dashboard (`Tapas`) beyond Course mastery stats and Smriti's 28-day habit matrix.
- Autonomous background mutations by Gemini Chat without user confirmation.

## Technical Constraints

- **Google Header Invariant:** Never introduce `X-Google-*` headers; preserve `X-Aranya-Google-Token`.
- **Lockfile Hygiene:** Flag any `package.json` / `package-lock.json` vs. `bun.lock` drift if dependencies change (zero new npm packages expected for M001).
- **Firestore Security Rules Authoring:** Mandatory delegation to `firestore-rules-author` for all `firestore.rules` modifications.
- **Stateless Express Auth:** Backend routes authenticate via `requireFirebaseAuth` (`verifyIdToken`) without requiring `firebase-admin/firestore` IAM permissions.

## Integration Points

- **Firebase / Cloud Firestore:** Named database `ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a` (`gen-lang-client-0862540793`) for real-time client state and security rules enforcement.
- **Google Gemini API (`@google/genai`):** `gemini-4-hydrogen` for streaming chat, grounded notebook Q&A, tool calling, PDF OCR fallback, study generation/grading, and weekly journal synthesis; `gemini-nano-banana-2.1` for visual diagrams.
- **Canvas LMS & Google Drive / Tasks / Calendar BFF:** Existing normalized feed supplies Canvas courses/deadlines and Google Drive imports/exports.

## Testing Requirements

- **Type & Build Verification:** `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`) must pass cleanly on every slice.
- **Unit & Route Tests:** Node test runner via `npx tsx --test` covering:
  - `localStorage` → cloud `StudyDeck` migration & non-destructive card append/deduplication.
  - `'Operating Principles'` → `LifeLesson` (`<= 15k` delete vs. `> 15k` re-file) migration logic.
  - `[Source: <Title>]` citation token parsing and passage matching.
  - Agentic Chat `search_workspace_knowledge` digest ranking and `propose_workspace_actions` SSE event framing.
- **Auth Test Invariant:** Run `server/googleAuth.test.ts` outside the sandbox (since it binds `127.0.0.1`) or explicitly report its status before completion claims.

## Acceptance Criteria

- **S01:** Updated `firestore.rules` deployed to named DB; `Study & Wisdom` displays Course Study Hub with due SM-2 count and launches 5-method multi-note study sessions persisted to `studyDecks`; legacy `localStorage` decks auto-import; Notes Active Recall top banner removed.
- **S02:** `'Operating Principles'` removed from new-note tabs; 1-click migration moves `<= 15k` notes to Viveka (deleting originals) and re-files `> 15k` notes to `'Essays & Drafts'` with linked lessons; Viveka supports inline editing up to 15,000 chars and distilling from reflections/notes.
- **S03:** Syllabus modules support inline title/date edit, reordering, deletion, note binding, and module-scoped study launch; Canvas deadlines offer 1-click task promotion, Sankalpa pinning, and external link opening.
- **S04:** `SutraSynthesisLoom` deleted; `Notebook & Chat` renders a full-height `3 / 9` workspace with collapsible Studio Drawer, inline thread/notebook rename, and single-message / single-artifact deletion.
- **S05:** Inline `[Source: Title]` citations render as clickable pills opening passage previews; `.pdf`/`.docx`/`.md`/`.txt` files drop directly into Notebook Sources; flashcard artifacts push to cloud `studyDecks` in one click.
- **S06:** Workspace Chat executes `search_workspace_knowledge` over the client Knowledge Digest and emits `propose_workspace_actions` rendered as 1-click `Apply` / `Apply All` confirmation cards writing to Firestore.
- **S07:** `Projects` (`Karma`) view ships in sidebar with status/pillar filters, editable deliverables, scoped tasks, linked `Ventures & Work` / `Meetings` notes, and Project Focus Blocks rolling up to linked 90-day Goals.
- **S08:** `Journal` (`Smriti`) view ships in sidebar with 28-day pillar habit matrix, searchable/backfillable `DailyLog` Sandhya timeline, and 1-click distillation to Viveka.
- **S09:** `Smriti` Guided Weekly Review (`Saptaha Manana`) persists `weeklyReviews`, synthesizes the week's logs/focus blocks via Gemini, and seeds next week's tasks in one click.
- **S10:** Agentic Chat indexes and proposes actions targeting `Karma` Projects and `Smriti` reflections; all cross-view deep links, builds, and test suites pass end-to-end.

## Open Questions

- None — all cross-cutting architectural and UX decisions were resolved during the `grill-me` review.
