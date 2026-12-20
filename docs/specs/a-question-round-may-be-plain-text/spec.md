# A question round may be plain text

Status: ready-for-agent

## Problem Statement

`/deliverer:refine` tells its **orchestrator** exactly how to put a question to the human: every **question round** is
written out as numbered prose first and then sent again through `AskUserQuestion`, with options pointing back at the
prose. That format is one owner's personal preference. It belongs in their own global configuration, where it already
is, and not in a skill every user of the plugin runs. The contributor guide carries the same rule for this repository,
and for the same reason it does not belong there either.

The rule cannot simply be deleted, because two pieces of machinery only see a question that arrives through
`AskUserQuestion`:

- **The observer reads a plain-text question round as a dead terminal.** A **run** is **waiting** only when its own
  last act is an unanswered `AskUserQuestion`. A refinement that asks in prose and ends its turn looks like silence on
  disk, so the idle bound finalises its **debrief** after half an hour while the human is still reading. That is the
  very defect the waiting reading was built to end. The debrief also books that wait as idle time the human chose to
  spend, not as a question round.
- **The harness cannot answer a plain-text question round.** The **responder** is reached only through the host's
  `AskUserQuestion` permission callback. A refinement that asks in prose ends its turn with nobody to answer. After the
  silence backstop, the harness takes the run as over and the refine happy-path test fails without a spec published.
  Plain prose is the likely default once the rule is gone, because the grilling skill refine runs lays out each round
  as numbered text and never names the tool.

The same section also carries a rule that is not a preference: a frontier wider than one call's four questions is still
sent in one message, so the human waits once. Removing the section loses that rule unless it moves somewhere else.

## Solution

Refine stops prescribing how a question reaches the human. Its `## Asking` section goes, the contributor guide's
matching bullet goes, and refine asks the way the grilling skill and the model ask by default. The owner's own sessions
keep the old format through their global configuration. One line survives: a question round is the whole frontier, in
one message, for one wait.

The observer and the harness learn to see a question round that arrives as prose, with one fixed rule that both apply
to refinements only. A refine run is **waiting** when a turn has ended with no **dispatch** in flight, no
`AskUserQuestion` unanswered, and nothing in that turn naming `/deliverer:build`. A refinement's **report** ends on that
call, so its presence means the run is over. `AskUserQuestion` rounds keep working exactly as they do today, so a run
may mix the two forms.

With that rule:

- the observer holds the idle bound for a plain-text question round as it does for a tool round;
- the debrief counts the round and its wait, and says how many rounds were asked in text;
- the harness hands the turn to the responder, which answers in one typed message, or says that nothing was asked and
  lets the silence backstop end the run.

Build runs are untouched.

## User Stories

1. As a user of `/deliverer:refine`, I want the grilling to ask me questions the way the model asks by default, so
   that the plugin does not impose another person's preferred question format on me.
2. As the plugin's owner, I want my "written, then picked" preference to live only in my global configuration, so
   that it governs my sessions and nobody else's.
3. As the plugin's owner, I want my own refinements to keep asking in written-then-picked form after this change, so
   that removing the rule from the plugin costs me nothing.
4. As a contributor to this repository, I want the contributor guide to carry no personal question format, so that
   the guidance I load is about this repository and not about one person's taste.
5. As a user of `/deliverer:refine`, I want a frontier wider than one question call to still reach me in a single
   message, so that one question round costs me one wait and not two.
6. As a user of `/deliverer:refine`, I want a fork that a writer's report raises to reach me in one question round, so
   that a **put-back** still costs me one wait however many forks it carries.
7. As a user of `/deliverer:refine`, I want the run to keep sending **sweep**s alongside a question round, so that
   dropping the asking format changes nothing about how facts are settled.
8. As a user whose refinement asked me a question in plain text, I want the observer to know the run is waiting on me,
   so that thinking for an hour does not get my debrief finalised as a dead terminal.
9. As a user whose refinement asked me through `AskUserQuestion`, I want the observer to behave exactly as it does
   today, so that the tool path loses nothing.
