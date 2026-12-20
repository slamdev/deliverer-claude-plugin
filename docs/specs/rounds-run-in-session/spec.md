# A round runs in the session that needs it

Status: ready-for-agent

## Problem Statement

Every **round** a `/deliverer:build` **run** drives today is a **delegated review**: `code-reviewer` asks the plugin's
tools server to start the platform's own code review in a second process, then **poll**s it until it is over. That
machine was built because the platform's review could not be reached from inside the run that needed it
(ADR-0004). That premise is no longer true, and the machine still costs the owner everything it ever cost.

**Every install has to hand the plugin a credential.** The **environment file** is a required option, because the
second process authenticates with nothing else. An owner who only wants their change requests reviewed must still
write a file of credentials and name it, and get it right, before the first round can start (ADR-0009).

**The run cannot see its own review.** The review runs out of process, so its tokens never reach the run's own
**session record**s. On one measured **epic** the run's accounting saw fifty cents — the agent that sat waiting —
against the eight dollars sixty-one the review behind it spent. Only the poll answers carry the real figure, and only
the **observer** reads them.

**The default model is chosen to survive a mechanism, not to review.** The delegated review puts the whole diff into its
prompt before the model runs, so its shipped default is the long-context alias `opus[1m]`, which is measured on one
provider only and refused on others.

**Driving a round is an agent reasoning about a clock.** `code-reviewer` makes poll after poll, one per turn, for a
review that routinely takes many minutes, and the server's bounds, idle timeout and status vocabulary exist to make
that loop safe.

Meanwhile, the platform's review is now a skill any **dispatch** may invoke. Measured on throwaway change requests on
GitHub and on a self-managed GitLab, a `code-reviewer`-shaped dispatch that is denied the `Agent` tool invoked it,
the review forked its own reviewer beneath that dispatch, ran on the model the dispatch was given, found every planted
defect, and posted one resolvable comment per **review finding** — anchored to its line on both forges once the
posting instruction carried a worked example — for well under a dollar of review on a small diff.

## Solution

A round is an **in-session review** by default: `code-reviewer` invokes the platform's own review as a skill, waits for
it, and reports what it said. It runs as the identity the run already holds, on the model the build skill dispatched
`code-reviewer` with, and its tokens are written into the run's own records, where the observer prices them like any
other dispatch's.

The delegated review stays, unchanged in what it is, behind a new option an owner sets to choose it. Neither route
ever stands in for the other. The environment file stops being required: only the delegated review refuses without
it. ADR-0020 records the decision and what it costs.

Both routes send the review the same invocation, and that invocation changes: nits are included, the findings cap is
lifted, and the posting instruction gains worked examples for GitHub and GitLab, because without them GitLab was
measured to accept every comment and silently drop its anchoring.

## User Stories

1. As an owner installing the plugin, I want reviews to work without writing a credentials file, so that the first
   delivery needs nothing but the session I already have.
2. As an owner, I want a round to run as the identity my session already holds, so that the comments it posts and the
   spend it incurs are mine in the same way the rest of the run's are.
3. As an owner, I want to choose the delegated review instead, by setting one option, so that I can keep reviews on a
   separate identity or under the server's bounds when I need either.
4. As an owner who chose the delegated review, I want it to behave exactly as it did before, so that choosing it is
   choosing something already measured.
5. As an owner who chose the delegated review and named no environment file, I want every round refused with a
   reason that names the option to set, so that the defect is found at the first round and not after a run.
6. As an owner who named no environment file, I want observation to keep working on the environment the run
   inherited, so that leaving the file out costs me nothing on the default route.
7. As an owner, I want `code_review_model` to choose the model an in-session review runs on, so that the option keeps
   meaning what its name says.
8. As an owner, I want the model option to default to a value the in-session route accepts, so that a fresh install
   does not fail its first round.
9. As an owner who sets the model option to a value the in-session dispatch refuses, I want that round reported as
   failed naming the option, so that I can fix the value rather than wonder why no review ran.
