# M001: Aranya 2.0 — Cohesive Knowledge, Study Mastery, Agentic Synthesis & Execution Hubs

## Vision

Transform Aranya from six loosely connected views into a cohesive eight-pillar personal operating system where Notes stay calm, Study & Wisdom owns cloud-synced spaced repetition and course mastery, Notebook & Chat pairs spacious source-cited reading with an agentic workspace copilot, Karma drives multi-step venture/project execution, and Smriti turns daily reflections into weekly clarity.

## Success Criteria

1. Zero `PERMISSION_DENIED` errors against live named Firestore database `ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a` across `studyDecks`, `projects`, `weeklyReviews`, and updated `notes`/`lifeLessons`/`tasks`/`focusBlocks` schemas.
2. SM-2 flashcard schedules and active-recall scores persist across refreshes/devices in Firestore `studyDecks` (auto-migrating prior `localStorage` cards and appending rather than overwriting on regeneration).
3. Legacy `'Operating Principles'` notes migrate in one click into editable 15,000-char Viveka Life Lessons with zero truncation of `> 15,000` char essays.
4. `Notebook & Chat` replaces `SutraSynthesisLoom` and the 3-column squeeze with a full-height workspace, clickable `[Source]` previews, direct PDF/DOCX drops, 1-click SRS export, and Agentic Chat confirmation cards grounded in searched workspace knowledge.
5. `Karma` (`Projects`) and `Smriti` (`Journal & Weekly Review`) ship in primary navigation with full cross-linking to Focus Blocks, 90-day Goals, Notes, Tasks, and Viveka.

## Key Risks

- **Named Firestore DB Rules Sync (`high`):** Client SDK writes to new subcollections/fields will fail immediately if `firestore.rules` is not deployed to `ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a`. *Mitigation:* Retire upfront in `S01` (`HITL`) by adding `firebase.json`, authoring the complete M001 zero-trust ruleset via `firestore-rules-author`, and deploying/verifying live before `S02`–`S10` run `AFK`.
- **Multi-Tool SSE Interaction Loop (`high`):** Interleaving `generate_image`, `search_workspace_knowledge`, and `propose_workspace_actions` inside `ai.interactions.create` streaming can drop text deltas or leave dangling tool calls if turn resumption isn't deterministic. *Mitigation:* Retire in `S06` with unit-tested tool-loop state handling in `server/geminiVisuals.ts`.
- **Notebook 1 MiB Document Ceiling (`medium`):** Twenty-five inline PDF extracts inside a single `NotebookItem` doc could exceed Firestore's 1 MiB limit. *Mitigation:* Enforce a 24,000-char per-source inline budget (and optional Course Note backing) in `S05`.

## Proof Strategy

- **Live Rules & SRS Proof (`S01`):** Deploy `firestore.rules` to `ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a` and verify live Course Study Deck creation, `localStorage` migration, and SM-2 card grading across page reloads.
- **Agentic Tool Loop Proof (`S06`):** Unit-test multi-tool SSE framing (`search_workspace_knowledge` + `propose_workspace_actions`) and verify 1-click `Apply` persists real Firestore records.
- **Cross-Runtime Assembly Proof (`S10`):** Exercise end-to-end flows spanning Express Gemini tools, Firestore subscriptions, Focus Timer rollup into Karma Projects + Drishti Goals, and Smriti Weekly Review task seeding, backed by full `tsc`, `vite build`, and sandboxed + unsandboxed test suites.

## Verification Classes

- **Contract:** `npm run lint` (`tsc --noEmit`), `npm run build`, and deterministic unit suites (`npx tsx --test src/lib/*.test.ts server/pdfExtract.test.ts server/geminiVisuals.test.ts`).
- **Integration:** Unsandboxed `npx tsx --test server/googleAuth.test.ts` (loopback HTTP auth header verification) and Express SSE tool-call tests.
- **Operational:** Live Firebase CLI rules deployment to `gen-lang-client-0862540793` (`ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a`) in `S01` (`HITL`).

## Slices

- [ ] **S01: Cloud-Synced Course SRS Decks, Rules Deploy & Notes Banner Cleanup** `risk:high` `depends:[]`
  > After this: Updated `firestore.rules` are live on `ai-studio-88ad5179-...`, the user can launch a multi-note Course Study Session from `Study & Wisdom` with cloud-persisted SM-2 flashcards (auto-importing any `localStorage` decks), and `Notes` opens without the oversized Active Recall banner.
- [ ] **S02: Operating Principles Migration & Editable 15k Viveka Life Lessons** `risk:medium` `depends:[S01]`
  > After this: User can migrate existing `'Operating Principles'` notes to Viveka in one click (`<= 15k` deleted, `> 15k` re-filed to `'Essays & Drafts'` with linked summary), edit any Life Lesson up to 15,000 chars with source attribution, and distill reflections or notes into Viveka.
