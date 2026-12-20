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

- [ ] For a refine run, a turn that meets the rule makes the run **waiting**. The idle bound is suspended, nothing is
      announced, and the waiting ceiling is measured from that turn's timestamp. An unanswered `AskUserQuestion` keeps
      precedence when both are present.
- [ ] A turn whose own prose names `/deliverer:build` never makes the run waiting: a finished refinement finalises on
      the idle bound as today.
- [ ] A dispatch in flight (an unnotified background dispatch, or a put-back continue) keeps a turn end from counting
      as a question round.
- [ ] Build runs, and runs whose record carries no `/deliverer:` command, are read exactly as today.
- [ ] A plain-text question round answered by typing counts as a question round, and its wait is booked as answer
      wait. It is not counted as a typed turn or as idle wait. A new figure counts the rounds asked in text, and the
      question count covers tool rounds only.
- [ ] The trace shows a plain-text question round as a question line marked as asked in text, with no excerpt of its
      own, followed by an answered line carrying the wait.
- [ ] The debrief's human-time lines give the round count, how many of those rounds were asked in text, and the
      question count of the rest. They quote no word of a prose round
      ([ADR-0018](../../../adrs/0018-a-debrief-is-bounded-to-the-plugins-own-machinery.md)).
- [ ] The stop that ends a plain-text question round finalises nothing and announces nothing.
- [ ] CONTRIBUTING's waiting walk gains the plain-text case: cut a refine record so it ends on such a turn, walk it
      under the watcher, then append the typed answer.
- [ ] **Replay, verified by hand.** A refinement record with the shape above replays into a debrief that counts the
      turn end and the typed text that follows as a text round. Its `AskUserQuestion` rounds are counted as before.
- [ ] **Replay, verified by hand.** A build record replays into a debrief byte-identical to the one it gave before
      this change. So does a refinement record with no turn of that shape.
- [ ] **The waiting walk, verified by hand**, with the bounds turned down:
  - a prefix of that record ending on the turn is not finalised on the idle bound and announces nothing;
  - appending the typed text carries the debrief on;
  - a prefix ending on a turn that names `/deliverer:build` finalises on the idle bound;
  - a build record cut the same way finalises on the idle bound.
- [ ] `(cd plugin/mcp && npm run typecheck && npm run lint)` passes.