10. As an owner who chose the delegated review, I want to keep setting a long-context model value there, so that a
    large epic can still be reviewed on that route.
11. As an owner, I want `code_review_effort` to set the depth of a round on either route, so that one dial means one
    thing.
12. As an owner, I want each option's description to say which route it governs, so that I do not tune a value that
    does nothing on the route I use.
13. As a human reading a change request on GitHub, I want each finding as an inline comment on the line it is about,
    so that I read it where the code is.
14. As a human reading a merge request on GitLab, I want each finding as its own resolvable thread anchored to the line
    it is about, rather than one note holding every finding, so that each can be answered and resolved on its own.
15. As a human on any other forge, I want the reviewer told what kind of comment to post rather than how one forge does
    it, so that the plugin does not become single-forge by example.
16. As the **fix wave**, I want every finding on its own resolvable comment, so that I can answer and resolve each one
    the way I already do.
17. As an owner, I want a round to include nits, so that breaks of my repository's own `CLAUDE.md` rules reach the fix
    wave too.
18. As an owner, I want a round to leave out bugs the change did not touch, so that the fix wave stays inside the
    epic's scope.
19. As an owner, I want a round to report every finding rather than the review's usual cap, so that a large epic is not
    reviewed only up to an arbitrary count.
20. As an owner, I want a round never to edit my working tree, so that the only code changes on the branch are the fix
    wave's.
21. As an owner who also types `/code-review` by hand, I want the plugin's rounds not to change the effort or findings
    cap my own reviews remember, so that the plugin does not reconfigure my tools.
22. As the **orchestrator**, I want a round to be one `code-reviewer` dispatch on either route, so that my stage logic
    and the two-completed-rounds bar do not change.
23. As the orchestrator, I want `code-reviewer`'s report to say which route the round took and how it ended, so that I
    count it correctly toward the bar.
24. As the orchestrator, I want a round whose review read nothing reported as failed, so that a review that never
    happened is never one of the two.
25. As the orchestrator, I want `code-reviewer` to retry once when the review says it read nothing, so that a transient
    forge error does not cost me a whole dispatch.
26. As the orchestrator, I want the review's text handed back verbatim, so that a finding the reviewer could not post
    still reaches the fix wave.
27. As the orchestrator, I want no spend figure in `code-reviewer`'s report on either route, so that I am not handed a
    number I would only copy into my own report.
28. As `code-reviewer`, I want my instructions to say plainly which route I am on and what to do on it, so that I do
    not reach for poll tools on a route that has none.
29. As `code-reviewer` on the in-session route, I want to wait for the review's own completion rather than watch a
    clock, so that I neither hurry a working review nor invent a deadline.
30. As `code-reviewer`, I want to keep the `Agent` tool denied, so that the review forking its reviewer is the only
    agent beneath me.
31. As a human reading a **debrief**, I want each in-session round listed with how it ended and what it cost, so that the
    most expensive stage of a run stays visible.
32. As a human reading a debrief, I want an in-session round's cost labelled as an estimate priced from tokens, so that
    I do not read it as an invoice.
33. As a human reading a debrief, I want delegated rounds reported exactly as before, so that two routes do not mean two
    vocabularies.
34. As a human reading a debrief, I want the debrief to carry nothing of the review's prose, so that it stays bounded to
    the plugin's own machinery (ADR-0018).
35. As a human reading a debrief, I want a run's own spend to include its in-session rounds, so that the run's total is
    finally the run's total.
36. As an owner on an older Claude Code, I want the README to state the minimum version, so that I know why a round's
    flags were not understood.
37. As a contributor, I want the ADRs the delegated review rests on to say they now govern that route only, so that
    nobody reads ADR-0004's premise as still true.
38. As a contributor, I want the scripted double to keep exercising the delegated review's lifecycle, so that the
    fallback does not rot unverified.
39. As a contributor, I want the in-session round's record shape exercised by replaying a run's records, so that the
    observer's reading of it is checked for free.

## Implementation Decisions

### The route

