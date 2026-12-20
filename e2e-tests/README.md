# The end-to-end harness

`harness/` is what the tests are written against, `tests/` is the three of them, and `fixtures/` is what they run
against. **CONTRIBUTING.md § The end-to-end tests** is the entry point: what the three tests assert, what they take,
what they need, how to run them and what a **run directory** holds. Nothing here repeats it.

This file is the other half — **how to read what a run cost out of the records it left**. The harness reports one
number per run and that number is not the whole bill, so working out where the money went means going to the session
records by hand. It took a session to do the first time. It should take minutes now.

**Where a figure here cannot settle a question, the bench can.** Everything below is a whole run, and a run of the
refine test spreads $13.45 to $36.46 against a mean of $20.94 — so no reading here settles whether a change to a
**writer** made it cheaper. `bench/` drives one **spec-writer** stage alone for about $5 and reports its own figures
from the SDK rather than from the records, which is a different instrument answering a different question:
CONTRIBUTING.md § The bench says what an arm's figures are worth, and `harness/writer-bench.ts` says why.

## What one run costs, and how to work it out again

### What the harness's own figure is

`RunOutcome.costUsd` is `result.total_cost_usd` from the orchestrator's session (`harness/run.ts`) — the
**orchestrator** and every agent it **dispatched**, and nothing else. Measured against the records, that is exactly
what it is: the orchestrator plus its dispatches reconstructs to within 0.25% of the reported figure for both runs
below.

Four kinds of **spend** sit outside it, and each is outside for its own reason:

- **The review rounds, on the delegated route.** A **delegated review** runs as its own `claude` process, spawned by
  the tools server through the Agent SDK, so it writes its own top-level session record and its cost never reaches the
  orchestrator's total. This is
  documented in `plugin/mcp/server/agent-backend.ts`, with a figure from a bigger epic: *"the parent accounting sees
  the poller that waited, which on one measured epic was $0.50 against the $8.61 the review behind it spent."* An
  **in-session review**, the route a run takes by default and the one the build happy path now drives, is a fork
  beneath its `code-reviewer` **dispatch**, so its cost is inside the total and the ceiling sees it. Every measured run
  below predates that and took the delegated route.
- **The responder.** It answers in the human's seat, beside the run rather than inside it, whether a question came
  through `AskUserQuestion` or in text. The harness counts both separately from the run and holds the pair to one
  ceiling (`harness/ceilings.ts`) — this one is by design, not a gap.
- **The verifier.** It judges what the run delivered once the run is over, carries its own ceiling and reports its own
  cost. Out of scope for anything called "what the run cost".
- **The observation.** Both paid tests are observed, because the plugin observes **run**s by default and the harness
  deliberately leaves that default alone — the run's own `/deliverer:refine …` or `/deliverer:build …` is the
  **observer**'s trigger, so nothing switches it on and nothing switches it off. The observer runs as its own process
  outside the session, started by the plugin's hook, and it authenticates from the environment file the install named —
  the repository's own, which is what the session gets too (ADR-0009) — so it draws on **the same account and the same
  credentials the run does** and its cost reaches the orchestrator's total no more than a round's does. Measured by
  hand against runs of both skills, judging on: a refinement's observation costs **$3.18–$3.48**, of
  which roughly **$0.40** is the per-**dispatch** notes on the cheap tier; a delivery's **about $6.70**, of which
  **$1.30** is. The observed delivery of 2026-09-06 below came in at a third of that — **$2.21**, being **$0.51** for
  nine **dispatch note**s on `haiku` and **$1.70** for the one synthesis — and what the gap most likely measures is the
  harness rather than the observer: the synthesis runs on `code_review_model`, the same option a **round**'s reviewer
  does, which `REVIEW_OPTIONS` pins to `sonnet` against a shipped default of `opus`. So an observation read out of a
  run directory is a harness-configured observation, and whether a user's is nearer $6.70 turns on which model that
  option named in the run being read. Five readings of four runs and nothing more — CONTRIBUTING.md § Replaying a run's
  records carries what it rests on.

**So a run driven today spends its observation on top of every figure in this file** — the same shape of gap as the
review spend above, and on a refinement a larger one. The two runs of 2026-08-15 predate the observer entirely, so their
totals are the run alone and stay comparable to each other; what they cannot tell you is what the same pair would cost
now, which is those totals plus a refinement's or a delivery's observation. The delivery of 2026-09-06 carries its own
observation on its own line, so that one is not missing it.

**So on the delegated route the spend ceiling cannot see review spend at all.** On the delivery of 2026-08-15 that is
$0.32 against a $25 ceiling, and on the one of 2026-09-06 $0.97 — but the harness deliberately configures the cheapest
review there is (`REVIEW_OPTIONS` in `harness/install.ts`: `low` effort on `sonnet`, against a shipped default of
`opus`), and the plugin's own measurement above is $8.61 for one epic's reviews. The number is small here because of how
the harness is configured, not because the gap is small.

### The four things that make the arithmetic wrong if you skip them

1. **`costUSD` is `null` on every assistant line.** Cost comes from `message.usage` × per-model price, computed by you.
2. **One API request is written as several lines.** A response with a text block and two tool calls becomes three
   assistant lines, all carrying the same `requestId` and the same request-level usage — and only the last one (the
   one with a `stop_reason`) carries the request's total `output_tokens`; the earlier ones carry a partial count.
   Summing lines roughly doubles the answer. **Group by `requestId` and keep the line with the highest
   `output_tokens`.** The delivery's 349 assistant lines are 176 requests.
3. **Cache is nearly all of it, and the four token classes are priced differently.** Fresh input is a rounding error
   (324 tokens in a whole delivery); cache reads are ~91% of the tokens and ~26% of the money; cache **writes** are ~7%
   of the tokens and ~40% of the money. Both runs wrote **1-hour** cache exclusively — the `ephemeral_5m` half of
   `usage.cache_creation` is zero on every line — and a 1-hour write is 2× input where a 5-minute write is 1.25×.
