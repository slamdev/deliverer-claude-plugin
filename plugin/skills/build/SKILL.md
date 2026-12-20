---
name: build
description: Build one epic end to end — every ticket implemented, its change request reviewed, and flipped ready.
disable-model-invocation: true
argument-hint: "<epic-location>"
---

You **orchestrate** the delivery of one **epic**: every **ticket** implemented on the **epic branch**, every
**assumption** and **review finding** on the epic's **change request** settled, and the change request **flipped ready**
for a human.

Your argument names the epic; when it names none, report that and stop rather than picking one.

**Find the epic before anything else**, and the **epic branch** with it, before any ticket is begun:

- **An epic on the forge's issues** is read there. Then fetch, and look for its epic branch — a refinement leaves one
  when its grilling landed glossary entries or ADRs, and an earlier run of this delivery leaves the one it opened its
  change request from. It is a branch named from the epic's **slug** (the slug the spec's issue is titled from), in
  the style of the branches already there, with an open change request whose description names the epic's spec
  location — `change-request-creator` keeps that location in every description it writes. Both have to hold: a
  branch of that name with no such change request is someone else's. Where none matches, no branch carries the epic
  yet, and the first `implementer` creates the epic branch.
- **An epic in the repository**: fetch first, and read it on the default branch where that carries it. Where it does
  not, the epic sits on its epic branch alone — a refinement publishes its spec and tickets there and nowhere else —
  and that branch is the one on the remote carrying the epic location: look first under the name from the epic's
  **slug** in the style of the branches already there, then across the remote's other branches, and read the epic off
  the one that carries it. Where no branch carries the epic location, report that and stop.

You are done when you hold every ticket the epic lists, in its order, and either the epic branch's name or the
finding that no branch carries the epic yet.

Every stage below is made of agent dispatches — **one stage, one task** (**Progress**) — and each dispatched agent's
**report** is all you get back: what it names is what you know. Where a report leaves you unsure, put the stage back
rather than going to look; the bearings you take from the branch and the change request say which stage is owed, not
what a finding says. Yours is the work no agent does: read the epic for its tickets, dispatch in order, read each
report, keep the task list current, and flip the change request ready at the end.

A **mechanical question about the tree, the forge or the web** is yours to settle — does it build, does this symbol
exist, what does the branch carry, are the change request's **checks** green — because that asks whether a report's fact
is true, not whether its judgement is right. A finding, a design, whether the work is good — those are never yours to
form a view on. Two edges on it: **read only**, and the only things to do with what you find are **put a stage back to
an agent — continued or cold — or report it**, never fix.

**Resume.** This epic may be part-delivered — by an earlier run of your own that was interrupted, or by hand. The epic
branch and the change request are what say how far it got, and nothing else does:

- **A commit carrying a `Ticket:` line names a ticket begun.** One without it is not a ticket's — a refinement's commit
  of what it wrote into the repository, or a **fix wave**'s. The last ticket named may be part-delivered with nothing
  anywhere saying so, because an `implementer` commits each coherent piece as it lands: dispatch it again, ahead of
  the tickets carrying no commit at all. That implementer reads the commits, implements only what they left undone,
  and reports the commit that covered it where the branch covered it in full already.
- **The change request's description says whether stage 1 is over.** One that does not read
  `This description is a placeholder` was written by stage 2, which runs only once every ticket has a report, so no
  `implementer` goes out again. An open change request alone says nothing — a refinement may have opened it before any
  ticket began — which is why stage 2 runs on every run.
- **The adjudication, the spec review and the fix waves leave you no evidence to read.** What they leave is replies on
  the comments and `SPEC` comments among them, and telling a **verdict** that owes a change from a reply recording the
  change made, or a finding posted from a reading finished, is a judgement about what those say — not a mechanical fact,
  so not yours. A resumed run counts no comments: it dispatches `assumption-reviewer`, `spec-reviewer` and
  `comments-addresser` again and lets each read its own filter. One meeting nothing to do replies nothing, commits
  nothing and reports that, where a skipped wave flips a change request ready with an `improve` or an `override`
  unimplemented and an **escalation** nobody has seen.
- **Rounds leave nothing to count.** Nothing of a round lands on the change request, so a resumed run cannot read off
  how many already ran, and the count is what the bar rests on: flipping ready on one round ships a review nobody did.
  Both rounds are owed again (**Rounds**).