10. As a user who answers a plain-text question round after a long wait, I want my answer to carry the run and its
    debrief on, so that the debrief stays one account of the whole run.
11. As a user who closed a terminal with a plain-text question on screen, I want the waiting ceiling to finalise the
    debrief, measured from when the question was asked, so that a killed run is still finalised eventually.
12. As a user whose refinement finished, I want its final report naming `/deliverer:build` to read as the run being
    over, so that the debrief finalises on the idle bound as it does today and not twelve hours later.
13. As a user whose refinement is waiting on a sweep, I want the observer not to mistake that wait for a question to
    me, so that a dispatch in flight is still read as the run working.
14. As a user running `/deliverer:build`, I want the observer to read my run exactly as it does today, so that an
    unattended build run that stops on prose is still finalised on the idle bound.
15. As a reader of a refinement's debrief, I want each plain-text question round counted as a question round, so that
    what the run cost its human in waits is still the figure the debrief exists to report.
16. As a reader of a refinement's debrief, I want the time spent waiting on a plain-text round booked as waiting on an
    answer and not as idle time, so that the split between the two still means what it says.
17. As a reader of a refinement's debrief, I want it to say how many of its question rounds were asked in text, so
    that I know the question count covers only the rounds asked through the tool.
18. As a maintainer reading a forwarded debrief, I want a plain-text question round to carry none of its words into
    the debrief, so that the bound on what a debrief may quote holds for prose rounds as it does for tool rounds.
19. As a contributor reading a **trace**, I want a plain-text question round to show as a question round with its
    answer and its wait, so that the trace reads the same way whichever form the round took.
20. As a contributor running the refine happy-path test, I want the harness to answer a question round that came as
    prose, so that the test passes whichever way the run asks.
21. As a contributor running the refine happy-path test, I want the responder to answer a prose round under the rules
    it already follows, so that a run answered in text and a run answered through the tool are answered by the same
    human.
22. As a contributor running the refine happy-path test, I want the harness to stay quiet while a dispatch is in
    flight, so that a turn ended to wait for a sweep is never answered as though it were a question.
23. As a contributor running the refine happy-path test, I want a turn that asks nothing to end the run through the
    silence backstop, so that an early stop fails cleanly on the test's assertions instead of looping on invented
    answers.
24. As a contributor running the refine happy-path test, I want its diagnostics to say how many question rounds were
    answered in text and how many through the tool, so that I can tell which path a paid run actually proved.
25. As a contributor running the refine happy-path test, I want the responder's text answers to count against the same
    **ceiling** as its tool answers, so that a run cannot spend past its ceiling by asking in prose.
26. As a contributor running the build happy-path test, I want the harness to drive build runs exactly as today, so
    that the text path never fires on an unattended build run.
27. As a contributor walking the observer by hand, I want CONTRIBUTING to describe walking a record that ends on a
    plain-text question round, so that the new waiting reading is exercised the same way the old one is.
28. As a contributor reading the harness, I want its header comments to say that a question can reach the responder
    as prose as well as through the tool, so that the code's own account of itself stays true.
29. As a contributor replaying an old refinement's records, I want them to keep replaying into a debrief, so that the
    history on disk stays readable after this change.
30. As the plugin's owner, I want the skill, the observer and the harness change to ship in one change request, so
    that no user ever runs a refine skill that asks in prose against an observer that cannot see it.

## Implementation Decisions

### The refine skill

- The `## Asking` section is removed whole: the written-then-picked format, the answer pad, and the four-questions-
  per-call arithmetic. Nothing in the skill names `AskUserQuestion` afterwards, and no replacement format is
  prescribed.
- The three places that point at **Asking** lose the pointer. Stage 1's carve-out from the grilling skill narrows to
  how a question of fact is settled (**Sweeps**): the grilling skill now owns how a question reaches the human, as it
  owns the rest of the interview. Stage 1's "ask the round" step and stage 3's fork round keep their own wording,
  minus the pointer.
- One sentence survives, worded without the tool: a question round is the whole frontier, sent to the human in one
  message, for one wait. It goes in stage 1's "ask the round" step, and stage 3's fork round is held to it as well,
  so the put-back keeps the same bound.