4. **Prices go stale.** Take them from the `claude-api` skill, never from memory, and then verify them — see next.

### Verify the price table before trusting any total

The tools server records the **round**'s own cost, from the SDK, in the `code_review_status` result the `code-reviewer`
**dispatch** reads — so it is in that dispatch's own session record, under the one `spend` key a poll publishes it in,
whatever the reviewer's report then carries forward (a total and the dollars, not these four classes):

```
"spend":{"costUsd":0.2175945,"inputTokens":4,"outputTokens":4620,
         "cacheReadTokens":17835,"cacheCreationTokens":23822,"model":"claude-sonnet-5",...}
```

That is a free oracle. Reconstruct that one round from its own session record and compare: if the token counts match
exactly, the deduplication rule is right, and if the dollars match to the cent, the price table is right. On
2026-08-15 both matched exactly — which is also what settled that Sonnet 5 was billed at the standard $3/$15 rather
than the $2/$10 introductory rate then in force. **Do this first, every time.** Everything below rests on it.

On 2026-09-06 the same check passed on the second of a delivery's two rounds and, on the first, disagreed by 418 output
tokens for a reason worth knowing before you trust any single round as an oracle — the last section says which.

**On 2026-09-13 the oracle passed eight times over and the run's own reported total stopped agreeing with it.** Across
four deliveries every one of the eight rounds' `spend.costUsd` reconstructed to the seventh decimal on the
`claude-sonnet-5` row below, and each run's **observation** agreed with it too — those dollars are the SDK's own
`total_cost_usd` rather than any table's, so that is a second independent witness. The **orchestrator**'s reported
figure is the one that moved: reconstructing its records on that row lands **1.0% to 1.5% OVER** what the harness
reported, on all four and in the opposite direction to both earlier readings, and re-pricing only its `claude-sonnet-5`
**dispatch**es at **$2/MTok input and $10 output** closes the gap to within a cent — $8.4481 against a reported $8.45
on the last of the four. So two SDK-sourced figures disagree about one model's rate, and **nothing in a run directory
settles which one bills**: that takes a usage or invoice report, which is outside them. Until it does, price a round
from its own `spend`, read a whole run's reconstruction as ±1.5%, and know that the plugin's own `observer/rates.ts`
carries the $2/$10 row and prices every **debrief**'s dollar figure from it.

### Prices, as verified on 2026-08-15 and again on 2026-09-06

| model | input | output | cache write 5m | cache write 1h | cache read |
|---|---|---|---|---|---|
| `claude-opus-5` | $5.00 / MTok | $25.00 / MTok | ×1.25 = $6.25 | ×2 = $10.00 | ×0.1 = $0.50 |
| `claude-sonnet-5` | $3.00 / MTok | $15.00 / MTok | ×1.25 = $3.75 | ×2 = $6.00 | ×0.1 = $0.30 |

### The script

Not checked in: it is no part of the harness, and its price table goes stale between runs — the oracle above is how
you re-establish it. Write it to a scratch file, point it at a run directory, and it prints one line per session
record and per dispatch.

```python
import json, glob, os, sys, collections

PRICE = {"claude-opus-5": (5.0, 25.0), "claude-sonnet-5": (3.0, 15.0), "claude-haiku-4-5": (1.0, 5.0)}

def cost(model, u):                                  # input, output, 5m write, 1h write, read
    pin, pout = PRICE[model]
    cc = u.get("cache_creation") or {}
    w5m = cc.get("ephemeral_5m_input_tokens", 0) or (0 if cc else u.get("cache_creation_input_tokens", 0))
    return (u.get("input_tokens", 0) * pin + u.get("output_tokens", 0) * pout
            + w5m * pin * 1.25 + cc.get("ephemeral_1h_input_tokens", 0) * pin * 2.0
            + u.get("cache_read_input_tokens", 0) * pin * 0.1) / 1e6

def requests(path):                                  # one usage record per API request, not per line
    best = {}
    for line in open(path):
        o = json.loads(line)
        if o.get("type") != "assistant":
            continue
        rid = o.get("requestId") or o["message"]["id"]
        prev = best.get(rid)
        if prev is None or o["message"]["usage"]["output_tokens"] > prev["message"]["usage"]["output_tokens"]:
            best[rid] = o
    return list(best.values())

def what(path):                                      # what this record is: sidecar first, then the prompt
    meta = path.replace(".jsonl", ".meta.json")
    if os.path.exists(meta):
        m = json.load(open(meta))
        return f"{m.get('agentType', '?')} — {m.get('description', '')}"
    for line in open(path):
        o = json.loads(line)
        if o.get("type") != "user":
            continue
        content = o["message"]["content"]
        if isinstance(content, list):
            content = " ".join(b.get("text", "") for b in content if isinstance(b, dict))
        if content.strip():
            return " ".join(content.split())
    return ""

total = 0.0
root = os.path.join(sys.argv[1], "config", "projects")
for path in sorted(glob.glob(root + "/*/*.jsonl") + glob.glob(root + "/*/*/subagents/*.jsonl")):
    reqs = requests(path)
    spent = sum(cost(o["message"]["model"], o["message"]["usage"]) for o in reqs)
    total += spent
    tokens = collections.Counter()
    for o in reqs:
        u = o["message"]["usage"]
        tokens.update({k: u.get(k, 0) for k in
                       ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")})
    print(f"${spent:8.4f}  {len(reqs):3} req  {os.path.basename(path)[:28]:30} {dict(tokens)}"
          f"\n            {what(path)[:100]}")
print(f"${total:8.4f}  ALL RECORDS (run + review + responder + verifier + observation)")
```

It labels each record as it goes; group them into buckets — run, reviews, responder, verifier and observation — with
the map below.

