# deliverer

A Claude Code plugin that takes a feature from a rough idea to a change request that is ready for your review.

Two commands:

- **`/deliverer:refine`** — you talk the idea through with Claude, and it comes back as a written spec plus a numbered
  set of tickets in your issue tracker.
- **`/deliverer:build`** — Claude implements every ticket on one branch, opens a change request, reviews it, fixes what
  the review found, and hands it back when the checks are green.

You are needed for the conversation at the start and the merge at the end. Everything in between runs unattended.

## What you get

**From `/deliverer:refine`:**

- a spec published to your issue tracker, written from the decisions you actually made in the conversation
- one ticket per slice of work, numbered in dependency order, each sized for a single agent to pick up
- the questions the conversation deliberately left open — those stay yours to answer
- where your tracker keeps specs and tickets as files in the repository: an epic branch carrying them, with the
  glossary entries and ADRs the conversation landed, pushed to your remote with a draft change request open from it —
  visible to your team — and your checkout left on that branch
- the exact `/deliverer:build` call that delivers the epic

**From `/deliverer:build`:**

- a change request with every ticket implemented, on one branch
- the change request read once against the spec and its tickets — what is missing, what nothing asked for, and what
  looks implemented wrong — raised as comments before the first round of code review, and fixed with that round's
  findings, so the second round reads those fixes
- two rounds of code review, with the findings raised as comments where your forge lets the reviewer raise them, and
  fixed either way
- every judgement call the tickets' implementation had to make silently, raised as a comment on the change request and
  adjudicated against the roads it could have gone down instead — accepted with reasons, improved on, corrected, or
  escalated to you; improved on means another of those roads held up better under failure, under attack, at the limits
  or for whoever calls the code, and the run took it without asking you first; the fixes made after the review record
  theirs on their own commits instead, where you meet them unratified rather than adjudicated
- a description in three parts — a summary, evidence with a before and an after, and how dangerous it is to merge —
  written once the last fixes have landed
- green checks, and the change request flipped out of draft (if the checks are red it stays a draft, and the report says
  so)
- a closing report: how many tickets landed, how many spec findings were raised, how each review ended, every road it
  took without asking, what was escalated, and what was declined and why

## Requirements

- **Claude Code** 2.1.339 or later — the oldest whose code review takes the flags a round sends — and a Claude
  subscription or API credentials
