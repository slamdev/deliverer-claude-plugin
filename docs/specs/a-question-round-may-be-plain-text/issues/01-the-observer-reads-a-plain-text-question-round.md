# 01 — The observer reads a plain-text question round

Status: ready-for-agent

**Blocked by:** None — can start immediately.

**What to build:** a refinement that asks its human in prose is read the way one that asks through `AskUserQuestion`
already is. For a run whose own command is `/deliverer:refine`, a turn counts as a plain-text question round when it
ends with all three of these true: no **dispatch** in flight, no `AskUserQuestion` unanswered, and nothing in that turn
naming `/deliverer:build`. While such a turn is the run's own last act, the run is **waiting**:

- the idle bound does not finalise the **debrief**;
- nothing is announced;
- the twelve-hour waiting ceiling runs from that turn's timestamp.

Once the human answers by typing, the **trace** shows the round and its answer, and the debrief counts it as a
**question round** with its wait booked as waiting on an answer. The debrief also says how many rounds were asked in
text. Build runs, and runs resumed by prose, are read exactly as today. This is settled under **The rule both readers
apply** and **The observer** in `../spec.md`, and covers stories 8–19, 27 and 29.

**What the reading already has.**

- The extent reading pairs each background dispatch's tool-use id with the `<task-notification>` that names it, and a
  put-back's continue with its own. That pairing is the "in flight" test: reuse it rather than reading the record a
  second time.
- The human-time reading already keeps the pending `AskUserQuestion` and books typed turns against idle wait.
- The bounds reading already holds the run's own `/deliverer:` command, so the refinement-only scope costs nothing new.

**Where a plain-text question round differs from a tool round on disk.** It is a real turn boundary. The stop hook
fires when the round goes out, and the human's typed answer is a prompt submission. A tool round fires neither for the
whole of its wait. The watcher is therefore woken around a plain-text question round in a way it never is around a tool
round, and the stop that ends the round must neither finalise nor announce anything.

**How to verify it on real records.** No refinement has asked in prose yet, but the shape this reading looks for is
already on disk: a refinement turn that ended with nothing in flight, followed by text the human typed, such as a typed
"continue" or a typed reply to a report. The owner's session records under the host's projects directory include over
a hundred `/deliverer:refine` sessions. Find one with that shape, and note in this ticket's comments which session it
was (its id only, nothing from its content).

- [x] For a refine run, a turn that meets the rule makes the run **waiting**. The idle bound is suspended, nothing is
      announced, and the waiting ceiling is measured from that turn's timestamp. An unanswered `AskUserQuestion` keeps
      precedence when both are present.
- [x] A turn whose own prose names `/deliverer:build` never makes the run waiting: a finished refinement finalises on
      the idle bound as today.
- [x] A dispatch in flight (an unnotified background dispatch, or a put-back continue) keeps a turn end from counting
      as a question round.
- [x] Build runs, and runs whose record carries no `/deliverer:` command, are read exactly as today.
- [x] A plain-text question round answered by typing counts as a question round, and its wait is booked as answer
      wait. It is not counted as a typed turn or as idle wait. A new figure counts the rounds asked in text, and the
      question count covers tool rounds only.
- [x] The trace shows a plain-text question round as a question line marked as asked in text, with no excerpt of its
      own, followed by an answered line carrying the wait.
- [x] The debrief's human-time lines give the round count, how many of those rounds were asked in text, and the
      question count of the rest. They quote no word of a prose round
      ([ADR-0018](../../../adrs/0018-a-debrief-is-bounded-to-the-plugins-own-machinery.md)).
- [x] The stop that ends a plain-text question round finalises nothing and announces nothing.
- [x] CONTRIBUTING's waiting walk gains the plain-text case: cut a refine record so it ends on such a turn, walk it
      under the watcher, then append the typed answer.
- [x] **Replay, verified by hand.** A refinement record with the shape above replays into a debrief that counts the
      turn end and the typed text that follows as a text round. Its `AskUserQuestion` rounds are counted as before.