- [ ] **S03: Actionable Course Syllabus Modules & Canvas Deadlines** `risk:low` `depends:[S01]`
  > After this: User can edit, date, and reorder syllabus modules, link lecture notes to a specific module to launch a module-scoped study session, and promote synced Canvas deadlines to Tasks or Sankalpas in one click.
- [ ] **S04: Spacious Notebook Workspace, Collapsible Studio Drawer & Thread Hygiene** `risk:low` `depends:[]`
  > After this: User reads and chats in a full-height 2-pane `Notebook & Chat` layout (with `SutraSynthesisLoom` removed), toggles a slide-over Studio Drawer on demand, and can rename notebooks/threads or delete individual artifacts and messages.
- [ ] **S05: Interactive `[Source]` Citations, Direct Notebook File Drop & 1-Click SRS Push** `risk:medium` `depends:[S01,S04]`
  > After this: User can drop a PDF/DOCX directly into a Notebook, click any inline `[Source: Title]` pill to preview the cited passage (or open the full note), and push generated Notebook flashcards straight into their Course's cloud SM-2 `StudyDeck`.
- [ ] **S06: Agentic Workspace Chat — Knowledge Search & 1-Click Action Cards** `risk:high` `depends:[S04]`
  > After this: User can ask Workspace Chat questions grounded in their Notes and Life Lessons via `search_workspace_knowledge`, and execute Gemini-proposed Tasks, Ekagrata Focus Blocks, Notes, or Life Lessons via 1-click confirmation cards.
- [ ] **S07: Karma — Projects & Ventures Execution Hub** `risk:medium` `depends:[S01]`
  > After this: User can open `Projects` (`Karma`) in the sidebar, manage deliverables and project-scoped tasks, link `Ventures & Work` / `Meetings` notes, and complete a Project Focus Block that logs hours to both the Project and its linked 90-day Goal.
- [ ] **S08: Smriti — Daily Chronicle & 28-Day Pillar Habit Matrix** `risk:low` `depends:[S02]`
  > After this: User can open `Journal` (`Smriti`) in the sidebar to view a 28-day pillar habit consistency matrix, search or backfill past `DailyLog` Sandhya reflections and gratitude entries, and distill any reflection into Viveka in one click.
- [ ] **S09: Smriti — Guided Weekly Review & Gemini Synthesis** `risk:medium` `depends:[S01,S08]`
  > After this: User can complete a structured Weekly Review (`Saptaha Manana`) in `Journal`, generate a Gemini weekly synthesis from that week's reflections, tasks, and focus blocks, and seed next week's top priorities as tasks in one click.
- [ ] **S10: Cross-Runtime Integration & Full Verification Pass** `risk:low` `depends:[S03,S05,S06,S07,S09]`
  > After this: Agentic Chat searches and proposes actions targeting `Karma` Projects and `Smriti` Journal logs, cross-view deep links navigate cleanly across all 8 sidebar sections, and `npm run lint`, `npm run build`, and all unit + auth test suites pass.

## Definition of Done

- All 10 vertical slices (`S01`–`S10`) are implemented and verified against their demo lines.
- `firestore.rules` (authored via `firestore-rules-author`) and `firebase-blueprint.json` match `src/types/aranya.ts` `LIMITS` verbatim and are deployed to `ai-studio-88ad5179-e576-4dbf-a6c0-cc34269d1a8a`.
- `npm run lint`, `npm run build`, sandboxed unit tests, and unsandboxed `server/googleAuth.test.ts` pass with zero regressions.
- `git status` is clean of stray untracked artifacts and any lockfile drift is explicitly checked.

## Requirement Coverage

- **REQ-01 (Neti Neti De-cluttering):** Covered by `S01` (Notes banner removal), `S02` (`'Operating Principles'` consolidation), and `S04` (`SutraSynthesisLoom` & 3-column squeeze removal).
- **REQ-02 (Study & Wisdom 2.0):** Covered by `S01` (Cloud Course SRS Hub), `S02` (Editable 15k Viveka & distillation), and `S03` (Actionable modules & Canvas deadlines).
- **REQ-03 (Notebook & Chat 2.0):** Covered by `S04` (Spacious layout, Studio Drawer & hygiene), `S05` (Interactive citations, file drop & SRS push), and `S06` (Agentic Chat search & action cards).
- **REQ-04 (`Karma` Projects Hub):** Covered by `S07` and integrated into Agentic Chat in `S10`.
- **REQ-05 (`Smriti` Journal & Weekly Review):** Covered by `S08` (Chronicle & 28-day Habit Matrix), `S09` (Guided Weekly Review & Gemini synthesis), and integrated into Agentic Chat in `S10`.