- The skill is prose written for a model in a deliberate register: edit it with `mattpocock-skills:writing-for-agents`,
  and review the result with `plugin-dev:skill-reviewer`.

### The contributor guide

- The "Written, then picked" bullet leaves the repository's `.claude/CLAUDE.md`. The section's other bullets stay. This
  file never ships.

### The rule both readers apply

- **Scope**: a run whose own `/deliverer:` command is `/deliverer:refine`. A build run is never read this way. A run
  resumed by prose carries no command, so the observer cannot tell what kind of run it is, and it keeps today's
  behaviour: only an unanswered `AskUserQuestion` makes it waiting.
- **A plain-text question round** is a turn that ended with all three of these true:
  - no dispatch is in flight: every background dispatch and every put-back continue the run started has had its
    completion notification;
  - no `AskUserQuestion` is unanswered;
  - nothing the run wrote in that turn names `/deliverer:build`.
- **Not a model.** Telling a question round from a dispatch wait is a fixed rule over what the records and the stream
  already carry. No model reads the turn to decide.
- **Accepted misreadings**, each of which costs timing and never content:
  - A question round asked while a sweep is still running counts as waiting only once the sweep lands. A turn that
    names `/deliverer:build` always counts as over.
  - A refinement that stops early, for example on a missing skill, reads as waiting: the observer finalises it at
    `SessionEnd` or at the waiting ceiling, and the harness hands it to the responder, which says nothing was asked.
  - The human typing "continue" after such a turn is booked as an answered question round.

### The observer

- The waiting reading extends to a plain-text question round in a refine run. While the run's own last act is one, the
  idle bound is suspended, nothing is announced, and the waiting ceiling runs from that turn's timestamp, exactly as
  for an unanswered `AskUserQuestion`. The pending tool question keeps its precedence: if both shapes are present, the
  tool question's timestamp is the one the wait is measured from.
- In-flight dispatches are read from the pairing the observer already makes, a background dispatch's tool-use id
  against the `<task-notification>` that names it. No second reading of the record.
- The human-time figures gain a count of the question rounds asked in text. A plain-text round that the human answered
  by typing counts as a question round, and its wait is booked as answer wait. It is not booked as a typed turn or as
  idle wait. The question count covers tool rounds only.
- The trace shows a plain-text round as a question line marked as asked in text, followed by an answered line carrying
  the wait. The question line adds no excerpt: the run's prose is already on its own line.
- The debrief states the round count, how many of those rounds were asked in text, and the question count of the rest.
  It quotes no word of a prose round, which keeps the bound in
  [ADR-0018](../../adrs/0018-a-debrief-is-bounded-to-the-plugins-own-machinery.md).
- An old refinement's records still replay. Where one of them ended a turn with nothing in flight before the human
  typed, its debrief now books that exchange as a text round.

### The harness

- The run driver applies the rule at every turn end the host reports, but only for a refine run. The refine run hands
  the driver a text-round answerer and the build run hands it none, so build runs are driven exactly as today.