### Which record is which

Records live at `config/projects/<cwd-slug>/<session-uuid>.jsonl`, with each dispatched agent's own record under
`<session-uuid>/subagents/agent-*.jsonl`.

**Every dispatch names itself.** Beside each `agent-*.jsonl` is an `agent-*.meta.json` holding the stage outright —
read those first and skip the prompt archaeology entirely:

```
{"agentType":"deliverer:assumption-reviewer","description":"Adjudicate assumptions on CR",
 "name":"assumption-reviewer-1","toolUseId":"toolu_01Ecz…","spawnDepth":1}
```

The delivery's nine sidecars name three `implementer`s, one `change-request-creator`, two `code-reviewer`s, one
`assumption-reviewer` and two `comments-addresser`s — the whole stage list, in one `cat`. Top-level sessions have no
sidecar, so those are still read by their first user message:

- **the orchestrator** — its prompt is the `/deliverer:build` or `/deliverer:refine` command, and every assistant line
  it wrote carries `attributionSkill`.
- **a review round** — a top-level session with **no assistant lines of its own**, holding one subagent whose prompt
  opens `Review target: https://…/pull/N` and whose sidecar says `general-purpose` (it is spawned by `/code-review`,
  not by the plugin). The round's prose is in the wrapper as a `local_command` system line.
- **the responder** — under the `…-session/` slug, prompt opening `You are standing in for the human who wrote the
  brief below`. It answers a **question round** in whichever form the run asked it. A question round asked through
  `AskUserQuestion` reaches it through the permission callback, and its prompt carries a `<questions>` block. A
  question round asked in text, with the turn ended on it, reaches it from the run driver, which types the one reply
  back in as the human's next turn. That prompt carries an `<interviewer>` block instead. One record per question
  round either way, one more for each retry after a failed attempt, and one for each turn end the driver handed over
  that carried prose and asked nothing, where the reply is typed by nobody. A turn end with no prose at all is read
  as asking nothing without a model call, and leaves no record.
- **the verifier** — prompt opening `A delivery run has just implemented…` or `A refinement run has just turned one
  idea into an epic…`.