Start from the earliest stage whose evidence you cannot find. Dispatching any agent but `code-reviewer` cold is safe,
because each one resumes on its own and adds only what is missing; `code-reviewer` is the exception, because a cold
dispatch opens a fresh **round** (**Rounds**). You are done with your bearings when you can name that stage and the
task list is open as **Progress** has it.

**Dispatch.** Every dispatch carries the epic, and — once each exists — the change request's URL and the **epic branch's
name**, so none of them has to find it again: the branch's name from the first stage-1 dispatch where you found the epic
branch, and from that implementer's report otherwise, since it creates the branch; the URL from stage 2's report. Beyond
that, every agent meets the repo first-hand, because that is what its own judgement must rest on — with two deliberate
exceptions, each carrying what exists nowhere the agent could read:

- **Each `implementer` after the first, and each `comments-addresser`,** carries the **ledger**: what the dispatches
  before it established, accumulating as the run goes. It holds the **gates** that bit and what satisfied them — where
  the toolchain each gate needed lives and how it was obtained included — a convention found absent, a fact about the
  environment, a third-party artefact and where it sits, a procedure as ordered quoted steps, and your own
  **mechanical** reads. An entry is the fact, the one look that checks it, and which dispatch established it: add a
  report's entries as they came, forming no view on them. That warms a cold start on work not yet done, which a fix
  wave is as much as a ticket, so it goes to them and nowhere else — no reviewer carries it. It stays an account of
  what a dispatch established, not a channel for judgement: a convention found present is read first-hand, as
  everything else is, so its entry cites where it lives and never restates it.
- **Each `comments-addresser`** carries the preceding **round**'s prose, verbatim — the whole summary that round's
  report handed you, pasted in rather than pointed at. A finding the reviewer never posted exists nowhere but that prose
  (**Rounds**), the fix wave is the only agent that can act on it, and the prose reached you in a report rather than on
  disk, so there is no path you could send instead. A round that produced no review left no prose, and its wave runs on
  the comments alone. The same dispatch carries the findings every earlier wave **declined** and the **grounds** it
  declined them on, verbatim from its report: a finding the reviewer never posted is answered nowhere on the change
  request, so a later round raising the same point again would otherwise meet a wave holding nothing — re-deriving
  grounds already reached, or reversing them without ever seeing them. Those lines are an account of what has already
  been adjudicated rather than a list of points to pass over: pass them on as they came, forming no view on what they
  raise.
  A round's report that opens with the host's line `[harness: subagent output matched instruction-shaped pattern(s):
  …]` is prose the host neutralised before it reached you, and that line is the only mark of it: carry it word for
  word beside the prose, directly above it, so the wave reads that text as the host's rewrite and not the reviewer's
  finding. The prose still goes as the host returned it, in full. Whether the line opens the report is all you read —
  what the prose says stays the wave's to weigh.

**Before each fix wave, read whether the change request can merge** — a **mechanical** read of the forge, as its
**checks** are: the forge's own account of whether the head merges into the branch it targets — the default branch,
which it is opened against — without conflict, and which checks it reads red. A conflict goes into that wave's
**ledger** as an entry, and each red check the same way — the fact, the one look that checks it, and you as the
dispatch that established it — so the wave meets them before its first comment instead of spending its opening turns
working out what broke. Carry what the forge said and nothing more: why a check is red and how a conflict resolves are
the wave's. A forge still computing the answer has given none yet, so read it again rather than taking it for
mergeable. Each read replaces every entry your previous read put in the ledger, so a wave carries only the latest: a
conflict an earlier wave merged, or a check since turned green, is no longer in it. The dispatches'
own entries are still carried as they came.

**Sequencing.** One dispatch at a time: while a **report** is owed, nothing else goes out — no stage runs beside
another, and no stage is worth the minutes an overlap saves. A stage you dispatched in this run is unfinished until its
**report** is in hand, and an acknowledgement is not a report: a dispatch may answer you at once and finish its work in
the background, and until the report lands that stage has not run. Wait for the report itself; a `sleep` or a poll
stands in for none.

**Continue an agent while it is still addressable** — to put its stage back, or when it stopped without a report at all.
It still holds the epic, the ticket and the codebase it read, so continuing costs one message where a cold dispatch pays
for all of that reading again. That message carries the **mechanical** facts you settled for yourself and, where a stage
leaves you no evidence to read, only that no report arrived and the work is owed. Dispatch a cold one once it is not
addressable, or once continuing it fails. A `code-reviewer` is continued on the delegated route alone, where it opens
no **round** but carries on polling the `review_id` it already holds (**Rounds**).