- In-flight dispatches are read from the host's background-task events in the stream, not from the **session record**.
- The responder gets a text path beside its tool path. It reads the orchestrator's own prose since the human last spoke
  (the main thread only, never a dispatch's), together with the fixture's brief. It follows the rules it follows
  today: answer from the brief, confirm a shared understanding whenever asked, take the recommended answer where the
  brief is silent, and ask nothing back. It returns one of two things: a single free-text message, or the word that
  nothing was asked.
- The driver types the message into the held input as the human's next turn. When nothing was asked it sends nothing,
  and the existing silence backstop ends the run.
- The responder's text answers are paid from the same per-round ceiling as its tool answers, and they count toward the
  same spend watch that pairs the responder with the run.
- The refine run's diagnostics give the number of rounds answered through the tool and the number answered in text.
- The silence backstop, the wall-clock ceiling and the "names `/deliverer:build`" end of a run do not change.

### Docs

- CONTRIBUTING's waiting walk for the observer gains the plain-text case: cut a refine record so it ends on a prose
  question round and walk it under the watcher.
- The end-to-end README describes the responder answering both forms.
- The header comments of the run driver, the responder and the put-back bench describe what is now true. The bench's
  behaviour does not change.
- `GLOSSARY.md` does not change. **Waiting** already names no tool, and neither does **Responder**. No ADR: every
  decision here is cheap to reverse.
- Historical specs that cite the old **Asking** section are left as written.

## Testing Decisions

- A good check observes what a caller of the seam sees: a debrief's lines, whether the watcher finalises, a run
  completing with its spec and tickets published. It never checks the shape of a function or the wording of an
  internal step. No new seam and no new harness.
- **Replay** (CONTRIBUTING § Replaying a run's records), free and with no model.
  - A refine record holding a plain-text question round replays into a debrief that counts it as a question round with
    its wait, says it was asked in text, and quotes none of its words.
  - The `AskUserQuestion` rounds in the same record are counted as today.
  - A build record replays unchanged.
- **The waiting walk under the watcher**, the walk CONTRIBUTING already gives for an unanswered `AskUserQuestion`.
  - A refine record cut to end on a plain-text question round finalises nothing on the idle bound and announces
    nothing.
  - Appending the typed answer carries the debrief on.
  - A record cut to end on a turn naming `/deliverer:build` finalises on the idle bound as today.
  - A build record cut to end on a prose turn finalises on the idle bound as today.
- **The refine happy-path end-to-end test** (CONTRIBUTING § The end-to-end tests), run by hand and paid.
  - Run it once. The run completes, its diagnostics say how many rounds were answered in text and how many through the
    tool, and its record is the one the replay and the walk above are run on.
  - If that run asked only through the tool, run it a second time.
  - If neither run asked in text, the text path is recorded as unproven in the implementing ticket's comments. No
    third run is made.
- `npm run typecheck && npm run lint` over both packages, as CI already runs.
- Prior art:
  - the waiting walk the-observation-reports-the-whole-run added for an unanswered `AskUserQuestion`;
  - the replay checks of rounds-run-in-session;
  - the refine happy-path test as refine-debrief-defects last drove it.

## Out of Scope

- **The owner's global configuration**, which keeps the written-then-picked rule and is nobody's but theirs.
- **Any other repository's contributor guide.** Foundry made the same change separately.
- **A replacement question format** in the refine skill, or any instruction to ask through a particular tool.
- **Build runs asking in prose.** Delivery stays unattended, and a build turn that ends with nothing in flight keeps
  meaning finished or stuck.
- **Counting the questions inside a prose round.** That would tie the observer to the grilling skill's numbering, a
  format the plugin no longer prescribes.
- **A model deciding whether a turn asks the human something**, in the observer or the harness.
- **Telling a question round from a dispatch wait while a sweep runs alongside it**, and telling an early stop from a
  question round. The timing these cost is accepted above.
- **Runs resumed by prose**, which keep today's reading.
- **Historical specs**, which stay as written.

## Further Notes

- **Where this came from.** The asking format was added to this repository's contributor guide and to the refine
  skill as one owner's way of working. The owner moved it into their global configuration, and the same removal was
  made in foundry's contributor guide. Foundry's justification there included "refine carries its own copy", which
  stops being true once this spec ships: foundry contributors running `/deliverer:refine` lose the format too, as
  intended.
- **Load-bearing behaviour this change must not disturb.**
  - `AskUserQuestion` rounds keep working in the observer, the trace, the debrief and the harness. The owner's own
    sessions still use them, and a run may mix the two forms.
  - The one-wait bound refine-debrief-defects shipped survives as the one sentence above.
  - The waiting reading and its ceiling from the-observation-reports-the-whole-run are extended, not replaced.
  - ADR-0018's bound on what a debrief may quote holds for prose rounds.
- **One change request.** The skill change ships on merge to every user's next plugin update. If it shipped ahead of
  the observer change, every refinement that asks in prose would have its debrief finalised mid-wait. The skill, the
  observer, the harness and the docs land together.
- **Cost of verification.** A refine happy-path run takes tens of minutes and costs about $20 ± $7.55. This spec
  allows at most two runs.