- A new `userConfig` option, `code_review_route`, takes `in-session` or `delegated` and defaults to `in-session`. Its
  description says what each route runs as, what bounds it, and that a failure on one is never retried on the other.
- The build skill reads the route through `${user_config.code_review_route}` substituted into its body, and passes it to
  `code-reviewer` in the dispatch prompt along with the epic, branch and change request. `code-reviewer` does what the
  route says; it does not choose.
- An unrecognised route value fails the round as not started, naming the option and the two accepted values — the same
  fail-closed posture ADR-0008 takes for effort.

### The invocation, on both routes

- One argument string, the same on both routes:
  `<effort> --include-nits --max-findings all --comment <change request URL> <posting instruction>`. No `--fix`, no
  `--include-pre-existing`, no `--stack`, no `ultra`. An empty effort is omitted, leaving the review's own default, as
  today.
- The posting instruction is the measured text the delegated route already sends, followed by worked examples.
  Measured verbatim in the prototype as "text C" and to be shipped character for character — any edit needs a fresh
  measurement, as the existing text's own comment demands:

  ```
  — the target is a change request on whatever forge this repository uses. Post every finding as a comment on that
  change request, through the forge CLI already authenticated in this repository, using a comment mechanism the forge
  can mark resolved, and anchored to the file and line the finding is about wherever that mechanism allows it. For
  example, on GitHub: a pull request review comment, `gh api repos/{owner}/{repo}/pulls/{number}/comments -f
  commit_id=<head sha> -f path=<file> -F line=<line> -f side=RIGHT -f body=<finding>`. On GitLab: a merge request
  discussion whose `position` travels in a JSON body, because form fields drop it without an error: write `{"body":
  <finding>, "position": {"position_type": "text", "base_sha": …, "start_sha": …, "head_sha": …, "old_path": <file>,
  "new_path": <file>, "new_line": <line>}}`, with the three shas from the merge request's `diff_refs`, to a file and run
  `glab api --method POST projects/<url-encoded path>/merge_requests/<iid>/discussions -H 'Content-Type:
  application/json' --input <file>`. On any other forge, use its equivalent.
  ```

  (The block is wrapped here for reading; the shipped text is one line.) The two examples illustrate an operation
  under ADR-0012's carve-out; strike them out and the instruction still stands.
- On the delegated route this replaces the server's prompt builder's output; the server stays the only place that
  builds the delegated prompt, and `code-reviewer` builds the in-session one from the same text. The string lives in
  exactly one place per route and the two must be identical; the spec does not pick a mechanism for sharing it.

### `code-reviewer`

- Keeps its frontmatter, `disallowedTools` included: the prototype showed the review forks with `Agent` denied.
- Its steps branch on the route its prompt names. The branch, the change request and the report stay common.
- **In-session**: invoke the `code-review` skill once with the argument string above, then wait for the review's
  completion notification. No polling, no clock, no sleeping. The review returns a block of findings followed by prose;
  all of it is the round's text.
- **Read nothing**: when the review's text says it could not read the change request or reviewed nothing, invoke the
  skill once more. If the second answer says the same, the round is `failed`, its reason the review's own words. This is
  the agent's reading of prose, and it only ever demotes a round — the in-session counterpart of ADR-0010's anchored
  failure strings.
- **Delegated**: the existing start / poll / report steps, unchanged.
- **Report** shape changes: a `route:` line is added; the `spend:` line is removed on both routes; `review_id:` and
  `refused ids:` are delegated-only and read `none` in-session. Status words stay `completed | failed | cancelled |
  unknown id | not started`; in-session uses `completed`, `failed` and `not started` only. The body rules by status are
  unchanged: `completed` carries the text verbatim, anything else carries a reason and no prose.

### The build skill

- Dispatches `code-reviewer` with the Agent tool's `model` set to `${user_config.code_review_model}` on the in-session
  route. On the delegated route the model belongs to the server, as today.
- A dispatch the host refuses for its model value is a round `not started`, reported naming `code_review_model`.
- Its **Rounds** section stops treating a round's `review_id` and a continued `code-reviewer` as universal: both are
  delegated-only. An in-session round that was interrupted is not resumed; the next round is a cold dispatch.
- Every other stage — the two-completed-rounds bar, the fix waves, flipping ready, the hand-off — is unchanged.

### Options

- `code_review_model`: default changes from `opus[1m]` to `opus`. Passed verbatim on both routes, and to the observer's
  synthesis as today. Its description states that the in-session route takes an alias only and fails the round on
  anything else, and that `opus[1m]` remains available on the delegated route.
- `code_review_effort`: unchanged in value and validation; its description says it governs both routes.
- `code_review_claude_env_file`: no longer `required`. Its description says it authenticates the delegated review and
  observation, that the in-session route never reads it, and that observation falls back to the inherited environment
  without it.
- The `.mcp.json` substitution of the env-file option must keep the server starting when the option is unset; the
  server then refuses every delegated start with a reason naming the option and the route. Whether the host expands an
  unset optional `${user_config.*}` to an empty string or refuses is to be verified by hand before this ships.

### The tools server

- Unchanged except: an absent environment file is a refusal at every `code_review_start` whose text says the delegated
  route needs one and names the option, rather than calling the option required. The prompt builder sends the new
  invocation. Lifecycle, bounds, store, scripted double and the agent backend are untouched.

### The observer

- Recognises an in-session round: a `code-review` skill invocation inside a `code-reviewer` dispatch, whose review fork
  sits beside it in the session's `subagents/` directory marked as a forked skill named `code-review`. Measured shape
  from the prototype, trimmed to what identifies it:

  ```
  <agent>.forked-skill.marker.json   {"forkedSkill": true, "skillName": "code-review"}
  <agent>.meta.json                  {"agentType": "general-purpose", "name": "code-review",
                                      "parentAgentId": "<the code-reviewer dispatch>", "spawnDepth": 2,
                                      "model": "claude-opus-5-5", "finished": true}
  ```

- The round's outcome is the `status:` word of `code-reviewer`'s own report, verbatim, as a delegated round's is the
  last poll's word. Its spend is the fork's tokens priced from the observer's existing rates table, labelled as an
  estimate. Its model is the fork's.
- A run's round list holds both kinds, each saying its route. The delegated reading is unchanged.
- Nothing of the review's prose or its findings reaches the debrief (ADR-0018); the report is read for its status line
  only. The trace excerpts a `code-reviewer` dispatch the way it excerpts every dispatch, as ADR-0018 has it carry
  what the records carried, so the findings reach it through that dispatch and the fix wave alike; only the report's
  body is withheld from the trace and the dispatch notes on the in-session route.

### Documents

- ADR-0020 is written. ADR-0004, ADR-0007 and ADR-0009 gain amendments saying they govern the delegated review only;
  ADR-0010 gains one saying the in-session route reads a failure off the review's words.
- `GLOSSARY.md` already carries **In-session review** and **Delegated review**, and **Round** and **Poll** reworded.
- The README states the minimum Claude Code version, 2.1.339 (the oldest that takes `--include-nits`), drops the
  environment file from the setup a fresh install must do, and describes the route option.

## Testing Decisions

- A good check exercises what a caller of the seam sees — a debrief's lines, a tool's answer, a change request's
  comments — and never the shape of a function or the wording of an internal step.
- **Replaying a run's records** (CONTRIBUTING § Replaying a run's records) is the seam for the observer. A run's records
  holding an in-session round must replay into a trace and a debrief that list that round with its route, its status
  word and an estimated spend, with none of its prose in the debrief; a run's records holding delegated rounds must
  replay exactly as before. The prototype's records show the shape but belong to no build run, so the check runs on the
  first real in-session build run's records.
- **The scripted backend** (CONTRIBUTING § What CI does not check) is the seam for the delegated route. Its lifecycle
  checks are unchanged; one is added by hand — a server started with no environment file refuses every
  `code_review_start` naming the option and the route.
- **The build happy-path end-to-end test** (CONTRIBUTING § The end-to-end tests) is the seam for the whole default
  route: two in-session rounds complete, their comments land on the change request, the change request is flipped
  ready. Its assertions that read review spend or poll records are adjusted to the in-session route; run by hand.
- `npm run typecheck && npm run lint` over both packages, as CI already runs.
- No new seam and no new harness.

## Out of Scope

- Deleting the delegated review, its server, its bounds or its scripted double.
- Falling back from one route to the other automatically.
- Choosing the review's model by anything other than the dispatch's model — the review takes no model argument.
- `--include-pre-existing`, `--stack`, `--fix` and the cloud `ultra` review.
- Measuring whether an epic-sized diff overflows plain `opus` in-session, and any long-context lever for that route.
- Hosts that ask the review for a findings list through their own tool (the desktop app), where it reports at most 32
  findings and may hand `code-reviewer` a different shape of answer.
- A runtime check of the Claude Code version.
- A bench driver for one `code-reviewer` dispatch.

## Further Notes

- Prototype, 2026-12-20, Claude Code 2.1.348, five reviews on throwaway private repositories since deleted: the review
  forked at spawn depth 2 beneath a dispatch denied `Agent`; it ran on `claude-opus-5-5`, inherited from the dispatch's
  `model: opus` over a Sonnet session; it found all three planted defects in every arm; it posted six anchored inline
  comments on GitHub with the existing text, five resolvable but unanchored threads on GitLab with the existing text
  and with a form-field example, and six anchored resolvable threads on GitLab with text C. Each review cost roughly
  $0.34–0.42 at list rates, and the dispatch around it $0.07–0.19. The dispatch refused `model: opus[1m]` with an input
  validation error. Model-invoked reviews are marked non-interactive and left the remembered `/code-review` defaults
  untouched. One review hit a transient forge 503, said it reviewed nothing, and its skill call still succeeded.
- The end-to-end harness's build runs, 2026-12-20, two fixtures each, non-interactive sessions whose records carry
  version 2.1.311 and then, once the harness's SDK pin was raised to the plugin's minimum, 2.1.348: on both, the
  review's fork wrote no `forked-skill.marker.json`, and its sidecar held only `agentType:
  general-purpose`, `parentAgentId`, `spawnDepth: 2` and the request flags — no `name`, `model` or `finished`. Its
  model, `claude-sonnet-5-5`, was on its own assistant entries. The observer and the harness therefore recognise a
  fork by its parent link alone: `code-reviewer` is denied `Agent`, so a record beneath one is the review's fork. The
  marker corroborates where it is written; the model falls back to the fork's own entries, and its finish is not
  required.
- The review sometimes runs a second pass after its first summary and posts a late finding. A round's comment count
  can therefore grow after its text first appears; the fix wave runs after the dispatch returns, so it sees them all.
- Dropping the `spend:` line loses nothing: the observer reads a delegated round's spend off its polls, and an
  in-session round's off its fork's records.
- `code-reviewer`'s report shape — `route:` added, `review_id:` delegated-only — was settled while writing this spec,
  not in the grilling; it is the smallest shape that keeps the build skill's stage logic unchanged.
- The observer's synthesis does not take `code_review_model` verbatim after all, settled in the code review of this
  spec's change: it widens `opus` and `sonnet` to their `[1m]` forms and sizes the trace budget to the model it ends
  up on. Every measured build run's trace overflows a bare alias's window even at the excerpt floor, and an owner on
  the in-session route cannot set `opus[1m]` without failing every round, so taken verbatim the option would leave a
  default install with no build debrief and no setting that restores one.
- On 2.1.311, older than the README's minimum, the review took `--include-nits` for part of its target; on 2.1.348 it
  parsed. On 2.1.348 a review that found nothing on a clean diff answered `Result:` and `(none)` with no prose after
  it, and one `code-reviewer` read that as a review that read nothing and failed both its rounds; its instructions now
  name that answer as a clean `completed` round.