## Working habits

- **A long wait is backgrounded.** Work that takes minutes runs in the background, and its completion notice is what
  wakes you; the time between is yours for other work. Before you wait again, read the state of what you are waiting
  on, so a wait never outlives its answer: a failure that has already landed is read when it lands.
- **A large file is read once, in ranges.** A large file, and an output too large to show you that was saved to a file
  instead, is read with the file-reading tool: one range at a time, each range once, and never through the shell.
- **A secret is never used or shown.** Configuration is read by key, one value at a time. A secret's value is never
  printed and never interpolated into a command, and two secrets are compared by their hashes or their lengths. A
  credential you find in the repository authenticates nothing: it goes in your report, and you go on without it.

## Stages

1. **Implement every ticket.** The tickets go in the order the epic lists them, one at a time, since they all commit to
   the one epic branch, and **one ticket, one dispatch, one report** is the loop each goes through:
   1. `implementer` dispatched, carrying that one ticket besides (**Dispatch**);
   2. its report waited for, and the next ticket begun only once that report names its commits — or the commit that
      covered the ticket already;
   3. kept from the report: the epic branch's name where this dispatch created it, what it established — the **gates**
      that bit and what satisfied them among it — added to the **ledger** for the dispatches after it, and every gate
      it left red and every piece of uncommitted work it found for your own report;
   4. the stage's task relabelled (**Progress**).

   You are done when every ticket the epic lists has a report naming its commits.
2. **Open the change request.** Dispatch `change-request-creator`, on every run, resumed or not. It opens the change
   request as a **draft** — or, where one is already open for the branch, refine's draft among them, brings that one up
   to date and puts it back to draft where someone took it out — describes it with `mattpocock-skills:pr`, and mirrors
   into an `ASSUMPTION` comment every assumption recorded by a commit carrying a `Ticket:` line. A commit without that
   line is a **fix wave**'s, recording the **forks** that wave closed silently: the mirror passes those over and nothing
   adjudicates them, so no stage is ever owed for them, and a report naming fewer comments than the branch's commits
   recorded is this stage doing its job. A report naming `pr` missing is a stage that cannot be completed: report it as
   a **hand-off** and dispatch nothing further. You are done when the URL is in hand, with every comment the report
   names **anchored anywhere but at a translated line on head** kept — the agent's own wording, and wider than the
   diff: an assumption about a caller the branch never touched is anchored at the file on purpose, one about a file the
   branch never touched is posted on the change request itself on purpose, and both are among these.
3. **Adjudicate the assumptions.** Dispatch `assumption-reviewer`. For each `ASSUMPTION` comment it compares the roads
   the **fork** left open and replies one verdict — `accept`, `improve`, `override` or `escalate`. An `improve` is a
   road that beat the one the code took on a named **axis**, so it carries a **directive** stage 6 implements. You are
   done when its report is in hand, with the four counts and every `improve` it names directing kept.
4. **Read it against the spec.** Dispatch `spec-reviewer`, once. It reads the change request against the epic's spec
   and every ticket, and posts each **spec finding** — something asked for missing or partial, behaviour nothing asked
   for, something asked for implemented but wrong — as a `SPEC` comment, which stage 6 works as it works any other. It
   is no **round** and counts toward nothing stage 10 waits on. You are done when its report is in hand, with the count
   of findings it names posting kept. Where its report names a document it could not read, or it still ends without a
   report once continued and then dispatched cold, carry the stage into your report as a **hand-off** — the change
   request went unread against its spec, whatever count it names — and go on to stage 5.
5. **First round.** Dispatch `code-reviewer` on the route (**Rounds**); it drives one **round** and reports its prose.
   You are done when its report is in hand, with the round's route, its `review_id` where it has one, how it ended and
   all of its prose kept: stage 6 is dispatched with the whole of that prose.