- **the observation** — the **observer**'s own model calls, one record each and all of them under the data
  directory's own cwd slug rather than the clone's, because that is where the observer and every call it makes stand.
  A **dispatch note**'s prompt opens `You are reading the inside of ONE dispatch of one finished run of the
  **deliverer** plugin`; the one synthesis's opens `You are observing one finished run of the **deliverer** plugin`.
  There is one of the first per **dispatch** the run made and exactly one of the second, and none of them is the run.

And one thing to know before it costs you an hour: **some sessions make a request that leaves no assistant line.** A
session carrying an `ai-title` line generated that title with a model call which bills into `total_cost_usd` and writes
no usage anywhere. It is the likeliest explanation for the only figure below that does not reconcile — six responder
rounds reconstruct to $0.1607 against $0.18 reported, and only the responder and verifier sessions carry `ai-title`
lines.

### What a record says about why

**Every record now carries the reasoning behind it, as a summary.** `harness/run.ts` sets `thinking.display` to
`summarized`, so a `thinking` block holds prose about how an agent got to what it did next. The default on the models
these runs use is `omitted`, which writes the block with its **text empty** and an encrypted signature in place of it —
a record that says which files an agent opened and never why. Every record from a run driven before this was set is
that shape, and nothing recovers it: the signature is the provider's and no client decrypts it.

**It reaches a dispatched agent's record as well as the orchestrator's**, which is the half worth having — the two
**writer**s and a **sweep** are where the reasoning is. Verified on a throwaway session that dispatched a sub-agent:
both records carried prose and neither held an empty block.

Two limits. It is a **summary and never the raw reasoning**, which no model exposes. And it is output tokens, so a
figure taken with it set sits a little above one taken without — every figure in this file was measured before it, as
was the before-and-after pair in `docs/specs/the-interview-stops-reading/spec.md`.

## What the two runs of 2026-08-15 cost

From `build-typescript-library-2026-08-15T17-36-58-LZuUAH` and `refine-typescript-library-2026-08-15T17-36-58-orWyMT`,
both of which passed. The headline figures in CONTRIBUTING.md are from earlier pairs the same day and are the
**harness-reported** ones, so they under-count a delivery by its review spend for the reason given above.

### The delivery — `/deliverer:build column-alignment`, 18m 44s

| stage | model | $ | req | output | 1h write | cache read |
|---|---|---:|---:|---:|---:|---:|
| orchestrator (in-session) | sonnet-5 | 0.5374 | 16 | 8,164 | 33,934 | 704,085 |
| implementer — ticket 01 | opus-5 | 0.6227 | 17 | 7,831 | 26,041 | 332,612 |
| implementer — ticket 02 | opus-5 | 0.6853 | 16 | 10,055 | 24,844 | 370,606 |
| implementer — ticket 03 | opus-5 | 0.6795 | 18 | 9,326 | 24,574 | 400,833 |
| change-request-creator | sonnet-5 | 0.4883 | 26 | 6,432 | 32,957 | 646,536 |
| assumption-reviewer | opus-5 | **1.4477** | 21 | 20,248 | 66,024 | 562,191 |
| code-reviewer — round 1 (the poller) | sonnet-5 | 0.1928 | 10 | 1,691 | 19,917 | 159,708 |
| comments-addresser — fix wave 1 | opus-5 | 0.5376 | 12 | 7,144 | 23,578 | 246,185 |
| code-reviewer — round 2 (the poller) | sonnet-5 | 0.1413 | 12 | 1,772 | 8,988 | 202,259 |
| comments-addresser — fix wave 2 | opus-5 | 0.3939 | 9 | 5,153 | 17,836 | 173,247 |
| **the harness's figure** | | **5.7265** | | | | (reported: $5.74) |
| round 1, the review itself | sonnet-5 | 0.2176 | 2 | 4,620 | 23,822 | 17,835 |
| round 2, the review itself | sonnet-5 | 0.1007 | 3 | 4,892 | 1,275 | 65,479 |
| **what the delivery actually cost** | | **6.0448** | | | | |
| the verifier, charged separately | opus-5 | 0.3709 | 4 | 5,680 | 21,054 | 36,601 |

Where it goes: the three **implementers** are $1.99 (33%); everything after the code was written — adjudicating the
**assumptions**, two rounds, two **fix waves** — is $3.03 (50%); opening the **change request** $0.49 (8%); the
orchestrator's own context $0.54 (9%). The single most expensive agent is the **assumption-reviewer at $1.45 (24%)**
for ten assumption comments — more than any implementer, and more than both fix waves together. By model: opus-5 $4.37
(72%), sonnet-5 $1.68 (28%).

**That `assumption-reviewer` line is a pre-change baseline.** This delivery's adjudication compared no roads: the fourth
verdict and the option sets that come with it landed later, under `docs/specs/the-adjudication-compares-roads`, so the
figure above is what the step cost before it took that on. **What it costs having taken it on is measured below**, off
the run of 2026-09-06 and by the same method — $2.44 against this $1.45, and the most expensive stage of a delivery
rather than merely the most expensive agent.

### The refinement — `/deliverer:refine word-wrap`, 20m 07s

| stage | model | $ | req | output | 1h write | cache read |
|---|---|---:|---:|---:|---:|---:|
| orchestrator — the grilling, in-session | sonnet-5 | 1.8634 | 29 | 36,671 | 136,639 | 1,644,312 |
| spec-writer | opus-5 | 1.2904 | 20 | 23,321 | 43,581 | 542,664 |
| spec-writer — fold the answers in | opus-5 | 1.0741 | 22 | 15,656 | 35,439 | 656,179 |
| tickets-writer | opus-5 | 1.1971 | 17 | 18,498 | 43,551 | 597,874 |
| **the harness's figure** | | **5.4249** | | | | (reported: $5.42) |
| responder × 6 rounds, beside the run | sonnet-5 | 0.1607 | 6 | 2,311 | 21,015 | 0 |
| **what the refinement actually cost** | | **5.5857** | | | | |
| the verifier, charged separately | opus-5 | 0.4302 | 6 | 6,448 | 22,601 | 85,779 |

Nothing is hidden here — a refinement drives no review. The grilling (orchestrator plus responder) is $2.02 (36%), the
spec $2.36 (42%) across writing it and amending it for the two answers, the tickets $1.20 (21%). A third of a
refinement sits in the orchestrator's own context because the grilling happens in-session, which is the shape's one
real difference from a delivery. By model: opus-5 $3.56 (66%), sonnet-5 $2.02 (34%).

### Where the money goes, in both

| token class | delivery | refinement |
|---|---|---|
| cache write (1h, ×2) | $2.55 — 42% | $2.17 — 39% |
| output | $1.91 — 32% | $2.02 — 36% |
| cache read (×0.1) | $1.58 — 26% | $1.39 — 25% |
| fresh input | $0.0013 — 0.0% | $0.0008 — 0.0% |

The delivery moved 4.27M tokens for $6.04, of which 3.88M were cache reads. **The bill is re-priming context, not
writing code**: nine dispatches each pay a 1-hour cache write for their own prefix, and that 2× multiplier is the
single largest line in both runs, while the 87K tokens the delivery actually produced are a third of it. Neither run
made a web search.

### What is not reconciled

- The delivery reconstructs 0.24% under its reported figure and the refinement 0.09% over — sub-cent-per-request
  noise, most likely SDK-level retries and the same untracked calls as the `ai-title` ones.
- The responder reconstructs to $0.1607 against $0.18 reported. The record set is complete — six `AskUserQuestion`
  calls, six records, one request each — so the gap is spend that left no usage line; see the `ai-title` note above.

## What the delivery of 2026-09-06 cost

From `build-typescript-library-2026-09-06T08-19-52-7PxWz7`, which passed. It is the first reading of a delivery whose
**adjudication** compares roads, so it is what re-prices the `assumption-reviewer` line above rather than a second
reading of the same thing. The oracle was re-run first, as it always should be: round 1's own `spend.costUsd` of
$0.5260710 reconstructs to $0.526071 on the 2026-08-15 `sonnet-5` table, and every cache write in the whole run is a
1-hour one, so both halves of that table still hold.

### The delivery — `/deliverer:build column-alignment`, 55m 29s

| stage | model | $ | req | output | 1h write | cache read | wall |
|---|---|---:|---:|---:|---:|---:|---:|
| orchestrator (in-session) | opus-5 | 1.8614 | 35 | 12,096 | 81,725 | 1,482,827 | 6m01s |
| implementer — ticket 01 | opus-5 | 0.7193 | 20 | 8,455 | 29,549 | 424,492 | 3m32s |
| implementer — ticket 02 | opus-5 | 0.7699 | 18 | 11,665 | 26,634 | 423,514 | 4m02s |
| implementer — ticket 03 | opus-5 | 0.8869 | 19 | 12,828 | 30,317 | 525,761 | 5m02s |
| change-request-creator | sonnet-5 | 0.4518 | 15 | 7,449 | 37,622 | 380,879 | 3m49s |
| assumption-reviewer | opus-5 | **2.4418** | 36 | 36,382 | 65,254 | 1,758,800 | **14m16s** |
| code-reviewer — round 1 (the poller) | sonnet-5 | 0.3088 | 11 | 1,641 | 38,039 | 186,311 | 3m26s |
| comments-addresser — fix wave 1 | opus-5 | 0.8375 | 13 | 9,042 | 40,216 | 418,268 | 4m04s |
| code-reviewer — round 2 (the poller) | sonnet-5 | 0.2212 | 12 | 1,629 | 23,375 | 187,999 | 4m02s |
| comments-addresser — fix wave 2 | opus-5 | 1.1298 | 20 | 14,851 | 38,870 | 739,345 | 7m15s |
| **the harness's figure** | | **9.6284** | | | | (reported: $9.75) | **55m 29s** |
| round 1, the review itself | sonnet-5 | 0.5261 | 8 | 6,657 | 62,126 | 178,040 | 1m55s |
| round 2, the review itself | sonnet-5 | 0.4404 | 6 | 11,239 | 37,932 | 147,298 | 2m41s |
| **what the delivery actually cost** | | **10.5949** | | | | | |
| the verifier, charged separately | opus-5 | 0.8253 | 7 | 13,352 | 42,180 | 139,214 | |
| the observation, charged separately | sonnet-5, haiku | 2.2133 | 13 | 64,851 | 350,057 | 556,108 | |

The orchestrator's wall column is the run's own time less every dispatch's, since the stages are serial and it holds
whatever is left; the two rounds' are the reviewer's own, as the **debrief** reports them.

**That `change-request-creator` line prices a model the stage has left.** Its frontmatter moved to `opus` at `medium`
effort after this run, so this row and the 2026-08-15 one both measure `sonnet-5`, and nothing has re-measured the stage
since. Re-pricing this row's own tokens on `opus` puts it near $0.75 against the $0.45 it reports.

Where it goes: everything after the code was written — adjudicating the **assumption**s, two rounds with their pollers,
two **fix waves** — is $5.91 (56%); the three **implementers** are $2.38 (22%); the orchestrator's own context $1.86
(18%); opening the **change request** $0.45 (4%). The single most expensive agent is the **assumption-reviewer at $2.44
(23%)** for ten assumption comments — more than all three implementers together, and more than both fix waves together.
It is also the longest stage by a factor of two, at **14m16s of the run's 55m29s**: a quarter of the wall clock in one
dispatch, and the reason the time ceiling is now the nearer of the two. By model: opus-5 $8.65 (82%), sonnet-5 $1.95
(18%). Part of what that dispatch spent is legwork `agents/assumption-reviewer.md` leaves to its own judgement — it ran
a 40,000-case property probe across ten assumptions that all came back `accept`, which the run's own debrief keeps as a
hunch rather than a defect.

**Against 2026-08-15, two of the lines are not comparable.** The orchestrator's is the first: the harness pins a model
for its **responder**, its **verifier** and the smoke test's session, and pins none for the run, so a run takes whatever
the environment it was driven from defaults to — `sonnet-5` that day and `opus-5` this one. Re-priced at sonnet the same
tokens come to $1.12 against $0.54, so roughly two-thirds of the tripling is the model and one-third a context that did
grow: 704K cache reads to 1.48M, 16 requests to 35. **Pin the run's model before reading two of these tables against
each other.** The rounds are the second: the review itself went $0.32 to $0.97 on the same `low`-effort `sonnet`
configuration, which is a reviewer reading a diff and posting comments, and no spec of the plugin's touched it.

Every other stage kept the model its own frontmatter declared **on both of these dates**, so those comparisons are
clean: **adjudication $1.45 → $2.44** with output 20,248 → 36,382 over 21 requests → 36, **fix wave 1 $0.54 → $0.84**,
**fix wave 2 $0.39 → $1.13**, the three implementers $1.99 → $2.38, the change request $0.49 → $0.45.
`change-request-creator` moved to `opus` at `medium` effort after the later of the two, so both of its rows price a
model that stage no longer runs on and no figure here has been measured since. The verifier, pinned to `opus` both
times, went $0.37 → $0.83 — it now reads an `adjudication.md` carrying every road as well as the diff. So the roads are
paid for more than once: where they are written, again in the **fix wave**s that read the **verdict**s back, and again
in the verifier at the end. Whether the orchestrator pays a share too is the one thing this pair of readings cannot
settle, for the model reason above.

### Where the money goes

| token class | delivery |
|---|---:|
| cache write (1h, ×2) | $4.32 — 41% |
| cache read (×0.1) | $3.21 — 30% |
| output | $3.06 — 29% |
| fresh input | $0.0020 — 0.0% |

7.50M tokens for $10.59, of which 6.85M are cache reads and 134K is output. The shape is the one both runs of
2026-08-15 had — the bill is re-priming context rather than writing code — and what moved inside it is output's share,
29% against 32%, on prose that is half again as long.

### What is not reconciled

- The delivery reconstructs **1.25% under** its reported figure, $9.6284 against $9.75. Same direction as 2026-08-15 and
  five times the size, and the item below accounts for a twentieth of it.
- **Round 1 is the one place the oracle disagrees, and it says why.** The tools server reports 6,657 output tokens where
  the record reconstructs 6,239: one of that round's eight requests wrote two assistant lines and no line bearing a
  `stop_reason`, so the request's own total never reached the record at all and rule 2 above keeps a 3-token partial as
  the whole of it. Round 2 matched to the token. The money is $0.0063 and the lesson is larger than the money — **a
  request whose final line is missing under-counts in silence**, and the server's own `spend` is the only thing in a run
  directory that catches it.
- **Not one of this run's 444 assistant lines carries `requestId`.** Every one of them grouped by `message.id` instead,
  which the script above already falls back to. Rule 2 is the grouping and not the field: check which one your records
  actually carry before trusting a count of requests.

## What the four deliveries of 2026-09-13 cost

From `build-typescript-library-2026-09-13T` `16-55-12-Y1I19A`, `18-56-09-tnGkaZ`, `20-07-29-xDZIVh` and
`20-51-10-fRFP9e`, all of which passed. **The first two staged one plugin and the last two another**, which is the
grouping to read them in — and the harness's own `staged … at <sha>` diagnostic does not say so, because it names a
commit of the staged copy and moves with that commit's timestamp even when nothing changed. Hash the content instead:

```
for R in /tmp/deliverer-e2e/build-typescript-library-*/; do
  echo "$(basename $R)  $(cd $R/staged-plugin && git ls-files -s plugin | git hash-object --stdin | cut -c1-12)"