## Horizontal Checklist

- [ ] Zero-trust Firestore rules parity (`firestore.rules`, `firebase-blueprint.json`, `LIMITS` in `src/types/aranya.ts`).
- [ ] Preserves `X-Aranya-Google-Token` invariant (`extractGoogleAccessToken(req)`) on any Google-authenticated backend route.
- [ ] Warm editorial Aranya design tokens (`#F7F4EC` / `#FFFDF9`, `#2D4A3E`, `#A84B2F`, `ARANYA_SPRING`, `showDevanagari` toggle honored).
- [ ] Keyboard accessibility and clean mobile/responsive stacking across new drawers, modals, and 2-pane views.

## Boundary Map

- **`S01 → S02, S03, S05, S07, S09`**
  - *Produces:* `firebase.json` + deployed M001 `firestore.rules` (`studyDecks`, `projects`, `weeklyReviews`, `LESSON_INSIGHT_MAX = 15000`, `linkedModuleId`, `linkedProjectId`, `projectId`); `StudyDeckItem` / `SrsCardItem` types; `subscribeStudyDecks`, `upsertStudyDeck`, `appendCardsToStudyDeck`, `recordStudyAttempt` in `src/lib/firestore.ts`; `CourseStudyHubPanel` and multi-source `ActiveRecallSessionModal`.
  - *Consumes:* Existing `courses`, `notes`, and `activeRecallEngine.ts` SM-2 scheduler.
- **`S02 → S08`**
  - *Produces:* `updateLifeLesson`, `migrateOperatingPrinciplesToLessons`, 15,000-char `LifeLesson` capacity, `sourceKind` attribution, and reusable Viveka distillation flow.
  - *Consumes:* Deployed `lifeLessons` rules from `S01`.
- **`S04 → S05, S06`**
  - *Produces:* Refactored 2-pane `NotebookChatView.tsx` with collapsible Studio Drawer, `renameNotebook`, `renameAiChat`, and per-message / per-artifact delete handlers (with `SutraSynthesisLoom.tsx` removed).
  - *Consumes:* Existing `notebooks` and `aiChats` Firestore subscriptions.
- **`S01 + S04 → S05`**
  - *Produces:* `NotebookCitationPreviewModal.tsx`, `[Source: <Title>]` interactive citation parser, direct Notebook file drop (`<= 24,000` chars per custom source), and 1-click export from `NotebookArtifact` (`flashcards`) into `appendCardsToStudyDeck`.
  - *Consumes:* `appendCardsToStudyDeck` (`S01`) and collapsible Studio Drawer (`S04`).
- **`S04 → S06`**
  - *Produces:* `WorkspaceKnowledgeDigest` builder, `search_workspace_knowledge` and `propose_workspace_actions` tools in `server/geminiVisuals.ts` / `server/gemini.ts`, SSE `{ proposedActions }` framing in `src/lib/api.ts`, and `ChatActionProposalCard.tsx` writing `ProposedWorkspaceAction[]` on `ChatMessage`.
  - *Consumes:* Cleaned Workspace Chat stream in `NotebookChatView.tsx` (`S04`).
- **`S01 → S07`**
  - *Produces:* `ProjectItem` / `ProjectDeliverable` types, `subscribeProjects` / `createProject` / `updateProject` / `addProjectFocusMinutes` in `src/lib/firestore.ts`, `ProjectsVenturesView.tsx` (`nav: 'projects'`), Notes `linkedProjectId` picker, and Focus Timer completion rollup into both `ProjectItem` and linked `GoalItem`.
  - *Consumes:* Deployed `projects` + `notes.linkedProjectId` + `tasks.projectId` + `focusBlocks.linkedProjectId` rules (`S01`).
- **`S02 → S08 → S09`**
  - *Produces (`S08`):* `updateDailyLogReflection`, `JournalReviewView.tsx` (`nav: 'journal'`) with 28-day pillar habit matrix, `DailyLog` chronicle, and 1-click Viveka distillation.
  - *Produces (`S09`):* `WeeklyReviewItem`, `subscribeWeeklyReviews` / `saveWeeklyReview`, `POST /api/gemini/journal/weekly-synthesis`, and Guided Weekly Review (`Saptaha Manana`) with 1-click next-week task seeding.
  - *Consumes:* Viveka distillation (`S02`) and deployed `weeklyReviews` rules (`S01`).
- **`S03 + S05 + S06 + S07 + S09 → S10`**
  - *Produces:* `Projects` and `Smriti` journal/weekly entries wired into `WorkspaceKnowledgeDigest` and `propose_workspace_actions` (`projectId` / `linkedProjectId` support), verified cross-view deep links across all 8 sidebar views, and passing end-to-end verification suite.