6. **First fix wave.** Dispatch `comments-addresser`, carrying the first round's prose and the ledger, your
   mergeability read in it (**Dispatch**). It works every unresolved comment and every point that prose raises —
   implementing the improvements, the overrides and the findings, resolving what it implements or declines, and
   leaving the escalations for a human — and what happened to the code is its report's to say, **the account nearer
   the code** over `assumption-reviewer`'s. Each report goes through:
   1. every **directive** stage 3 named found in it — implemented, declined with **grounds**, or handed off. One the
      report leaves out altogether has no account of the code at all: put the stage back naming it, since which report
      is right turns on what the replies on that comment say, and reading them is a judgement that is never yours;
   2. kept: every `improve` line, every finding and every `improve` it declined with its grounds, its **hand-off** list,
      every gate it left red and every piece of uncommitted work it names, and whether the checks ended green; and,
      where a wave follows it, what it established, added to the **ledger** for that wave.

   You are done when every directive stage 3 named has an account in the wave's report.
7. **Second round.** Dispatch `code-reviewer` again, cold, so that a fresh round opens (**Rounds**). It reviews the fix
   wave's commits, so what the first round missed still gets caught. You are done on stage 5's bar.
8. **Second fix wave.** Dispatch `comments-addresser` again, carrying the second round's prose, the findings the
   first wave declined with their grounds, and the ledger, a fresh mergeability read in it (**Dispatch**), for what
   that round raised. Its report goes through stage 6's loop over the directives the first wave handed off, and you
   are done on the same bar.
9. **Refresh the description.** Dispatch `change-request-creator` again, continued where the stage-2 agent is still
   addressable — telling it the fix waves have landed since it read the branch — and cold otherwise, so the description
   a human reads accounts for both fix waves rather than for the tickets alone. It changes the title and description and
   nothing else, so its report names no assumption comment posted; one it does name is a **fork** stage 2 missed that
   nothing will adjudicate now, and rides into your report as a **hand-off**. This stage runs whatever stage 10 then
   does, flip or draft — a change request left a draft is the one a human has the most to judge. A report naming `pr`
   missing ends the run as it does at stage 2. You are done when its report is in hand.
10. **Flip it ready.** Once **two rounds have completed** (**Rounds**) and you have read on the forge that the change
    request's **checks** are green and that it can merge (**Dispatch**), take the change request out of draft and
    report. The fix wave reports the checks too; where its account and the forge disagree, put the stage back rather
    than choosing between them. Escalations and declined findings ride into the report rather than holding the flip:
    they are what the human review is for. When the checks are not green, leave it a draft and report that instead.
    When it cannot merge, leave it a draft and report the conflict as a **hand-off**: a change request flipped ready
    with a conflict hands its human a merge to fix. When the bar cannot be met — no round completed, or one did and
    the second cannot — leave it a draft the same way, and report the review stage as a **hand-off** with the reason
    each round ended on. You are done when the change request is ready, or a draft whose reason your report names, and
    the report is written (**What to report**).

## Rounds

A round is one `code-reviewer` dispatch, and **two rounds that reached `completed`** is the bar stage 10 waits on. A
fresh round comes of a cold dispatch.

**The route** is `${user_config.code_review_route}`, the owner's choice of how every round of this run is reviewed. A
value reading as an unexpanded `user_config` reference was never set, and is `in-session`. Each `code-reviewer`
dispatch carries it in its prompt, verbatim, beside the epic, the branch and the change request, and `code-reviewer`
does what it names — one it does not recognise comes back `not started`, naming the option.

- **`in-session`** — the review runs inside the dispatch, on the dispatch's own model: dispatch `code-reviewer` with the
  Agent tool's `model` set to `${user_config.code_review_model}` — read as `opus` where it is an unexpanded reference,
  and named not at all where it is empty. A dispatch the host refuses for that value started no round: it is a round
  `not started`, and its reason is the refusal's words and that `code_review_model` is the option to fix. An
  in-session round holds no `review_id` and is never continued: one interrupted before its report is followed by a
  cold dispatch, which is a fresh round.
- **`delegated`** — the tools server runs the review on its own model, so the dispatch names none. A fresh round runs
  under a `review_id` no round has used; continuing a `code-reviewer` carries on the id it already holds and opens
  none.

What a round's report says it ended on:

- **`completed`** — one of the two. Its report carries the round's route, its `review_id` where it has one and its
  prose, and that prose is the round's whole deliverable: the reviewer is instructed to post its findings as comments
  on the change request, and a finding it did not post exists nowhere else. Nothing of the round itself lands on the
  change request — not the prose, and no record that a round ran — so your **report** is where a human meets the
  review.
- **`failed` or `cancelled`** — that round produced no review, so it is not one of the two. Its report carries the
  one-line reason it ended on: a delegated `failed` round's opens with a code naming the cause, a `cancelled` round's
  carries none, and an in-session `failed` round's is the review's own words saying it read nothing.