- [x] **Replay, verified by hand.** A build record replays into a debrief byte-identical to the one it gave before
      this change. So does a refinement record with no turn of that shape.
- [x] **The waiting walk, verified by hand**, with the bounds turned down:
  - a prefix of that record ending on the turn is not finalised on the idle bound and announces nothing;
  - appending the typed text carries the debrief on;
  - a prefix ending on a turn that names `/deliverer:build` finalises on the idle bound;
  - a build record cut the same way finalises on the idle bound.
- [x] `(cd plugin/mcp && npm run typecheck && npm run lint)` passes.

## Comments

**The record with the shape.** Of the 51 `/deliverer:refine` runs on the machine whose record was not still being
written, one ends a turn with nothing in flight and is answered by typing inside its extent: session
`a8dd62f4-46b7-4e6b-b5bf-32627fc95ffa`. Two such turns, entries 402 (answered at 409) and 699 (answered at 721), the
second after the run's report and an exchange the human typed. One other refinement,
`aa1d076f-ec21-4456-a5cf-e29043925d6b`, ends on such a turn at entry 523, but its extent closes at entry 504, so the
reading leaves it alone, as it should. The other 49 have none. Turn ends were found with a scratch scanner written apart
from the observer's code, then confirmed by replay.

**Baselines, taken before any code changed.** Every record under `~/.claude/projects/` whose prompt carries
`<command-name>/deliverer:refine</command-name>` or `…build…` was replayed, each into its own data directory, once on
`0d7ccb6` and once on this branch:

```
CLAUDE_PLUGIN_DATA=<dir per session> node plugin/mcp/observer/debrief.ts <record>
```

102 records hold a run (51 refine, 51 build) and 89 do not (exit 2, the same on both sides); 2 still being written were
skipped. Each `debrief.md` and `DO-NOT-FORWARD-trace.txt` pair was compared with `cmp` after replacing the data
directory's root path: **202 files byte-identical, 2 differing**, both of them session `a8dd62f4…`. The 51 build
debriefs and traces are all identical, including build session `8e394d32-77f5-4880-b3b9-2c094026276b`, which ends two
prose turns with nothing in flight and is answered by typing both times. Replaying `a8dd62f4…` twice into one data
directory gives a `debrief-2.md` that `cmp` finds identical to `debrief.md`.

**What changed in `a8dd62f4…`'s debrief**, and nothing else did. Question rounds went from 19 (48 questions) to 21, 2 of
them asked in text, and the other 19 carrying 48 questions. The wait went from 15h57m to 18h45m: answer wait went from
4h33m to 18h27m (45m06s and 13h08m booked on the two text rounds), idle wait from 11h23m over 5 typed turns to 17m24s
over 3. The total grew because a text round's wait is measured from the turn end. The idle wait it replaces was measured
from the last stamped entry before the typed turn, which was host bookkeeping 2h47m after the turn. The trace gains
`question round 12 asked in text` and `question round 21 asked in text`, each with an `answered` line giving the wait,
and no excerpt on either. Its header reads `21 (2 asked in text)`, and every later tool round is renumbered by one.
`grep -oE` over the debrief's fenced quotations finds the same 13 before and after; only the data-directory path
differs.

**The waiting walk.** The live loop ran in-process on copies cut as CONTRIBUTING describes (`head -n`, plus the
`subagents/` copy). It was `observeRun` with `judge: async () => NOTHING_JUDGES_YET`, under `TICK_MS=200`,
`REFRESH_MS=1000`, `IDLE_MS=4000`, `SETTLE_MS=4000`, `AFTER_FINALISE_MS=3000` and `WAITING_MS=1e12`:

- *a prefix ending on the turn* — `a8dd62f4…` cut at 406 with entries 393 and 396 removed from the copy (see below).
  On `0d7ccb6` it finalised on the idle bound at 4.5s and announced. On this branch, after 20s (five idle bounds), the
  marker reads `watching`, `.announce/` is empty, and the debrief is not final and counts `12, 1 of them asked in text`.
  The plugin's own `hooks/observe-run.sh`, fed a `Stop` payload for that session, printed 0 bytes, exited 0 and
  started nothing.