- **two settings in Claude Code itself** — the todo tools on, the experimental agent teams off (see [Claude Code's own
  settings](#claude-codes-own-settings)). Without the first a run has no task list to report its progress on; with the
  second an epic's stages stop being dispatched one at a time. Fact-finding is the one thing meant to overlap: a
  refinement's interview sends its questions of fact out to be answered beside the conversation, several at once, and
  that is by design rather than a setting gone wrong
- **Node.js** 22.18+ or 23.6+, and **npm**, on your `PATH`
- a **git repository with a remote**, and the CLI for your forge authenticated (`gh` for GitHub, `glab` for GitLab) —
  the plugin works through change requests, so it has to be able to open and comment on them
- a **credentials file** only if you choose the `delegated` review route (see [Configuration](#configuration)) — the
  default route reviews as the session you already have

## Install

1. Add the marketplace and install the plugin:

   ```
   /plugin marketplace add slamdev/deliverer-claude-plugin
   /plugin install deliverer@slamdev-deliverer
   ```

   The plugin depends on [`mattpocock-skills`](https://github.com/mattpocock/skills), which Claude Code installs
   alongside it.

2. **Look over the options.** Claude Code asks for the plugin's options when you enable it, and you can change them
   later from `/plugin`. Every one has a working default or may stay unset — see below.

3. **Give it a few seconds.** The first time on a new machine, the plugin sets itself up in the background — from the
   session you installed in, or from the next one you start, whichever comes first. If a review fails before that
   finishes, starting another session fixes it.

4. **Tell the skills where your issues live** — once per repository:

   ```
   /mattpocock-skills:setup-matt-pocock-skills
   ```

   This records whether you track work in GitHub issues, GitLab issues, local markdown files or something else, so
   `/deliverer:refine` publishes specs and tickets where you actually keep them.

**A repository set up before `mattpocock-skills` v1.3 keeps its glossary in `CONTEXT.md`.** The skills now read and
write `GLOSSARY.md` and nothing else, so move it — `git mv CONTEXT.md GLOSSARY.md`, and a `CONTEXT-MAP.md` to
`GLOSSARY-MAP.md` the same way — or the next `/deliverer:refine` starts a second glossary beside it.

## Configuration

Set these from `/plugin` → **deliverer**.

**Environment file** — _optional, no default._ Path to a file in `.env` format holding the credentials the
`delegated` review and the observation of each run make their model calls under. The `in-session` route never reads
it. Read once when a session starts, so an edit takes effect in your next session. See
[The environment file](#the-environment-file).

**Code review route** — _default `in-session`._ How each review round runs.

- `in-session` runs Claude Code's own code review inside the run, as you: the identity your session already holds posts
  its comments, its spend is part of the run's, and nothing but Claude Code bounds it — a review that hangs holds its
  round until it ends.
- `delegated` runs the review in a separate process through the plugin's tools server, as the identity the
  **environment file** names, under the server's bounds: one review at a time, ended after thirty minutes with nothing
  happening or four hours in all.

A round that fails on one route is a failed round; it is never retried on the other. Any other value starts no round,
and the run's report names this option.

**Code review effort** — _default `medium`._ How deep each review goes, on either route: `low`, `medium`, `high`,
`xhigh` or `max`. Deeper costs more time and money, and raises more findings for the fix waves to work through.

**Code review model** — _default `opus`._ Which model reviews, and the model the observation's own synthesis runs on
with it — the synthesis holds a whole run, so it asks for `opus` and `sonnet` as `opus[1m]` and `sonnet[1m]`. On the
`in-session` route it takes an alias only — `opus`, `sonnet`, `haiku` — and anything else, a pinned model id or a `[1m]`
suffix, starts no round, with a reason naming this option. On the `delegated` route it is used verbatim, and `opus[1m]`
is available there: the `[1m]` suffix is the one-million-token context window, which lets the delegated review read a
large diff at all, since it puts the whole diff into its prompt before the model runs — a bare alias meets an epic-sized
change request there with a "prompt is too long" failure and no review. An alias travels between providers; the `[1m]`
suffix does not — it selects a long-context beta, measured only against the first-party provider, where it works on
`opus` and `sonnet` and is refused on `haiku`. On another provider, or on an account without that window, it may be
refused as well; a round that meets that fails with a reason naming this option. Leave it empty to take whatever your
credentials already default to on the `delegated` route, and the review agent's own model on the `in-session` one.

**Observe runs** — _default on._ Whether each run is observed and comes back as a debrief. See
[Observation](#observation) for what that means; turning it off stops the whole thing.

### The environment file

A `delegated` review runs as its own Claude agent, and so does each reading an observation makes; this file is how
they log in. An `in-session` review needs none: it runs as your session. One `KEY=value` per line; blank lines and `#`
comments are fine. Put in whatever authenticates Claude Code for you, for example:

```
CLAUDE_CODE_OAUTH_TOKEN=...
```

or an API key, or the variables for Bedrock or Vertex if that is how you are set up. Keep the file out of version
control — it holds a credential.

Leave it unset and nothing changes on the `in-session` route. On the `delegated` route every review is then refused
with a message saying that route needs an environment file and naming the option — and so is every review whose file
is unreadable, not in `.env` format, or assigns nothing — rather than quietly running as whatever identity happened to
be lying around. An observation is never refused: with no file named, or one it cannot use, it runs on whatever the
process it was started in authenticates with, and its debrief says the file was not named, or could not be used and
why.

### Claude Code's own settings

Two more settings belong to Claude Code rather than to the plugin, and `/plugin` does not reach them. Put them in your
settings file — `~/.claude/settings.json`, or a repository's `.claude/settings.json`:

```json
{
  "env": {
    "CLAUDE_CODE_ENABLE_TODO_TOOLS": "1",
    "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "0"
  }
}
```

**`CLAUDE_CODE_ENABLE_TODO_TOOLS=1`** — required. The task list is where both commands report progress, and Claude Code
leaves the todo tools off by default: without them an unattended run that takes an hour tells you nothing until it
finishes.

**`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=0`** — required. Agent teams change how Claude Code runs the agents a session
dispatches, which cuts across the orchestration both commands are built on — one stage, one dispatch, reported before
the next starts. Set it to `0` explicitly rather than trusting the default: a value from a wider settings scope, or from
your shell, is enough to turn it back on.

Both are read when a session starts, so an edit to either takes effect in your next session.

## Using it

### 1. Refine the idea

```
/deliverer:refine add rate limiting to the public API
```

Claude interviews you about the idea — what problem it solves, what it must not do, the decisions it cannot make for
you — until nothing important is left silently assumed. **Stay in the room for this part**; it is the only stage that
needs you.

Claude asks its questions as text, and you answer by typing. If you would rather pick answers from Claude Code's
question picker, say so in a `CLAUDE.md`: `~/.claude/CLAUDE.md` for all your own sessions, or a repository's
`CLAUDE.md` or `.claude/CLAUDE.md` for everyone who works in it. This clause, for example, has each round written out
first and then put to you through the picker:

````markdown
## Asking the human

Every question is written, then picked — the grilling rounds above all. First as text, in the skill's own prose format
where it has one: each question's context, every plausible answer with what follows from it, and the recommended one.
Then through `AskUserQuestion` as the answer pad: each option a short label pointing back at an answer the text spelled
out, the recommended one marked and first. Open-ended is no exemption: put the plausible answers in the options and let
the free-text escape carry the rest. Up to four questions per call, `multiSelect` when the answers are not exclusive.
````

It then writes the spec and cuts the tickets, and reports back with the questions it could not close and the command
that builds the epic.

### 2. Build it

```
/deliverer:build docs/specs/rate-limiting
```

Hand it the location the refine step reported. From here it runs on its own: ticket after ticket onto one branch, a
draft change request, review rounds, fixes, checks. The task list shows where it has got to.

When it finishes you get the change request and a report. Read the escalations and the declined findings first — those
are the places where it deliberately stopped and left the call to you.

### Stopping and resuming

Both commands can be interrupted and re-run. They work out how far the previous attempt got — from the branch, the
tickets and the change request itself — and carry on from there rather than starting over or duplicating work. The one
exception is the refine conversation: if it never reached the point of writing anything down, you get asked those
questions again.

### What still needs a human

- the interview at the start of `/deliverer:refine`
- the open questions the refinement left for you
- any assumption the run escalated instead of deciding
- the final review and merge of the change request

## Observation

Every run is observed, and what it cost you comes back as a **debrief** — a short document you can forward to whoever
maintains the plugin. It is on by default and you do not have to do anything to get one.

**What it does.** When you type `/deliverer:refine` or `/deliverer:build`, the plugin starts a separate process beside
your run. It reads the session records Claude Code already writes for every session and every agent a session
dispatches, and turns them into a debrief: what the plugin's own machinery did, how long each stage took, how many
question rounds it put to you, how long it waited on you, what the reviews ended on, and what the whole run spent in
tokens. It then reads all of that — and each dispatch from the inside — and names the **defects**: the things the run
cost you that it did not have to, each with the grounds from the run's own conduct that show it. An epic takes several
runs, and each later one reads the debriefs the earlier ones left beside it, so something the epic paid for twice is
named as that rather than reported twice over. A line then names the debrief and where it is, and **your next prompt is
where you can count on it** — including the first prompt of a session you open days later, so a debrief is never lost
with the terminal you ran in. There is a line when a run stops, too, but a debrief is only finished off once the session
ends or the run has been quiet for about half an hour: at the moment your run stops there is usually nothing final to
name yet, and that line says nothing at all rather than pointing at a debrief still being written.

**It cannot affect your run.** The observer runs outside the run entirely, in its own process, with its own session and
its input and output closed. It never speaks into your session while a run is going, never asks the run for anything,
and never touches your repository or your forge. If it fails, it says so in that same line and your run carries on
untouched. A run that fell over is observed exactly like one that finished — those are the ones most worth reporting.

**What a debrief may and may not contain.** It is bounded to the plugin's own machinery: its skills, its agents, its
dispatches, its timings and its spend. It carries **nothing from your repository** — no code, no spec, no ticket, no
branch and no path — and **no word of what you and the run said to each other**: how many question rounds you were asked
and how long you were waited on, never the questions or the answers. The one thing of yours it names is the epic's short
name, which is what groups an epic's several runs together. That bound is what makes it safe to forward without reading
it first, and the debrief says so at the top and again at the bottom, along with where to send it.

Kept beside the debrief is the **trace** it was worked out from. That one is bounded by nothing — it holds whatever the
run touched — so it is named `DO-NOT-FORWARD-trace.txt` and says the same thing on its first line. It is there so you
can check a figure you doubt. Do not attach it. The same goes for the `DO-NOT-FORWARD-identity.txt` beside it, which
records which repository the run was in so that a later run of the same epic can find its own earlier debriefs.

**What it writes, and where.** Everything goes under the plugin's own data directory — the same place it installs
itself — and never inside a repository, so nothing of its own can be swept into a commit or a change request. One
directory per run, under the epic's name:

```
~/.claude/plugins/data/deliverer-<marketplace>/observations/<epic>/<when the run started>/
```

**Nothing is ever removed.** No pruning, no expiry, no cleanup. What a run leaves is a debrief of a few kilobytes, its
notes of a few tens, and a trace that is nearly all of it — between 100 KB and 570 KB across the runs measured here,
and bounded: the trace is built to a 600,000-character budget however long the run was. They stay until you delete
them yourself.

**What it costs.** Observation calls models of its own, and they run under the **environment file** if you named one —
the same one a `delegated` review runs under — or else on the environment the run was started in. Where that is what
your own session authenticates with, which is the usual case, the observation draws on the same account your run does,
so on a subscription your run and its observer can compete for the same rate limit; where the file names another
identity, that is the one the observation spends on, and the debrief says so. There is no back-off. It makes two kinds
of call:

- **One per dispatch, on a cheap tier**, the moment that dispatch finishes. A dispatch is one agent your run sent off:
  one stage's work, or one question of fact a refinement's interview sent out to be answered — either kind counts, and
  either kind gets a call. The refinements measured here made three or four dispatches and the deliveries nine to
  fifteen, none of them fact-finding. Each of those calls reads that one agent's own record — the part of a run nothing
  else can see, since a delivery's per-dispatch records outrun any context window — and writes a short note.
- **One at the end, over the whole run**, on a long-context model, which reads the run's shape and all of those notes
  together and writes the defects.

**What that came to when it was measured.** Both kinds of call together, per run: **$3.18 to $3.48 for a refinement**
and **about $6.70 for a delivery**. Read that as an order of magnitude and not a price list — it is four measurements,
all of them on one machine, over records of runs already finished: three readings of two refinements, neither of which
sent any fact-finding out, and one of a single thirteen-dispatch delivery. Of it, the per-dispatch notes are **about ten
cents a dispatch** — $0.39 on a four-dispatch refinement and $1.30 on the thirteen-dispatch delivery — and the one
reading at the end is the rest of it, and the larger half by a distance. So the figure follows **how many dispatches
your run made, not how long it took**: a ten-hour delivery costs no more to observe than a two-hour one, and observing
a whole delivery is a dozen-odd cheap calls and one expensive one against the hundreds of model calls the delivery
itself makes.

That cuts the other way as well. A refinement's count now includes the questions of fact its interview sends out — one
dispatch, and so one cheap call, each — so it is more to observe than the two refinements above were. How much more,
nobody has measured yet, and how many a refinement sends is that run's own rather than a number promised here.

Your own figures will differ — with the size of your epic, with how many stages a run needed, and with what your
account is charged. Treat them as an order of magnitude and read your own debrief for what your run actually cost.

The debrief's own line, "what this observation cost", is the figure for your run: model calls at both tiers, tokens
counted per API request, and the dollar figure the calls themselves reported. It is measured rather than assumed, and a
figure nothing measured reads *unknown* rather than zero. Beside the models it spends a little CPU on the machine the
run is on — it re-reads the run's records every few seconds while the run is going — and disk for what it keeps.

Kept beside the debrief and the trace is `DO-NOT-FORWARD-notes.txt`, one file holding those per-dispatch notes. Like
the trace it is bounded by nothing — a note reads what one agent read and wrote, which is where your repository is —
so it is named and opened the same way. Do not attach it.

**If your account has no long-context window**, that final reading is refused and your debrief carries the facts and
never the defects. It says so on its face: which model was asked for (`opus[1m]` by default), and that the provider or
account behind your credentials refused it. **Code review model** is what to set: a pinned model id reaches the
synthesis exactly as written, where `opus` and `sonnet` always gain the suffix. A model without the long window judges
a refinement but not a delivery, whose trace alone is past such a window.

**Turning it off.** `/plugin` → **deliverer** → **Observe runs**. With it off nothing starts at all: no process, no
trace and no debrief.

## Costs

`/deliverer:build` runs real models over a whole epic, and each review round is a full review of the change request.
Each run's debrief says what its reviews spent. If that is more than you want, turn the **code review effort** down; if
a change is high-stakes, turn it up.

Observation spends models too, on the identity your **environment file** names, or your session's if you named none —
see
[Observation](#observation). Most of it is the one reading at the end of a run: measured all in at $3.18 to $3.48 for a
refinement and about $6.70 for a delivery, on four readings of three runs, with one cheap-tier call per dispatch beside
it. The refinement figure is from runs that sent no questions of fact out; each one a refinement sends is a dispatch
too, so a refinement now sits above it by however many it sent.
Turning it off is one setting.

## Troubleshooting

**"the review round will not work in this session"** — Node or npm was not on the `PATH` when the session started, or
the very first session on this machine started faster than the setup behind it. Check `node --version` (22.18+ or
23.6+), then start a new session.

**"nothing is installed at …"** — the tools server started before its setup had produced anything, so this session
has no review tool. The sentence right after it says which case you are in, and they need different things: the setup is
still running (start another session once it settles), it ran and failed (its own output is immediately above and says
why), or nothing could start it at all (the plugin looks incompletely installed — reinstall it).

**Reviews are refused, saying the delegated review needs an environment file** — the route is `delegated` and the
**environment file** option is unset. Name a file, or set the **code review route** back to `in-session`, which needs
none; then start a new session.

**Reviews are refused, mentioning the environment file** — the path is wrong, the file is unreadable, it is not in
`.env` format, or everything in it is commented out. Fix the file and start a new session; it is read at session start.

**Reviews are refused, mentioning the effort tier** — the effort option must be exactly one of `low`, `medium`, `high`,
`xhigh` or `max`.

**A run reports nothing until it ends, and no task list appears** — the todo tools are off. Set
`CLAUDE_CODE_ENABLE_TODO_TOOLS=1` (see [Claude Code's own settings](#claude-codes-own-settings)) and start a new
session.

**An epic's stages run over each other, or a dispatch never reports back** — the experimental agent teams feature is on,
and it changes how a session's agents are run. Set `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=0` and start a new session.
Several agents at once during a `/deliverer:refine` interview is not this: a refinement sends its questions of fact out
to be answered beside the conversation, on purpose, and no setting of yours is behind it.

**`/deliverer:refine` stops at its grilling, or `/deliverer:build` at its change request stage, saying a skill is
missing** — `mattpocock-skills` is not installed, not enabled, or older than v1.3, which brought the `pr` skill a
delivery describes its change request with. Check `/plugin`, and update it there.

**Specs and tickets land somewhere unexpected** — run `/mattpocock-skills:setup-matt-pocock-skills` in the repository to
record where your issues live.

## Credits

The refinement and writing stages build on [Matt Pocock's engineering skills](https://github.com/mattpocock/skills).
