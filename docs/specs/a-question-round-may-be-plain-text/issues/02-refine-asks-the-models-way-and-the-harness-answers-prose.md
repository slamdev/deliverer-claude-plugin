# 02 — Refine asks the model's way, and the harness answers prose

Status: ready-for-agent

**Blocked by:** 01.

- **The paid run is 01's live check as well as this ticket's.** The end-to-end tests install the plugin from the
  working tree, so with 01 in place the paid run's own **observer** is watching a refinement that may ask in prose.
  Its record is then replayed with 01's reading.
- **The skill change must never sit in the tree without the reading that sees it.** The two tickets land in one change
  request.

**What to build:** `/deliverer:refine` stops prescribing how a question reaches the human, and the end-to-end harness
can answer a question round that arrives as prose.

In the refine skill:

- The `## Asking` section goes whole.
- Stage 1's carve-out from the grilling skill narrows to **Sweeps**.
- Stage 1's "ask the round" step and stage 3's fork round lose their pointer to **Asking**.
- One sentence survives, worded without the tool: a question round is the whole frontier, sent in one message, for one
  wait. Stage 3's fork round is held to it as well.

The repository's `.claude/CLAUDE.md` loses its "Written, then picked" bullet.

In the harness, the refine run applies the rule from `../spec.md` at every turn end: no dispatch in flight, no
`AskUserQuestion` unanswered, nothing naming `/deliverer:build`. A turn that meets it goes to the **responder**'s new
text path, which returns either one free-text reply typed in as the human's next turn, or "nothing was asked". On
"nothing was asked" the silence backstop ends the run. Build runs are driven exactly as today. This is settled under
**The refine skill**, **The contributor guide**, **The rule both readers apply** and **The harness** in `../spec.md`,
and covers stories 1–7, 20–26, 28 and 30.

**What the harness already has.**

- The input stream is held open across turn ends.
- The silence backstop and the wall-clock **ceiling** both exist.
- A spend watch pairs the run with what the responder spends beside it.
- The host's stream reports background work through `task_started`, `task_notification` and `background_tasks_changed`
  events. The last is a level signal, and the SDK's own guidance is to replace the running set with each payload
  rather than pair the start and end events.
- The responder already answers from the fixture's **brief**, with no tools, under rules that confirm a shared
  understanding and take the recommended answer where the brief is silent. The text path keeps those rules and that
  isolation.

- [x] The refine skill's `## Asking` section is gone. Nothing under `plugin/` points at it, and the skill no longer
      names `AskUserQuestion`. The observer still does, because tool rounds still exist. Historical specs are
      untouched.
- [x] Stage 1's carve-out names only **Sweeps**.
- [x] The one-wait sentence stands in stage 1's "ask the round" step, and stage 3's fork round is held to it.
- [x] The skill was edited with `mattpocock-skills:writing-for-agents` and reviewed with `plugin-dev:skill-reviewer`,
      and every finding is either addressed or answered in this ticket's comments.
- [x] The repository's `.claude/CLAUDE.md` no longer carries the "Written, then picked" bullet, and its other bullets
      under that heading stand.
- [x] The run driver takes an optional text-round answerer. The refine run passes one and the build run passes none.
- [x] At each turn end of a refine run, the driver applies the rule, reading dispatches in flight from the stream's
      background-task events.
- [x] A turn that meets the rule goes to the responder's text path, carrying the orchestrator's own main-thread prose
      since the human last spoke and none of a dispatch's.
- [x] The text path returns either one reply or "nothing was asked". A reply is typed into the held input as the
      human's next turn. "Nothing was asked" sends nothing, and the silence backstop ends the run.
- [x] The text path's spend is bounded by the same per-round ceiling as the tool path, and counts toward the same
      spend watch.
- [x] The refine run's diagnostics give the rounds answered through the tool and the rounds answered in text.
- [x] The end-to-end README describes the responder answering both forms. The header comments of the run driver, the
      responder and the put-back bench describe what is now true.
- [x] `(cd plugin/mcp && npm run typecheck && npm run lint)` and `(cd e2e-tests && npm run typecheck && npm run lint)`
      pass.
- [ ] **The refine happy-path end-to-end test, run by hand and paid**, passes once.
  - If it asked only through the tool, it is run a second time.
  - If neither run asked in text, the text path is recorded here as unproven. There is no third run.
  - This ticket's comments record each run's cost and how many rounds it answered by each path.
- [ ] **Where a paid run asked in text:**
  - its record replays into a debrief that counts those rounds as asked in text;
  - 01's waiting walk, run on a prefix of that record ending on a prose question round, holds.

## Comments

**What is checked, and how (2026-12-20).** Everything above the paid run, on branch `ticket-02-refine-asks-prose`.
No unit-test runner exists and the spec allows no new seam, so the checks are the two packages' typecheck and lint
(both pass), the greps below, and reading.

- `grep -rn "AskUserQuestion\|Asking" plugin/skills plugin/agents` finds nothing. `AskUserQuestion` stays under
  `plugin/mcp/observer/` only (`run-facts.ts`, `trace.ts`, `observer.ts`). Nothing under `docs/specs/` changed apart
  from this ticket file.
- The red step was the typecheck: `refine-run.ts` first handed `driveRun` an `answerTextRound` that neither `RunOptions`
  nor the responder had. The driver and the responder's text path then made it green.