done
```

That gives `45aa336` for the first pair and `754e07b` for the second, which added two paragraphs to
`agents/assumption-reviewer.md` and `agents/comments-addresser.md`.

| stage | model | `Y1I19A` | `tnGkaZ` | `xDZIVh` | `fRFP9e` |
|---|---|---:|---:|---:|---:|
| orchestrator (in-session) | opus-5 | 1.3910 | 1.5240 | 1.4486 | 1.4175 |
| implementer — ticket 01 | opus-5 | 0.7691 | 0.7175 | 0.5683 | 0.5608 |
| implementer — ticket 02 | opus-5 | 0.8809 | 0.8306 | 0.6334 | 0.7692 |
| implementer — ticket 03 | opus-5 | 0.9437 | 0.9047 | 0.8355 | 0.9545 |
| change-request-creator | opus-5 | 0.5600 | 0.5261 | 0.5819 | 0.4630 |
| assumption-reviewer | opus-5 | **1.3366** | **1.8325** | **2.5693** | **2.3917** |
| code-reviewer — round 1 (the poller) | sonnet-5 | 0.2410 | 0.1951 | 0.1942 | 0.1398 |
| comments-addresser — fix wave 1 | opus-5 | 1.1000 | 1.1924 | 0.5758 | 1.1702 |
| code-reviewer — round 2 (the poller) | sonnet-5 | 0.1399 | 0.1411 | 0.1281 | 0.1301 |
| comments-addresser — fix wave 2 | opus-5 | 0.4639 | **1.7954** | 0.7660 | 0.5414 |
| **the harness's figure** | | 7.8261 | 9.6592 | 8.3010 | 8.5381 |
| | | *(reported 7.71)* | *(9.55)* | *(8.21)* | *(8.45)* |
| round 1, the review itself | sonnet-5 | 0.3739 | 0.2285 | 0.3811 | 0.4351 |
| round 2, the review itself | sonnet-5 | 0.3585 | 0.4196 | 0.3681 | 0.2516 |
| **what the delivery actually cost** | | **8.5585** | **10.3073** | **9.0502** | **9.2248** |
| the verifier, charged separately | opus-5 | 0.8203 | 0.7849 | 1.0468 | 0.8734 |
| the observation, charged separately | sonnet, haiku | 2.8076 | 3.0899 | 2.9792 | 3.2641 |
| wall clock | | 26m 19s | 37m 35s | 30m 55s | 31m 21s |

**The first pair is what a single delivery reading is worth.** One working tree, driven back to back, and it spread
$7.71 to $9.55 and 26m to 38m — 24% and 43%. So group before you read, exactly as the refinements below demand, and
expect no change under a dollar or two to be visible in one run.

**Where a delivery's variance lives, traced once end to end.** `tnGkaZ`'s $1.80 fix wave 2 against `Y1I19A`'s $0.46 is
the largest single gap in the table, and it is not diffuse noise: its **implementer**s wrote an `align` that validated
its own `width` and recomputed `padVisible`'s arithmetic, where `Y1I19A`'s derived the gap from `padVisible`'s own
output and duplicated nothing. Its second **round** found three **review findings** in that duplication — its first
round having reported "no duplicated helpers" over the same code, from two tool calls and no cross-file search — and
the wave that answered them refactored three files and reversed a standing **directive**. One upstream coin-flip in how
a function was shaped, amplified through review into 3.9× on a stage. **The three implementers are the steadiest thing
a delivery has**, $2.04 to $2.59 across all four; everything after the code is written is where a run's spread comes
from.

**The adjudication is the most expensive stage in all four**, and rose across the pairs — $1.34 and $1.83 on the first
plugin, $2.57 and $2.39 on the second. Suggestive and not established: `xDZIVh` reached zero **directive**s, so the
paragraph the second plugin added to `agents/assumption-reviewer.md` had no path to run in the most expensive
adjudication of the four, and the first pair's own 37% spread is most of the difference.

**These four runs' rounds carry no reasoning, and a run driven after them does.** Every one of the eighteen thinking
blocks across their eight rounds came back empty: `thinking.display` reaches a round only if the tools server sets it,
and `harness/run.ts`'s setting covers the run's own session and its **dispatch**es, never the separate process a round
runs in. Reading why one round found what another missed meant reconstructing it from tool calls and the final report.
`server/agent-backend.ts` sets `summarized` on the round's own options as of this reading, so a round costs a little
more than the figures above and its record says why it looked where it looked — **the rows in this table were all
measured before that**.

## What the suite of 2026-10-26 cost, on a new model

From `refine-typescript-library-2026-10-26T23-10-33-p6Ks0d` and `build-typescript-library-2026-10-26T23-10-33-cY57Hv`,
driven together by `npm test`, both passing. **Every opus line in both is `claude-opus-5-5`** — the alias `opus` that
`harness/run.ts` and the agents' frontmatter name moved under them — and the sonnet and haiku lines are
`claude-sonnet-5-5` and `claude-haiku-5-5`. Nothing above this section ran on that generation.

**The published price table does not reproduce what the SDK reported.** The `claude-api` skill lists `claude-opus-5-5`
at $4/$20 with cache reads at $0.20, and priced that way both runs reconstruct 36–42% under the harness's figure. Both
verifiers reconstruct **to the cent** at the old `claude-opus-5` rates instead — $5/$25, reads at $0.50: $0.4198 against
a reported $0.42, and $0.4738 against $0.47. So the SDK's `total_cost_usd` prices this generation at the last one's
rates, and as before nothing in a run directory says which figure bills. The table below uses the SDK's rates, so that
it adds up to what the harness reported, and `claude-haiku-5-5` at $0.10/$0.50.

| stage | `p6Ks0d` | | stage | `cY57Hv` |
|---|---:|---|---|---:|
| orchestrator | 3.2997 | | orchestrator | 1.4008 |
| sweep, general-purpose | 0.3721 | | implementers, three | 1.4299 |
| **spec-writer** | **3.5172** | | change-request-creator | 0.5839 |
| tickets-writer | 0.6865 | | spec-reviewer | 0.4180 |
| | | | **assumption-reviewer** | **0.9780** |
| | | | code-reviewer pollers, two | 0.2454 |
| | | | comments-addressers, two | 1.2622 |
| | | | general-purpose, two | 0.2353 |
| **reconstructed** | **7.8755** | | **reconstructed** | **6.5535** |
| *reported* | *8.91* | | *reported* | *7.31* |
| the responder, 10 sessions | 0.1668 | | the rounds, from `spend` | 0.3784 |
| the verifier | 0.4198 | | the verifier | 0.4738 |
| the observation | 0.9470 | | the observation | 1.1942 |
| wall clock | 21m 23s | | wall clock | 24m 45s |

**Read the reconstruction as 10–12% under, not as a total.** Even at the SDK's rates both runs fall short of the
reported figure, where every reading above landed within 1.5% of it. The gap is not yet explained, and the
missing-final-line under-count above is the first thing to rule out. The responder's records reconstruct at $0.17
against the $0.42 the harness counted, a wider gap in the same direction.

**What the shape says, with that caveat on it.** The **spec-writer** is still the largest single item in the
refinement, 45% of what reconstructs, and the sweep stayed flat and cheap. In the delivery, the **adjudication** is
still the most expensive dispatch, at $0.98 against the $1.34 to $2.57 of 2026-09-13, over seven **assumption**s and
no `improve`. The **spec-reviewer** is a stage none of the four deliveries above had. Each observation was read before
its **debrief** was final, so its line is a floor.

## What the build-debrief-defects pair cost, against the pair before it

From `build-typescript-library-2026-10-31T20-44-57-sZT16T` and
`build-typescript-library-forge-issues-2026-10-31T21-08-37-Q9CeWp`, driven together for ticket 10 of
`docs/specs/build-debrief-defects/`, both passing. **This is the first before-and-after a delivery has had on one
model**: the same two fixtures were driven on 2026-10-28 — `…-2026-10-28T23-08-45-i3j5x4` and
`…-forge-issues-2026-10-28T23-31-41-T7rdmi` — and every line of all four is `claude-opus-5-5`, `claude-sonnet-5-5` or
`claude-haiku-5-5`. The earlier pair staged `85067f7`, which differs from the change's base by a few lines of resume
wording in five files; the later pair staged `c58a88f`, the change itself. Priced at the SDK's rates, as the section
above found reproduces its figure, and so read as reconstructions: the later pair reconstructs to $6.94 and $8.10
against the $8.10 and $9.16 the harness reported, the same 12–14% under. Compare reconstructions with each other and
not with a reported figure.

**One record can hold two stages.** The **orchestrator** resumes the stage-3 `change-request-creator` at stage 9 rather
than dispatching a new one, so its record spans the whole run while it worked for under three minutes of it. Split a
record at any gap over ninety seconds between consecutive timestamps and price each segment on its own, or stage 3
reads as fifteen minutes and carries stage 9's money.

| stage | `i3j5x4` before | `sZT16T` after | `T7rdmi` before | `Q9CeWp` after |
|---|---:|---:|---:|---:|
| **orchestrator, its own turns** | **$1.52 · 2.5m** | **$1.99 · 3.5m** | **$1.35 · 2.5m** | **$2.15 · 3.2m** |
| implementers, three | $1.38 · 4.4m | $1.29 · 4.5m | $1.23 · 5.9m | $1.39 · 7.6m |
| change-request-creator, stage 3 | $0.66 · 2.3m | $0.51 · 1.8m | $0.34 · 1.7m | $0.49 · 1.7m |
| assumption-reviewer | $1.10 · 3.7m | $1.02 · 3.8m | $1.33 · 4.2m | $1.57 · 5.0m |
| spec-reviewer | $0.44 · 0.8m | $0.47 · 0.9m | $0.35 · 0.7m | $0.44 · 0.9m |
| code-reviewer pollers, two | $0.33 · 1.6m | $0.33 · 1.5m | $0.20 · 1.6m | $0.31 · 1.6m |
| fix wave 1 | $0.76 · 2.4m | $0.64 · 2.6m | $0.84 · 3.1m | $0.67 · 1.8m |
| fix wave 2 | $0.63 · 2.3m | $0.60 · 2.3m | $0.72 · 2.5m | $0.86 · 3.1m |
| change-request-creator, stage 9 | $0.28 · 0.9m | $0.11 · 0.5m | $0.21 · 0.8m | $0.22 · 0.7m |
| **reconstructed** | **$7.10 · 20.9m** | **$6.94 · 21.4m** | **$6.57 · 23.1m** | **$8.10 · 25.6m** |
| the two **rounds**, outside the run | $0.37 | $0.28 | $0.28 | $0.28 |
| the verifier | $0.56 | $0.56 | $0.44 | $0.48 |
| the observation | $1.75 | $1.87 | $1.61 | $1.81 |

**The orchestrator is the one line that moved, and it moved on both fixtures**: +$0.47 and +$0.80, where every earlier
reading of it — $1.39 to $1.52 on 2026-09-13, $1.40 on 2026-10-26, $1.35 and $1.52 here — sits within thirteen cents
of the others. What the change gave it to do accounts for it. Its requests went from 22 and 20 to 27 and 34, its shell
calls from 7 and 5 to 12 and 8 — the mergeability read before each **fix wave** and before the flip — and every extra
request re-reads the whole session from cache: 0.84–0.94M tokens read became 1.2–1.8M. The build skill grew 17%, to
25.9k characters, and the briefs it writes grew half again, 13.4k and 15.1k characters to 20.4k and 22.6k in
total: the **ledger**, which goes to every implementer after the first and every fix wave, and doubled the second wave's
brief to 6.6k.

**The dispatches did not move with their prompts.** `comments-addresser` grew 34% and `change-request-creator` 32%,
and the waves cost $1.39 and $1.56 before against $1.24 and $1.53 after, the creator's stage 3 $0.66 and $0.34 against
$0.51 and $0.49 — a longer agent file is cached reading, which is the cheapest class there is. Of the forge-issues
fixture's $1.53, the orchestrator is $0.80 and the rest is spread across the stages that always spread, the
**adjudication** first among them at +$0.24.

**Where the wall clock goes**, every stage in series: the implementers are the largest block, 4.5 to 7.6 minutes; the
adjudication is the largest single dispatch, 4 to 5, and the most expensive in all four; the two waves take 4.5 to 5
between them, each round about a minute and a half with its poller, and the orchestrator's own turns between
dispatches 2.5 to 3.5, the one figure up by about a minute.

**What the pair does not license.** Two runs a side, against a 24% spread one plugin has shown back to back, so the
totals say nothing either way; the orchestrator's rise is the only reading outside every earlier one. And the paths
the change added the most prose for never ran: no ticket of the fixture asks for a demonstration, no change request
conflicted and no **check** was red for a cause outside the branch, so an `Evidence:` entry, a wave's conflict merge
and the outside-cause hand-off are all still unpriced. The ledger's saving is unmeasured for the same reason — this
fixture's implementers never rediscovered anything for it to spare them.

## Reading many run directories at once, and the trap in doing it

Nineteen **run directory**s of the refine test were still on disk on 2026-09-13, and the script above reads all of
them for nothing. Doing that is worth it, and pooling the answer is not — **which is the trap, and it is the first
thing to know before you write a median down.**

**Every run staged a different plugin.** The **harness** installs from a **staged copy** of the working tree, so a run
covers what was in front of whoever drove it. Hash the three files a refinement's behaviour lives in and the nineteen
runs fall into **thirteen distinct setups**:

```
for R in /tmp/deliverer-e2e/refine-typescript-library-*/; do
  s=$R/staged-plugin/plugin
  echo "$(basename $R)  $(git hash-object $s/skills/refine/SKILL.md $s/agents/spec-writer.md \
                                          $s/agents/tickets-writer.md | cut -c1-7 | tr '\n' ' ')"