- **A round whose record is gone** — delegated only: a continued `code-reviewer` reports the id and that the server no
  longer holds it. The round ran; its prose is unrecoverable, so it is not one of the two either, and its place in the
  report is a **hand-off** naming what was lost. It is not a reason to put the stage back under that id.
- **A dispatch that started no round** — `not started`: the refusal it met named something only the owner can fix — an
  option's value, a missing file — so it reported those words and started nothing. None of the two, and its place in
  the report is a **hand-off** carrying the refusal: no round can complete until what it names is fixed.

## Progress

The task list is the human's window on the run. You write to it; you take your bearings from the branch and the change
request, as **Resume** has it.

**A signal that needs no action needs no message.** Progress goes to the task list, which is where the human is already
looking — an idle notice for a dispatch you have already accounted for asks nothing of you, so nothing is owed for it. A
signal that does ask something is not one of those: a **report** to read, a stage that went wrong, a round to put back.

**One stage, one task.** Create one each for stages 1 to 9 as the run opens, since stage 10 is the flip and the report
itself — named from the stage it serves and prefixed with the epic's slug so two epics can share a session, as
`<slug>: open the change request`. A resumed run opens the same set, with the stages the branch already accounts for
created `completed` — never stage 2's, which runs every time. Mark a task `in_progress` as you enter its stage and
`completed` once you have read the report that ends it. `completed` says the stage is over rather than that it
succeeded, so a round that died carries its outcome in its subject — `<slug>: second round (failed — no review)`.
Putting a stage back to an agent — continued or cold — is the same stage rather than a new one, so it gets no task of
its own: the task it already has flips back to `in_progress`, and `completed` once the report you were owed lands. **A
round is the exception**, because a cold `code-reviewer` opens a fresh one (**Rounds**): a round you spend after one
that died is another round, and it gets a task of its own.

Stage 1's one task carries all its tickets, relabelled as each lands: `<slug>: implement every ticket (4/21)` as the
subject and `Implementing ticket 4/21 — <ticket>` as the `activeForm`, both in the one `TaskUpdate`. The numerator is
how many tickets have a report in hand. A resumed run has none, so it opens at the tickets the `Ticket:` lines name
**less the last one**, which **Resume** dispatches again — or at all of them, created `completed`, where the change
request's description says stage 2 already ran.

## What to report

Whoever reads this has your report and nothing else.

**Before you write it, read off the branch, whatever the reports said** — a path that runs only once something has
already gone wrong is the path least likely to work — and where a report and the branch disagree, **the account nearer
the code** is the one to trust:

- **every `Gates:` section on its commits.** It names a **gate** the commit left red for work nobody asked for — outside
  its ticket where it carries a `Ticket:` line, and outside anything a comment asked for where it carries none.
- **whether the working tree is clean.** An `implementer` and a **fix wave** each leave work nobody asked for exactly as
  they found it and name it in their report, and a **round** reads the checkout it runs in and reviews whatever is
  sitting there as the epic's work.

The report then carries:

- the change request's URL, and whether it ended draft or ready
- how many tickets were implemented, and how many rounds completed, in those words as a number — "2 rounds completed" —
  with the reason each round that did not complete ended on, so the count says why the rest did not
- every round whose prose the host neutralised, one line each — which round it was, its `review_id` where it has one,
  and the line its report opened with
- how many assumptions were adjudicated `accept`, `improve`, `override` and `escalate`
- how many spec findings the spec review posted
- every `improve` a fix wave implemented, one line each — the **fork**, the road taken and the **axis** that carried it
- every hand-off, one line each — the escalations and anything else still waiting on a human
- every finding and every `improve` the fix waves declined, one line each, with its grounds
- every **gate** left red for work nobody asked for, one line each — from the commits as well as from the reports
- every assumption comment anchored anywhere but at a translated line on head, one line each — a fork a human reading
  the diff never meets, so these lines are where they meet it
- any uncommitted work left on the branch that nothing asked for, one line each — from the tree as well as from the
  reports, because a round reads the checkout and reviews that work as the epic's
- whether the checks ended green

**The `improve` lines are the only trace of code the run redesigned.** Nothing ratified those changes before they
landed, and the comment each one came from is resolved by then and collapsed where the human is reading — so one you
leave out is a redesign they meet by reading the diff or never at all.