- The background-task events were read from the types of `@anthropic-ai/claude-agent-sdk` 0.3.348, the version
  `e2e-tests/package.json` pins (`sdk.d.ts`: `SDKBackgroundTasksChangedMessage`, `SDKTaskStartedMessage`,
  `SDKTaskNotificationMessage`). The CLI that version runs (2.1.348, `claude-agent-sdk-linux-x64`) carries the
  `background_tasks_changed` name in its own binary, and the SDK has no option that gates it. **Still a claim:** that
  the event reaches the stream by default, and that a put-back continue shows up in it as background work. Both come
  from reading the types and the binary's strings. Nothing has observed them yet, and the paid run is what will.

**The skill review.** `plugin-dev:skill-reviewer` rated the change a pass, with no must-fix findings and four optional
ones:

1. "Where the holds emptied *it*" could be read as the frontier. **Addressed:** it now says "the round".
2. "Every question the holds left on the frontier" could be read as taking in the held questions. **Addressed:** it
   now uses the glossary's own wording, "every question on the frontier that no sweep holds".
3. Stage 3's pointer led to a step whose second sentence, about holds, does not apply to forks. **Addressed:** stage 3
   now states the bound itself, "one message, one wait, as stage 1's **Ask the round** has it".
4. Stage 3's put-back step still says "the option picked and any free text", which echoes the old answer pad.
   **Answered, not changed.** The spec keeps stage 3's own wording minus the pointer. A prose round can still offer
   options the human picks from, so the phrase stays true either way.

**Decisions the spec did not settle.**

- **What counts as in flight.** It is the latest `background_tasks_changed` level, less two kinds of entry:
  `ambient` ones, and those with a `parent_task_id`, which a dispatched agent launched. A child task wakes the agent
  that launched it, not the **orchestrator**. Every other kind of entry counts, a background shell included, since
  its notification is also what wakes the run. The spec says "dispatch", and refine only ever dispatches, so the two
  readings differ only on a background shell the orchestrator leaves running.
- **When a tool question counts as unanswered.** It is read as a permission callback for it that has not yet
  returned, counted by wrapping the callback. A stream reading was rejected because a tool result it missed would hold
  the text path shut for the rest of the run. In the harness this clause is all but always clear at a turn end,
  because the callback answers before the turn can continue.
- **Where "since the human last spoke" starts.** It starts at the command, at a reply the seat typed, and at the tool
  result of a main-thread `AskUserQuestion`. A run that mixes the two forms therefore hands the seat only what came
  after the human's last answer.
- **A turn with no prose at all** is "nothing was asked" without a model call.
- **A text path that fails both attempts** falls back, as the tool path does. It types "Go with your recommended
  answer to each question." and records that as a fallback, which `assertGrillingAnswered` fails the test on.
  Sending nothing instead would have cost ten minutes of silence and then failed on a later assertion, with no
  mention of the fallback.
- **The record.** `ResponderRecord.rounds` now counts both forms, so a run that asked only in prose still passes
  `assertGrillingAnswered`'s check that a question was asked. `toolRounds`, `textRounds` and `nothingAsked` split it.
  `AnsweredQuestion.asked` says which way each answer came, and a prose round is one entry: its question is the prose
  and its answer the reply.
- **The text path runs inside the stream loop**, which is safe because by the rule's own reading the run is
  **waiting** at that point. A turn that ended in an error result is still a turn end, and the rule is applied to it.

**Left unticked: the paid run, and what depends on it.** This ticket's scope here ran no refine or build happy-path
test and created nothing on a forge. Ticket 01's observer is being built in parallel, and the paid run is its live
check as well, so the orchestrator runs it on the integration branch after both tickets merge. Its cost, the rounds it
answered through the tool and in text, and the replay and waiting walk on its record will be recorded here then.

**Review fixes (2026-12-20, branch `review-fixes`).** Checked as above: both packages' typecheck and lint exit 0,
and no paid run was made.

- **The diagnostics now prove the in-flight reading was live, or that it was not.** The driver counts the
  background-task events the stream delivers: each `background_tasks_changed`, the most dispatches that level ever
  held in flight at once, and the `task_started` and `task_notification` edges beside them. `RunOutcome` carries the
  counts and the refine run's first diagnostic line prints them. On the paid run, dispatches started and notified with
  no `background_tasks_changed` beside them would mean the text path read every turn end as having nothing in flight.
  That is still the open claim above, and these counts are what will settle it.
- **One line for the question rounds.** The second diagnostic line gives the question rounds once, through the tool
  and asked in text, with the questions those through the tool carried. It also gives the turn ends that asked
  nothing.
- **One constant, and no cycle.** `/deliverer:build` is `run.ts`'s `BUILD_COMMAND`, read by the refine run's
  `finished` as well as by the driver's rule. `ASK_TOOL` moved from the responder to the driver, so the responder
  imports from the driver and the driver imports nothing from its seat.
- **The README's record count is true now.** A turn end with no prose is read as asking nothing without a model call
  and leaves no record. A retry after a failed attempt leaves one more.
- **Stage 3's put-back** carries "every answer quoted in full as the human gave it" rather than "the option picked and
  any free text". The review held that the old phrase belonged to the answer pad this ticket removed, which overrides
  the answer given to the skill review's fourth finding above. Stage 1's third step is now worded **Ask the round.**,
  as its two sibling steps are.