done
```

Five of the thirteen setups ran more than once; eight ran exactly once. So a median over all of them measures **a week
of churn in this repository** and not the cost of any plugin anybody can install. Group first, then read — and expect
most groups to hold one run and settle nothing.

### What the repeated setups say

**The baseline pair** (`3e5a5a0`/`31f5942`/`cb97e56`), driven back to back on 2026-09-13 against one working tree —
`V7q47f` at $9.64 and `lyFnVF` at $11.79 on their own tokens, one flat **sweep** each at $1.60 and $1.95, 17% of the
run in both, 5 and 7 **ticket**s. **This is the group a future change is measured against**, because it is the only one
driven deliberately as a pair rather than assembled out of whatever was on disk. Read it knowing both runs sat in the
cheap regime: the twelve complete runs here that never nested spread $7.81 to $23.39, so a $2.15 gap is what two
non-nesting runs do and not a sign that anything has steadied.

**Two runs of the same setup, a day and a half apart** (`3aa2abd`/`797a553`/`48a8896`) — `011M3h` at $14.20 and
`9mNNti` at $11.81, each with one **sweep**, 8 and 7 **ticket**s — ±$1.20 around $13. It was the only clean reading of
what one setup costs twice until the baseline pair above was driven, and the two agree on the shape: hold the plugin
still, sweep once, and a refinement lands within a couple of dollars of itself.

**Three runs of one setup, and they spread 3×** (`4d9bef8`/`4e0dd7b`/`48a8896`):

| | the run's own tokens | sweeps | how many, how deep | tickets |
|---|---:|---:|---|---:|
| `t4jQOi` | $7.81 | $0.26 | 1, flat | 4 |
| `ivm5LN` | $24.11 | $10.13 | 5, three levels | **0** |
| `CVPs3Q` | $23.72 | $16.09 | 5, three levels | 3 |

**Identical plugin text, and the sweeps run $0.26 to $16.09.** That is the one comparison in this whole directory that
holds the plugin still, and what it says is that **nothing in this repository decides whether a sweep nests**. The
plugin ships no sweeper: `refine/SKILL.md` names a sweep's subject and hands it to whatever general-purpose agent the
host offers. What that agent dispatches below itself is the host's, it varies 60× with the text held constant, and it
varies across Claude Code versions too — nesting happened on `2.1.220` and again on `2.1.269`.

**`ivm5LN` is where that has cost this suite something.** Five sweeps three levels deep, $24.11 against the then-$25
**ceiling**, and its **orchestrator** stopped before stage 4 rather than stranding a half-written ticket set — a
published **spec** and no tickets. That is the reading behind the refine test's raised ceiling. `t4jQOi` ran the same
plugin eight hours earlier for $7.81.

### The one thing that does survive the pooling

**The spec-writer is the largest single item in fourteen of the fifteen complete runs** — and because those fifteen
ran thirteen different setups, that is robustness rather than an artefact. It held for every setup on disk except the
two where the sweeps nested three deep and the writer happened to come in cheap. **That is the stage to attack, and
`bench/` is the instrument for it**; the money it costs in any one setup has to be read in that setup, not off a median
here.