- *appending the typed answer* (original entries 407–409) rewrote the debrief within 3s, with the round answered and
  answer wait 3h40m → 4h25m. Appending the run's next turn (410–415, ending on an `AskUserQuestion`) gave 13 rounds and
  moved `waitingSince` to that tool question. Still `watching` after 20s, nothing announced.
- *the ceiling* — the same prefix with `WAITING_MS` set to the turn's age plus 12s finalised at 12.4s with
  `finalised — the run was waiting on a question nobody answered, …`.
- *the settle bound* — `a8dd62f4…` cut at 686 with `/deliverer:build` taken out of the report at entry 685, so the
  stages all read completed while the last turn asks in text. Without the change to `settled` in `observer.ts` it
  finalised as `the run read finished … for the settle bound` at 4.5s, though the facts said waiting. With the change it
  was still `watching` after 20s.
- *a prefix ending on a turn that names `/deliverer:build`* — `a8dd62f4…` cut at 686, as recorded, with `SETTLE_MS=1e9`:
  `finalised — nothing was written anywhere for the idle bound` at 4.6s.
- *a build record cut the same way* — `8e394d32…` cut at 452, just after its turn end at 451: the same idle finalise
  at 4.7s.
- *a dispatch in flight* — refinement `cb6d8559-02ed-4a15-b5ae-e3c6893eb857` cut at 316 (turn end at 315 with a
  put-back `SendMessage` unnotified), and `a8dd62f4…` cut at 379 (turn end at 377 with a background `Agent`
  unnotified). Neither reads a text round or waiting, and both finalise on the idle bound.
- *a run resumed by prose* — the 406-entry walk copy with its `<command-name>/deliverer:refine</command-name>` renamed:
  no text round, not waiting, idle finalise at 4.5s. No real record on the machine is one.

**Why the walk's first prefix had two entries removed.** Uncut, the prefix closes its live extent at entry 393, the
host's interrupt marker after a declined `AskUserQuestion`, with the human's own message at 396. `typedText` already
counts both as turns the human typed. With no own signal after them, step 1 of `boundsOf` closes the ceiling there, as
it does today for tool rounds too. The turn at 402 then lies outside the live extent until the run's next own signal:
the full record's extent covers it, which is why replay counts it. That closing rule is D3's and outside this ticket, so
the walk used a copy whose live extent reaches the turn. CONTRIBUTING's new bullet says so.

**Decisions this ticket had to make.**

- *The extent*: a typed answer to a text round no longer closes step 1's ceiling or step 3's forward walk. Without
  that, the first answer froze the live extent at the question, and appending it could not carry the debrief on.
- *The settle bound* is suspended while the run is waiting. A tool round never needed it, because a pending tool call
  never reads `finished`.
- *Every `SendMessage`* counts as in flight until a notification names it, a sweep's continue included. 15 of the
  17 sweep continues in the run records on the machine were notified like put-backs; the other 2, like 2 of the 260
  put-backs, never were. A target that never reports back errs towards today's reading.
- *Counted when asked*: a text round still pending is counted in the rounds, as an unanswered `AskUserQuestion` is.
- *The judge's prompt* is told the text-round count, and that a round asked in text is the run's prose on the line
  above its question line, which stays out like any question.

`(cd plugin/mcp && npm run typecheck && npm run lint)` exits 0 on this branch.

**Review fixes (2026-12-20, branch `review-fixes`).**

- *The extent no longer takes in work after an abandoned refinement.* An answer typed to a question round asked in text
  keeps the extent open only where something mechanically the run's follows it: a dispatch, an `AskUserQuestion`, a
  task update, a review call, a put-back, deliverer attribution, or what answered or reported back one of those. The
  first answer with none after it is the extent's last entry, so its question round is still answered and its wait
  booked. The run is still read as waiting on a question round it went on to ask in text past that answer, so the
  timing holds while the figures wait for the run's next signal. `runBoundsOf`'s comment gives why neither the
  run's own signals nor a further question round would do, and what the bound costs. On a synthetic copy of
  `a8dd62f4…` (entries 1–409 less 393 and 396, then three turns of prose and two typed turns copied from 400–409 with
  fresh ids and timestamps), the integration tip booked 15 question rounds, 4 of them asked in text. This branch books
  12, 1 asked in text, with 30 entries outside the extent.
- *Continues that never released.* Of the 277 `SendMessage` continues in the 102 run records, 273 have a result
  naming the agent they resumed (`resumedAgentId`), and every one of those was notified. The 4 never notified are
  refinements `3b3d9e81…` at entry 444, `833d7c71…` at 179 and `5a068748…` at 141, and build `31cc5dd2…` at 651. None
  of their results names a resumed agent: two say `queuedForAgent` and two say nothing more. Each went to an agent
  whose earlier task was still running, either its dispatch or an earlier continue. That task's own notification,
  naming the same agent by `<task-id>`, followed 6 to 19 entries later. A continue is now released by any of three
  things: its own notification, a result that names no resumed agent, or a later first notification naming its agent.
  With `/deliverer:build` masked out of each of the three refinements' closing turns, cut there, the integration tip
  reads no question round at that turn, and this branch reads each as asked in text and waiting. **What remains:** a
  continue that addresses its agent by `name` rather than by id is released only by its own notification or its
  result. No record on the machine has one.
- *One reading.* `runBoundsOf` pairs every call with its result and its notification once. Step 2's signals and the
  question-round reading both read that pairing. `./distil.ts` settles the bounds once and hands the record, its
  dispatch records and the bounds on, so the facts no longer read the record or settle the bounds a second time.

**Re-verified on `review-fixes`**, with the same tools and bounds as above:

- `(cd plugin/mcp && npm run typecheck && npm run lint)` and `(cd e2e-tests && npm run typecheck && npm run lint)`
  exit 0.
- *Replay* of the 191 baseline records: 202 files byte-identical to the `0d7ccb6` baseline and 2 differing, both
  `a8dd62f4…`'s, as before. Against this ticket's own replay: 203 identical, 1 differing on purpose. `a8dd62f4…`'s
  trace header row reads `21, 2 of them asked in text` where it read `21 (2 asked in text)`, because the trace, the
  debrief and the judge now share one wording. Its debrief is unchanged: 21 question rounds, 2 of them asked in text
  and the other 19 carrying 48 questions, and 18h45m waited, 18h27m of it on answers. Replayed twice into one data
  directory, `debrief-2.md` is identical.
- *The waiting walk*, on copies cut as above:
  - *a prefix ending on the question round* (406, less 393 and 396) is still `watching` after 8s with `.announce/`
    empty, and counts `12, 1 of them asked in text`. `hooks/observe-run.sh` fed a `Stop` for it prints 0 bytes,
    exits 0 and starts nothing;
  - *appending the typed answer* (407–409) rewrites the debrief with the question round answered, answer wait 3h40m
    → 4h25m. Appending the run's next turn (410–415) gives 13 question rounds, still `watching` after 20s, nothing
    announced;
  - *a prefix ending on a turn that names `/deliverer:build`* (686, `SETTLE_MS=1e9`) and *a build record cut the same
    way* (`8e394d32…` at 452, `SETTLE_MS=1e9`) both finalise on the idle bound. The walk's outcome comes at 7.4s,
    the 3s after-finalise watch included;
  - beside those four: the 406 prefix plus the answer plus one more turn asking in text with no signal stays
    `watching` after 33s, nothing announced, with the figures at 12 question rounds. Dispatches in flight
    (`cb6d8559…` at 316, `a8dd62f4…` at 379) finalise on the idle bound. The ceiling, set to the turn's age plus
    12s, finalises with the waiting marker (outcome at 14.4s). The 686 cut with `/deliverer:build` masked stays
    `watching` past the settle bound.
