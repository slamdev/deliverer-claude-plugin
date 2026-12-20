/**
 * The **trace**: one **run**'s whole shape, in order, distilled from the host's own session records
 * (run-observation ticket 02; settled as D5, D6, D7, D18, D19 and D20 in the epic's spec).
 *
 * **Nothing here judges anything.** No model is called, nothing samples and nothing randomises, so
 * the same records produce the same trace byte for byte — which is what lets every ticket after
 * this one be verified by replaying a record instead of spending a run. Two consequences are
 * load-bearing and easy to undo by accident:
 *
 *  - **The key's timestamp is the RUN's own**, read off the first entry that carries one. Nothing
 *    in the body records when distillation happened. A key or a line carrying the moment the
 *    distiller ran would make byte-for-byte replay unmeetable.
 *  - **Directory order is never trusted.** Dispatch records are sorted by file name in
 *    `./records.ts`, because `readdir` promises no order.
 *
 * **What is kept, and what the cap bounds.** Every entry of the session's record is traced, in
 * order, whatever produced it — a session that also held another plugin's skills traces whole,
 * because cutting the entries it did not produce would lose the human's turns between them. Beside
 * each **dispatch** goes the whole of that dispatch's own record, as a slice the reader can see the
 * boundaries of. Nothing is dropped by kind. Volume is all the cap bounds: what an entry CARRIED
 * rides along as a capped excerpt, and the cap tightens as the run grows so a long delivery's trace
 * stays inside a context window (D6).
 *
 * That the excerpt is tight is the design and not a compromise. A dispatch's interior is read by
 * its **dispatch note**, written from that dispatch's slice on its own (D8); what the whole-run
 * reading needs from the trace is a stage's SHAPE, which is the line and not the excerpt.
 *
 * **A round's own review session is deliberately not read.** The session the tools server spawns
 * for a **round** is a top-level record of its own carrying no deliverer attribution — four of them
 * on this machine at 2.2 to 4.5 MB each — and what a round did is already in the `code-reviewer`
 * dispatch's polls, which are in that dispatch's slice. Leaving it out is a decision, not an
 * oversight.
 */
import {
  addTokens,
  arrayField,
  asArray,
  asObject,
  attributionOf,
  bareAgentName,
  numberField,
  objectField,
  requestUsage,
  stringField,
  totalTokens,
  type DispatchRecord,
  type JsonObject,
  type RecordFile,
  type TokenTotals,
} from "./records.ts";
import { pricingOf, type Pricing } from "./rates.ts";

/* ───────────────────────────────────────── the cap ───────────────────────────────────────── */

/**
 * How large the whole trace may get, and how that becomes one entry's share of it.
 *
 * **Measured against the records on disk rather than guessed** (ticket 02). The largest run there
 * is a `deliverer:build` whose records are 11.0 MB across one main record and fifteen per-dispatch
 * ones — 4,036 entries; the delivery the spec measured is 6.9 MB across fourteen files, 2,840
 * entries. Distilled at this budget they come out at 572,842 bytes / 243,989 tokens (cap 68) and
 * 510,870 bytes / 207,352 tokens (cap 131) — a 19× and a 13× reduction, with every entry still
 * present. The token figures were counted by `/v1/messages/count_tokens` rather than estimated, and
 * this content runs about 2.4 bytes to the token: it is timestamps, uuids and JSON rather than
 * prose.
 *
 * **The budget is a ceiling on the file and not a target.** Most entries are shorter than the cap
 * and never spend their share, which is why both runs above land well under it. What the number
 * buys is that no run can produce a trace larger than it while the cap holds.
 *
 * 600,000 characters is roughly a quarter of the long-context window the one synthesis per run
 * holds it in (D9). A quarter, because the synthesis reads the trace, the skill's own installed
 * text and every **dispatch note** together.
 *
 * **It is the budget for a synthesis on a `[1m]` model, and only for one** (rounds-run-in-session
 * review). The synthesis's model is the owner's `code_review_model`, and `./judge.ts`'s
 * `synthesisModel` says which form of it is asked for; a model asked for without that suffix has a
 * window a fifth the size, and this budget alone is past it. `traceBudgetFor` below picks.
 *
 * The floor matters more than the ceiling, and it is where this stops being a bound. A run with
 * enough entries to reach it gets a trace that grows with its entry count — at 40 characters an
 * entry, a run four times the largest measured here would come to about 1.7 MB. That is the honest
 * failure: the alternative is dropping entries, which is the one thing D6 forbids.
 */
export const TRACE_BUDGET_CHARS = 600_000;

/**
 * The budget for a synthesis on a model asked for WITHOUT the `[1m]` suffix — a bare alias's
 * window, or a model nothing here can size (rounds-run-in-session review).
 *
 * **Not a quarter of that window, because what sits beside the trace does not shrink with it.**
 * The notes are capped at `./notes.ts`'s `NOTE_OUTPUT_CHARS` each, the skill and agent files the
 * synthesis opens are the plugin's own size, and the answer and its reasoning are the model's; none
 * of those is smaller for a smaller window. 240,000 characters is roughly 100,000 tokens at the 2.4
 * bytes to the token this content was measured at — half a 200,000-token window, which leaves the
 * other half for those, the same figure and the same arithmetic as a note's own slice.
 *
 * **What it cannot do is make a large delivery fit**, and the floor above is why. Measured on nine
 * runs on the machine this was written on: every refinement (about 2,000 entries) lands at or near
 * this budget, and every `deliverer:build` (3,500 to 9,700 entries) is at the floor already at the
 * long-context budget — 0.57 to 1.2 MB — so a smaller budget changes nothing about it. A delivery
 * judged on a bare window is refused for want of room, which `./judge.ts` reports, and that is why
 * the synthesis asks for the long-context form of the two aliases that have one.
 */
export const BARE_WINDOW_TRACE_BUDGET_CHARS = 240_000;

/**
 * Which budget a trace is distilled at, from the model the synthesis that reads it asks for —
 * `undefined` where it names none and the provider's own default serves it, whose window nothing
 * here knows, so it is given the smaller one.
 */
export function traceBudgetFor(synthesisModel: string | undefined): number {
  return synthesisModel !== undefined && /\[1m\]$/i.test(synthesisModel.trim())
    ? TRACE_BUDGET_CHARS
    : BARE_WINDOW_TRACE_BUDGET_CHARS;
}

/**
 * What a traced line costs before its excerpt: the timestamp, the kind, the label, the turn and —
 * on a turn's first line only — the request id and that turn's token figures. Measured at 78.9 and
 * 79.2 characters a line across the two runs above, and subtracted so the budget bounds the FILE
 * rather than only the excerpts in it. Rounded up, because a line's overhead is the part no cap
 * bounds: get this too low and the budget stops being a ceiling, which is the whole of what it is.
 */
export const LINE_OVERHEAD_CHARS = 80;

export const EXCERPT_CAP_MAX = 800;
export const EXCERPT_CAP_MIN = 40;

export function excerptCapFor(entryCount: number, budgetChars: number): number {
  if (entryCount <= 0) return EXCERPT_CAP_MAX;
  const share = Math.floor(budgetChars / entryCount) - LINE_OVERHEAD_CHARS;
  return Math.min(EXCERPT_CAP_MAX, Math.max(EXCERPT_CAP_MIN, share));
}

/* ──────────────────────────────────── what a trace holds ──────────────────────────────────── */

/**
 * What one traced entry was.
 *
 * Deliberately coarse: this is the vocabulary the ticket names — a dispatch, a question round, a
 * review poll, a task update, a tool call — plus the catch-alls that keep the promise that nothing
 * is left out by kind.
 */
export type TraceKind =
  | "human" //        a message from the human, typed or answered
  | "say" //          the agent's own prose
  | "think" //        the agent's reasoning
  | "dispatch" //     an `Agent` call: one dispatch, opening its slice
  | "dispatched" //   that dispatch's outcome
  | "question" //     an `AskUserQuestion` call: one question round put to the human
  | "answered" //     the human's answer, and how long they were waited on
  | "poll" //         a call to the plugin's own review tools
  | "polled" //       what that call reported
  | "task" //         a task created or updated
  | "tool" //         any other tool call
  | "result" //       any other tool result
  | "note" //         a background task's completion notification
  | "hook" //         the host's own hook summaries
  | "meta"; //        the host's bookkeeping: attachments, snapshots, queue operations

export interface TraceLine {
  /** the entry's own ISO timestamp, where it carries one */
  readonly at: string | undefined;
  readonly kind: TraceKind;
  /** what it was: a tool name, an agent type, an entry type */
  readonly label: string;
  /** the mechanical facts — durations, statuses, token figures — already formatted */
  readonly detail: string;
  /** what the entry carried, collapsed to one line and capped */
  readonly excerpt: string;
  /** set on a `dispatch` line: which dispatch's slice follows */
  readonly dispatch: number | undefined;
}

/** One **dispatch**, and the slice of the trace that is its own record. */
export interface TraceDispatch {
  readonly ordinal: number;
  readonly agentType: string;
  readonly description: string;
  readonly toolUseId: string | undefined;
  readonly agentId: string | undefined;
  readonly recordPath: string | undefined;
  readonly startedAt: string | undefined;
  readonly endedAt: string | undefined;
  readonly durationMs: number | undefined;
  /** what the host said became of it — a claim, and one measured record reads `completed` for a
   *  dispatch whose whole text is an API-error termination */
  readonly status: string | undefined;
  /**
   * Whether this dispatch has FINISHED (run-observation ticket 06).
   *
   * **The one thing "as it lands" needs and no other field carries.** A foreground dispatch is
   * finished when its tool result lands; a background one is not — its result returns
   * `async_launched` in milliseconds and the finish arrives later as a `<task-notification>` with
   * the same tool-use id. Neither `status` nor `endedAt` answers it: `status` is absent on a
   * dispatch the human refused *and* on one still going, and `endedAt` falls back to the
   * dispatch's own last entry, which a record still being written always has.
   */
  readonly finished: boolean;
  /**
   * The host's own word for a dispatch the human refused, off `toolDenialKind` on the result entry
   * — `user-rejected` on all three measured (run-observation ticket 06).
   *
   * A claim like every other field here, and the only signal there is: the refusal's tool result
   * carries `toolUseResult` as a STRING rather than the object every other dispatch's carries, so
   * `status`, `resolvedModel` and every mechanical figure are absent on exactly these.
   */
  readonly refusedBy: string | undefined;
  readonly model: string | undefined;
  readonly background: boolean;
  readonly toolCalls: number | undefined;
  readonly entryCount: number;
  readonly tokens: TokenTotals;
  /**
   * The same tokens in dollars, at `./rates.ts`'s rates
   * (the-observation-reports-the-whole-run ticket 06; D18).
   *
   * **Carried here because this is where the per-request usage already is.** A rate is the request's
   * own — one run's orchestrator and its dispatches need not have been served by the same model — so
   * pricing needs each request and not this dispatch's totals, and `./run-facts.ts` would otherwise
   * have to read every per-dispatch record a second time to get them back. Nothing in the trace's own
   * file prints it: D18 adds no per-dispatch dollar breakdown, and what reads this is the one figure
   * the debrief states for the whole run.
   */
  readonly spend: Pricing;
  /** the dispatch's **report** — the only thing a dispatch returns — capped like every excerpt */
  readonly report: string;
  /**
   * The same **report**, uncapped, for the reader that has to weigh it rather than glance at it.
   *
   * `report` above is cut to the trace's own excerpt cap, and that cap is a share of the whole
   * run's budget: on the thirteen-dispatch delivery this was measured against it came to **131
   * characters**, against reports of five and six thousand. A **dispatch note** is asked what its
   * dispatch reported against what it actually did (run-observation ticket 06), and 131 characters
   * of a six-thousand-character report is not a report — that ticket's paid verification found
   * three notes stating that a report had left out findings that were in it, past the cut. So the
   * note is handed the whole thing and applies a cap of its own, which is wide enough to be one.
   * The trace's own closing line still carries the capped one, capped once, exactly as before.
   */
  readonly reportInFull: string;
  readonly lines: readonly TraceLine[];
  /**
   * How many times the **orchestrator** continued this dispatch's agent with `SendMessage` — a
   * **put-back** — counted off its own record (observer-debrief-defects ticket 08).
   *
   * **The record, because that is where a continue lands.** Ticket 01 read all 73 continues to a
   * `deliverer:*` agent on this machine: every one APPENDS to the agent's existing record, opening
   * with a `user` entry whose `origin.kind` is `coordinator`, and none starts a record of its own.
   * So one dispatch's record can hold several attempts, and its tokens were always summed over all
   * of them.
   */
  readonly continues: number;
  /**
   * How many of those continues have RETURNED, by the notifications the run's own record carries.
   *
   * A continue's finish is a `<task-notification>` naming this agent's id under `<task-id>` and the
   * `SendMessage` call's id under `<tool-use-id>` — never the `Agent` call's, so `finished` above
   * says nothing about it (ticket 01). The dispatch note is rewritten once this reaches
   * `continues`, which is the moment the stage's last attempt is over.
   */
  readonly continuesReturned: number;
  /** the last timestamp in this dispatch's own record, which a continue moves */
  readonly lastEntryAt: string | undefined;
}

/**
 * One **forked skill**'s record: work a dispatch did through a skill that ran as an agent of its
 * own beneath it (rounds-run-in-session ticket 04).
 *
 * **Not a dispatch, and never counted as one.** No `Agent` call in the run's own record starts it,
 * so it has no ordinal of its own, no **dispatch note** and no slice of the run in order. It is
 * the platform's `code-review` in every run measured, which is what an **in-session review** is:
 * `./run-facts.ts` reads one beneath a `code-reviewer` dispatch as that dispatch's **round**.
 *
 * **Its record is read for its tokens and its timestamps, and for nothing else** (ADR-0018). What
 * the forked skill itself says is the review — prose about somebody else's change request, and
 * every finding in it — so no line, excerpt or report of it is kept here, and the trace's own file
 * prints this as figures alone.
 */
export interface TraceForkedSkill {
  readonly agentId: string;
  /** the skill the host's marker names, or `REVIEW_FORK` where its parent link alone named it */
  readonly skillName: string;
  /** the agent the forked skill's sidecar names as its parent, as written */
  readonly parentAgentId: string | undefined;
  /** the ordinal of the dispatch that agent is, or `undefined` where none of this record's is */
  readonly parentOrdinal: number | undefined;
  /**
   * the forked skill's own model, off its sidecar, which is the dispatch's — or, where the sidecar
   * names none, the model its own requests were served by (the paid build run of 2026-12-20: the
   * review fork's sidecar carried no `model`, and its assistant entries said `claude-sonnet-5-5`)
   */
  readonly model: string | undefined;
  readonly finished: boolean | undefined;
  readonly recordPath: string;
  readonly entryCount: number;
  readonly startedAt: string | undefined;
  readonly endedAt: string | undefined;
  readonly durationMs: number | undefined;
  readonly tokens: TokenTotals;
  /** its tokens priced at `./rates.ts`'s rates — an estimate, as the run's own spend is */
  readonly spend: Pricing;
}

/**
 * One **question round** a refinement asked in text: a turn of its own that ended with nothing in
 * flight, nothing unanswered and no word of `/deliverer:build`, and the turn the human typed after
 * it (a-question-round-may-be-plain-text ticket 01; the spec's **The rule both readers apply**).
 *
 * **Positions and timestamps, and nothing the turn said.** The run's prose is already on its own
 * line, so a question round carries where it sits and never what it asked (ADR-0018). Found by
 * `./run-facts.ts`'s `runBoundsOf`, which is where the extent it has to lie inside is settled, and
 * handed to `buildTrace` so the trace and the debrief count off the one reading.
 */
export interface TraceTextRound {
  /** the turn's last entry — the run's own, and the act a **waiting** run is waiting after */
  readonly askedIndex: number;
  readonly askedAt: string | undefined;
  /** the turn the human typed next, or `undefined` while nobody has */
  readonly answerIndex: number | undefined;
  readonly answeredAt: string | undefined;
}

export interface TraceCounts {
  readonly entries: number;
  readonly ownEntries: number;
  readonly dispatchEntries: number;
  readonly dispatches: number;
  /** every question round, whichever way it was asked */
  readonly questionRounds: number;
  /** how many of `questionRounds` were asked in text (a-question-round-may-be-plain-text) */
  readonly textRounds: number;
  readonly reviewPolls: number;
  readonly taskUpdates: number;
  /** tool calls in the run's own record */
  readonly toolCalls: number;
  /** tool calls inside the dispatches, where most of a delivery's are */
  readonly dispatchToolCalls: number;
}

/** The stand-in a run that created no task is keyed by. Never a guess at what the slug was. */
export const UNKNOWN_SLUG = "unknown-slug";

/**
 * The slug a task subject opens with, or `undefined` where it opens with none. Both skills write
 * `<slug>: implement every ticket (4/21)`; nothing past the colon is ever read here (ADR-0018).
 * One reading for the trace's key and the run facts' last slug, so the two can never disagree on
 * what counts as one.
 */
export function slugIn(subject: string | undefined): string | undefined {
  if (subject === undefined) return undefined;
  return /^([A-Za-z0-9][A-Za-z0-9._-]*):\s/.exec(subject)?.[1];
}

/** The stand-in for a record with no timestamped entry at all. */
export const UNKNOWN_STAMP = "unknown-start";

export interface Trace {
  readonly recordPath: string;
  readonly sessionId: string | undefined;
  /** the plugin skills that produced entries here, in first-seen order */
  readonly skills: readonly string[];
  /**
   * The run's KEY: the first task update's slug, which names the observation directory, the
   * identity file and every later run's lookup of this one. Never moved by a rename.
   */
  readonly slug: string;
  /** false when no task update carried one, and `slug` is therefore the stand-in */
  readonly slugRead: boolean;
  /**
   * The last task update's slug in the whole record, and `slug` itself where none ever differed
   * (observer-debrief-defects ticket 05). A renamed epic's debrief carried the name it was opened
   * under and no other (refine #9), so a human looking for it by the name it ended with found
   * nothing. It is carried and printed, never keyed by: the debrief's headline reads the RUN's
   * last, `RunFacts.lastSlug`, because a record can go on past the run into another epic's tasks.
   */
  readonly lastSlug: string;
  readonly startedAt: string | undefined;
  readonly endedAt: string | undefined;
  readonly durationMs: number | undefined;
  readonly counts: TraceCounts;
  readonly tokens: TokenTotals;
  readonly ownTokens: TokenTotals;
  readonly excerptCap: number;
  readonly elidedChars: number;
  /** what could not be read, in the words a reader of the trace needs */
  readonly losses: readonly string[];
  readonly lines: readonly TraceLine[];
  readonly dispatches: readonly TraceDispatch[];
  /** every forked skill's record beside the run's, in file-name order; empty where none ran */
  readonly forkedSkills: readonly TraceForkedSkill[];
}

/* ──────────────────────────────────── building the trace ──────────────────────────────────── */

/**
 * Tool names that are the plugin's own review tools, wherever the host namespaced the server.
 *
 * Exported for `./run-facts.ts`, which counts a run's **round**s off the same rule (ticket 03).
 * One definition of what a poll is, so a trace and a debrief can never disagree about it.
 */
export function isReviewTool(name: string): boolean {
  // The host's MCP tool names are `mcp__<server>__<tool>`, and the server's name depends on how the
  // plugin was installed — `mcp__plugin_deliverer_tools__code_review_status` on this machine. So
  // the match is on the plugin's name and the tool's, never on the whole string. A claim, like
  // everything else about the format.
  return name.startsWith("mcp__") && name.includes("deliverer") && name.includes("code_review_");
}

/** Exported for the same reason `isReviewTool` is: `./run-facts.ts` reads the task list too. */
export const TASK_TOOLS = new Set(["TaskCreate", "TaskUpdate"]);

/** How many characters a cap took off what the entries carried. The caller's, and added to. */
export interface Elision {
  chars: number;
}

/** An entry's text on one line, with nothing taken off it. The cap is the caller's to apply. */
function collapse(value: unknown): string {
  const text = typeof value === "string" ? value : value === undefined ? "" : safeStringify(value);
  return text.replace(/\s+/g, " ").trim();
}

function excerpt(value: unknown, cap: number, elision: Elision): string {
  const collapsed = collapse(value);
  if (collapsed.length <= cap) return collapsed;
  elision.chars += collapsed.length - cap;
  return `${collapsed.slice(0, cap)}…(+${collapsed.length - cap})`;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    // A record the host wrote is JSON, so this is unreachable through the parser — but a cycle
    // introduced by a future reader of this module must not take the trace down with it.
    return String(value);
  }
}

/**
 * The text of a message's content, whether it is a bare string or a list of blocks. Exported
 * because `./run-facts.ts` reaches into the same entries and must read them the same way.
 */
export function contentBlocks(message: JsonObject | undefined): readonly JsonObject[] {
  const content = message === undefined ? undefined : message["content"];
  if (typeof content === "string") return [{ type: "text", text: content }];
  const blocks: JsonObject[] = [];
  for (const block of arrayField(message, "content")) {
    const object = asObject(block);
    if (object !== undefined) blocks.push(object);
  }
  return blocks;
}

export interface DistilInput {
  readonly record: RecordFile;
  readonly dispatchRecords: readonly DispatchRecord[];
  /** losses the reader already knows about, carried into the trace's own header */
  readonly losses: readonly string[];
  /** the whole trace's budget in characters, which `traceBudgetFor` sizes to its synthesis */
  readonly budgetChars: number;
  /**
   * The question rounds the run asked in text, as positions in `record` — read off the extent by
   * `./run-facts.ts`'s `runBoundsOf`, because a turn end is only a question round inside a
   * refinement's own extent and this module knows no extent (a-question-round-may-be-plain-text
   * ticket 01).
   */
  readonly textRounds: readonly TraceTextRound[];
}

/**
 * Where each question round asked in text sits, by the position of the turn that asked it and by
 * the position of the answer typed to it.
 *
 * **The one lookup the trace and the human-time figures read those rounds through**
 * (a-question-round-may-be-plain-text review), so the line the trace prints and the figure the
 * debrief counts are found the same way. `offset` is where the caller's own list starts in the
 * session's record: `buildTrace` walks the whole record and passes none, the facts walk the run's
 * window and pass where it starts.
 */
export function textRoundsAt(
  rounds: readonly TraceTextRound[],
  offset = 0,
): {
  readonly asked: ReadonlyMap<number, TraceTextRound>;
  readonly answered: ReadonlyMap<number, TraceTextRound>;
} {
  const asked = new Map<number, TraceTextRound>();
  const answered = new Map<number, TraceTextRound>();
  for (const round of rounds) {
    asked.set(round.askedIndex - offset, round);
    if (round.answerIndex !== undefined) answered.set(round.answerIndex - offset, round);
  }
  return { asked, answered };
}

/**
 * How many of a run's question rounds were asked in text, as the clause that follows their count:
 * `, 2 of them asked in text`, `, all asked in text`, and nothing at all where none were.
 *
 * **One wording for the trace's header, the debrief's line and the judge's prompt**
 * (a-question-round-may-be-plain-text review), which all say the same thing. Nothing where none
 * were asked in text, so a run asked wholly through the tool reads exactly as it always did.
 */
export function askedInTextClause(questionRounds: number, textRounds: number): string {
  if (textRounds === 0) return "";
  if (textRounds < questionRounds) return `, ${textRounds} of them asked in text`;
  return questionRounds === 1 ? ", asked in text" : ", all asked in text";
}

/**
 * `1 line` / `4 lines`.
 *
 * These losses are printed in the **debrief**, which is a document a human forwards unread to
 * somebody else — and `1 line(s)` in one is the first thing its reader meets.
 */
export function lineCount(count: number): string {
  return count === 1 ? "1 line" : `${count} lines`;
}

/**
 * `1 entry` / `13 entries`, for any pair of words — never `1 entry/entries`, and never a figure with
 * a slash in it, in a document a human forwards unread.
 *
 * Here rather than in the two modules that write those documents, which each had a copy of it
 * (the-observation-reports-the-whole-run tickets 05 and 06 landed the second): both already read
 * this module for `formatDuration` and `lineCount` above, so the prose helpers are one set in the
 * place the import direction already ran. Two copies of a rule about how a number reads is exactly
 * the thing that drifts unnoticed, because either copy on its own looks right.
 */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function buildTrace(input: DistilInput): Trace {
  const own = input.record.entries;
  const dispatchEntryCount = input.dispatchRecords.reduce(
    (total, record) => total + record.file.entries.length,
    0,
  );
  // A forked skill's entries are never traced as lines (`forkedSkillsOf`), so they take no share of
  // the budget the excerpt cap divides among the lines that are — and a run with no forked skill
  // divides it as before.
  const forkedSkillEntryCount = input.dispatchRecords
    .filter((record) => record.forkedSkill !== undefined)
    .reduce((total, record) => total + record.file.entries.length, 0);
  const traced = own.length + dispatchEntryCount - forkedSkillEntryCount;
  const cap = excerptCapFor(traced, input.budgetChars);
  const elision: Elision = { chars: 0 };
  const losses = [...input.losses];
  if (input.record.unreadableLines.length > 0) {
    losses.push(
      `this trace is missing ${lineCount(input.record.unreadableLines.length)} of the run's own ` +
        `record — not readable JSON, first at line ${input.record.unreadableLines[0]}; a record ` +
        `still being written ends in one`,
    );
  }
  for (const record of input.dispatchRecords) {
    if (record.file.unreadableLines.length === 0) continue;
    losses.push(
      `this trace is missing ${lineCount(record.file.unreadableLines.length)} of dispatch ` +
        `record ${record.agentId} — not readable JSON`,
    );
  }

  // Which tool calls report their own outcome on their own line — a dispatch's status and duration,
  // a question round's answer — so the raw result is not traced a second time at the trace's
  // expense. Collected in one pass rather than searched per result.
  const answeredOnTheirCall = new Set<string>();
  for (const entry of own) {
    if (stringField(entry, "type") !== "assistant") continue;
    for (const block of contentBlocks(objectField(entry, "message"))) {
      const name = stringField(block, "name");
      const id = stringField(block, "id");
      if (id !== undefined && (name === "Agent" || name === "AskUserQuestion")) {
        answeredOnTheirCall.add(id);
      }
    }
  }

  // Where a tool call's answer is, so a dispatch, a question round and a poll can each carry their
  // own outcome on the line that raised them.
  const resultsByToolUse = new Map<string, { entry: JsonObject; block: JsonObject }>();
  const notificationsByToolUse = new Map<string, JsonObject>();
  // Which notifications name each agent, by the tool-use id they carry: a continue's finish carries
  // the `SendMessage`'s id rather than the dispatch's own (ticket 08, on ticket 01's reading).
  const notifiedByAgent = new Map<string, Set<string>>();
  for (const entry of own) {
    const type = stringField(entry, "type");
    if (type === "user") {
      for (const block of contentBlocks(objectField(entry, "message"))) {
        const id = stringField(block, "tool_use_id");
        if (id !== undefined && !resultsByToolUse.has(id)) {
          resultsByToolUse.set(id, { entry, block });
        }
      }
    }
    if (type === "queue-operation") {
      // A dispatch launched in the background returns in milliseconds and reports its finish later
      // as a `<task-notification>` carrying the same tool-use id. The host writes the same
      // notification twice, `enqueue` then `remove`; the first is the one that says when.
      const content = stringField(entry, "content");
      const id = content === undefined ? null : /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(content);
      if (id?.[1] !== undefined && !notificationsByToolUse.has(id[1])) {
        notificationsByToolUse.set(id[1], entry);
      }
      const agent = content === undefined ? null : /<task-id>([^<]+)<\/task-id>/.exec(content);
      if (id?.[1] !== undefined && agent?.[1] !== undefined) {
        const seen = notifiedByAgent.get(agent[1]) ?? new Set<string>();
        notifiedByAgent.set(agent[1], seen.add(id[1]));
      }
    }
  }

  // Each dispatch's own record, found by the `toolUseId` its sidecar carries. Sidecars were checked
  // against three runs and matched every call, but the link is a claim: a record nothing claims is
  // still traced, at the end, and said so.
  const byToolUse = new Map<string, DispatchRecord>();
  for (const record of input.dispatchRecords) {
    const id = record.sidecar?.toolUseId;
    if (id !== undefined) byToolUse.set(id, record);
  }
  const attached = new Set<DispatchRecord>();

  const usageOf = usageReporter(own);
  const dispatches: TraceDispatch[] = [];
  const lines: TraceLine[] = [];
  let questionRounds = 0;
  let textRounds = 0;
  let reviewPolls = 0;
  let taskUpdates = 0;
  let toolCalls = 0;
  let slug: string | undefined;
  let lastSlug: string | undefined;
  // A question round asked in text is numbered with the rest, in the order it was asked, and its
  // answer is the turn the human typed after it (a-question-round-may-be-plain-text ticket 01).
  const inText = textRoundsAt(input.textRounds);
  const ordinals = new Map<TraceTextRound, number>();

  for (const [index, entry] of own.entries()) {
    const at = stringField(entry, "timestamp");
    const type = stringField(entry, "type");

    if (type === "assistant") {
      // Asked ONCE per entry, and put on whatever line that entry becomes. The reporter states a
      // request's figures on its first line only, so calling it for a line that then discards the
      // answer would lose that turn's tokens altogether.
      const usage = usageOf(entry);
      for (const block of contentBlocks(objectField(entry, "message"))) {
        const blockType = stringField(block, "type");
        if (blockType === "tool_use") {
          toolCalls += 1;
          const name = stringField(block, "name") ?? "?";
          const toolUseId = stringField(block, "id");
          const toolInput = objectField(block, "input");
          if (name === "Agent") {
            const record = toolUseId === undefined ? undefined : byToolUse.get(toolUseId);
            if (record !== undefined) attached.add(record);
            const dispatch = buildDispatch({
              ordinal: dispatches.length + 1,
              at,
              toolUseId,
              toolInput,
              record,
              result: toolUseId === undefined ? undefined : resultsByToolUse.get(toolUseId),
              notification:
                toolUseId === undefined ? undefined : notificationsByToolUse.get(toolUseId),
              notifiedByAgent,
              cap,
              elision,
              losses,
            });
            dispatches.push(dispatch);
            lines.push({
              at,
              kind: "dispatch",
              label: `#${dispatch.ordinal} ${dispatch.agentType}`,
              detail: [
                quoted(dispatch.description),
                dispatch.background ? "in the background" : "",
                usage,
              ]
                .filter((it) => it !== "")
                .join(" "),
              excerpt: excerpt(stringField(toolInput, "prompt"), cap, elision),
              dispatch: dispatch.ordinal,
            });
            const ended = dispatchEndLine(dispatch);
            if (ended !== undefined) lines.push(ended);
            continue;
          }
          if (name === "AskUserQuestion") {
            questionRounds += 1;
            const asked = arrayField(toolInput, "questions");
            lines.push({
              at,
              kind: "question",
              label: `round ${questionRounds}`,
              detail: `${asked.length} question(s): ${asked
                .map((it) => quoted(stringField(asObject(it), "header") ?? "?"))
                .join(" ")} ${usage}`.trim(),
              excerpt: excerpt(toolInput, cap, elision),
              dispatch: undefined,
            });
            const answer = toolUseId === undefined ? undefined : resultsByToolUse.get(toolUseId);
            if (answer !== undefined) {
              const answeredAt = stringField(answer.entry, "timestamp");
              lines.push({
                at: answeredAt,
                kind: "answered",
                label: `round ${questionRounds}`,
                detail: `waited on the human for ${formatDuration(elapsed(at, answeredAt))}`,
                excerpt: excerpt(answer.block["content"], cap, elision),
                dispatch: undefined,
              });
            }
            continue;
          }
          if (isReviewTool(name)) {
            reviewPolls += 1;
            lines.push({
              at,
              kind: "poll",
              label: name.slice(name.indexOf("__code_review_") + 2),
              detail: usage,
              excerpt: excerpt(toolInput, cap, elision),
              dispatch: undefined,
            });
            continue;
          }
          if (TASK_TOOLS.has(name)) {
            taskUpdates += 1;
            const subject = stringField(toolInput, "subject");
            // The slug: both skills prefix every task subject with it — `<slug>: implement every
            // ticket (4/21)`. Checked against all eight runs on disk, refinements and deliveries
            // alike. The FIRST subject that carries one wins, so a later task cannot move the key;
            // the last is kept beside it for the headline alone (ticket 05).
            const named = slugIn(subject);
            if (named !== undefined) {
              slug ??= named;
              lastSlug = named;
            }
            lines.push({
              at,
              kind: "task",
              label: name,
              detail: usage,
              excerpt: excerpt(toolInput, cap, elision),
              dispatch: undefined,
            });
            continue;
          }
          lines.push({
            at,
            kind: "tool",
            label: name,
            detail: [stringField(toolInput, "description") ?? "", usage]
              .filter((it) => it !== "")
              .join(" "),
            excerpt: excerpt(toolInput, cap, elision),
            dispatch: undefined,
          });
          continue;
        }
        lines.push({
          at,
          kind: blockType === "thinking" ? "think" : "say",
          label: modelLabel(entry),
          detail: usage,
          excerpt: excerpt(
            blockType === "thinking" ? stringField(block, "thinking") : stringField(block, "text"),
            cap,
            elision,
          ),
          dispatch: undefined,
        });
      }
      // **A question round asked in text is a question line of its own, after the turn that asked
      // it** (a-question-round-may-be-plain-text ticket 01). It carries no excerpt: what it asked is
      // the run's prose, already on the line above, and a second copy is a second thing to leak.
      const asked = inText.asked.get(index);
      if (asked !== undefined) {
        questionRounds += 1;
        textRounds += 1;
        ordinals.set(asked, questionRounds);
        lines.push({
          at,
          kind: "question",
          label: `round ${questionRounds}`,
          detail: "asked in text",
          excerpt: "",
          dispatch: undefined,
        });
      }
      continue;
    }

    if (type === "user") {
      // Its answer is the human's own line below, so this one carries the wait and no excerpt.
      const answering = inText.answered.get(index);
      const ordinal = answering === undefined ? undefined : ordinals.get(answering);
      if (answering !== undefined && ordinal !== undefined) {
        lines.push({
          at,
          kind: "answered",
          label: `round ${ordinal}`,
          detail: `waited on the human for ${formatDuration(elapsed(answering.askedAt, at))}`,
          excerpt: "",
          dispatch: undefined,
        });
      }
      for (const block of contentBlocks(objectField(entry, "message"))) {
        const toolUseId = stringField(block, "tool_use_id");
        if (toolUseId !== undefined) {
          // A tool result whose call already carried it — a dispatch's outcome, a question's answer
          // — is on that call's line. This is every other tool result.
          if (answeredOnTheirCall.has(toolUseId)) continue;
          lines.push({
            at,
            kind: "result",
            label: field(block, "is_error") === true ? "error" : "ok",
            detail: "",
            excerpt: excerpt(block["content"], cap, elision),
            dispatch: undefined,
          });
          continue;
        }
        lines.push({
          at,
          kind: "human",
          label: entry["isMeta"] === true ? "injected" : "",
          detail: "",
          excerpt: excerpt(stringField(block, "text"), cap, elision),
          dispatch: undefined,
        });
      }
      continue;
    }

    lines.push(bookkeepingLine(entry, at, type, cap, elision));
  }

  for (const record of input.dispatchRecords) {
    if (attached.has(record)) continue;
    // A forked skill's record is work inside a dispatch rather than a dispatch nothing claims, so
    // it is placed beneath its parent below instead of traced here as unplaced (ticket 04).
    if (record.forkedSkill !== undefined) continue;
    // A dispatch record nothing in the run's own record claims. Traced anyway, at the end, because
    // dropping it would lose a whole stage — and said, because an unclaimed record means either the
    // link moved or the run started an agent this trace cannot place.
    const dispatch = buildDispatch({
      ordinal: dispatches.length + 1,
      at: undefined,
      toolUseId: record.sidecar?.toolUseId,
      toolInput: undefined,
      record,
      result: undefined,
      notification: undefined,
      notifiedByAgent,
      cap,
      elision,
      losses,
    });
    dispatches.push(dispatch);
    losses.push(
      `the dispatch record ${record.agentId} is not claimed by any Agent call in the run's own ` +
        `record, so it is traced last as #${dispatch.ordinal} rather than in its place`,
    );
    lines.push({
      at: dispatch.startedAt,
      kind: "dispatch",
      label: `#${dispatch.ordinal} ${dispatch.agentType}`,
      detail: "unplaced — no Agent call in the run's own record claims this record",
      excerpt: "",
      dispatch: dispatch.ordinal,
    });
  }

  const forkedSkills = forkedSkillsOf(input.dispatchRecords, dispatches, losses);
  const ownTokens = totalTokens(requestUsage(own).values());
  const tokens = forkedSkills.reduce(
    (total, forked) => addTokens(total, forked.tokens),
    dispatches.reduce((total, dispatch) => addTokens(total, dispatch.tokens), ownTokens),
  );
  const stamps = own.map((entry) => stringField(entry, "timestamp")).filter(isString);
  const startedAt = stamps[0];
  const endedAt = [...stamps, ...dispatches.map((it) => it.endedAt).filter(isString)]
    .slice()
    .sort()
    .at(-1);
  if (startedAt === undefined) {
    losses.push("no entry in the run's own record carries a timestamp, so the run has no window");
  }
  if (slug === undefined) {
    losses.push(
      `no task update carried a slug, so this trace is keyed by "${UNKNOWN_SLUG}" — the run left ` +
        `before it created a task`,
    );
  }

  return {
    recordPath: input.record.path,
    sessionId: own.map((entry) => stringField(entry, "sessionId")).find(isString),
    skills: attributionOf(own),
    slug: slug ?? UNKNOWN_SLUG,
    slugRead: slug !== undefined,
    lastSlug: lastSlug ?? UNKNOWN_SLUG,
    startedAt,
    endedAt,
    durationMs: elapsed(startedAt, endedAt),
    counts: {
      entries: own.length + dispatchEntryCount,
      ownEntries: own.length,
      dispatchEntries: dispatchEntryCount,
      dispatches: dispatches.length,
      questionRounds,
      textRounds,
      reviewPolls:
        reviewPolls + dispatches.reduce((total, it) => total + linesOfKind(it, "poll"), 0),
      taskUpdates,
      toolCalls,
      dispatchToolCalls: dispatches.reduce(
        (total, it) =>
          total + linesOfKind(it, "tool") + linesOfKind(it, "poll") + linesOfKind(it, "task"),
        0,
      ),
    },
    tokens,
    ownTokens,
    excerptCap: cap,
    elidedChars: elision.chars,
    losses,
    lines,
    dispatches,
    forkedSkills,
  };
}

/**
 * Every forked skill's record, placed beneath the dispatch its sidecar names (ticket 04).
 *
 * Read for usage and timestamps alone: `requestUsage` and the entries' own `timestamp` fields are
 * the whole of what is taken from a forked skill's record, so nothing it said can reach a line
 * (ADR-0018). A forked skill naming no dispatch of this record is still counted in the trace's
 * tokens — its tokens were spent in this session — and said, because a round can only be read off a
 * forked skill that is placed.
 */
function forkedSkillsOf(
  records: readonly DispatchRecord[],
  dispatches: readonly TraceDispatch[],
  losses: string[],
): readonly TraceForkedSkill[] {
  const byAgent = new Map<string, TraceDispatch>();
  for (const dispatch of dispatches) {
    if (dispatch.agentId !== undefined) byAgent.set(dispatch.agentId, dispatch);
  }
  const forkedSkills: TraceForkedSkill[] = [];
  for (const record of records) {
    const skillName = record.forkedSkill;
    if (skillName === undefined) continue;
    const parentAgentId = record.sidecar?.parentAgentId;
    const parent = parentAgentId === undefined ? undefined : byAgent.get(parentAgentId);
    const entries = record.file.entries;
    const usages = requestUsage(entries);
    const stamps = entries
      .map((entry) => stringField(entry, "timestamp"))
      .filter(isString)
      .sort();
    if (parent === undefined) {
      losses.push(
        `the forked \`${skillName}\` record ${record.agentId} names no dispatch of this record ` +
          `as its parent, so its tokens are in the whole run's figure and it is read as no round`,
      );
    }
    forkedSkills.push({
      agentId: record.agentId,
      skillName,
      parentAgentId,
      parentOrdinal: parent?.ordinal,
      model:
        record.sidecar?.model ?? [...usages.values()].map((it) => it.model).find(isString),
      finished: record.sidecar?.finished,
      recordPath: record.file.path,
      entryCount: entries.length,
      startedAt: stamps[0],
      endedAt: stamps.at(-1),
      durationMs: elapsed(stamps[0], stamps.at(-1)),
      tokens: totalTokens(usages.values()),
      spend: pricingOf(usages.values()),
    });
  }
  return forkedSkills;
}

function linesOfKind(dispatch: TraceDispatch, kind: TraceKind): number {
  return dispatch.lines.filter((line) => line.kind === kind).length;
}

function field(object: JsonObject, key: string): unknown {
  return object[key];
}

function isString(value: string | undefined): value is string {
  return value !== undefined;
}

function quoted(value: string): string {
  return value === "" ? "" : `"${value}"`;
}

function bookkeepingLine(
  entry: JsonObject,
  at: string | undefined,
  type: string | undefined,
  cap: number,
  elision: Elision,
): TraceLine {
  const content = stringField(entry, "content") ?? "";
  if (type === "queue-operation" && content.includes("<task-notification>")) {
    return {
      at,
      kind: "note",
      label: stringField(entry, "operation") ?? "",
      detail: "",
      excerpt: excerpt(content, cap, elision),
      dispatch: undefined,
    };
  }
  if (type === "system") {
    return {
      at,
      kind: "hook",
      label: stringField(entry, "subtype") ?? "system",
      detail: "",
      excerpt: excerpt(entry, cap, elision),
      dispatch: undefined,
    };
  }
  return {
    at,
    kind: "meta",
    label:
      type === "attachment"
        ? `attachment ${stringField(objectField(entry, "attachment"), "type") ?? "?"}`
        : (type ?? "?"),
    detail: "",
    excerpt: excerpt(entry, cap, elision),
    dispatch: undefined,
  };
}

/* ──────────────────────────────────── one dispatch's slice ──────────────────────────────────── */

interface DispatchInput {
  readonly ordinal: number;
  readonly at: string | undefined;
  readonly toolUseId: string | undefined;
  readonly toolInput: JsonObject | undefined;
  readonly record: DispatchRecord | undefined;
  readonly result: { entry: JsonObject; block: JsonObject } | undefined;
  readonly notification: JsonObject | undefined;
  readonly notifiedByAgent: ReadonlyMap<string, ReadonlySet<string>>;
  readonly cap: number;
  readonly elision: Elision;
  readonly losses: string[];
}

/**
 * Every entry of one **dispatch**'s own record, as trace lines, at whatever cap the caller sets.
 *
 * **Two readers run this over the same entries at two different caps**, which is why it is a
 * function rather than a loop inside `buildDispatch`. The trace runs it at D6's cap — a share of the
 * whole run's budget spread over every entry of every record — and a **dispatch note** runs it again
 * over that one dispatch's record at its own, far wider budget (`./notes.ts`). Nothing here reads the
 * run's own record or the dispatch's tool result, so one dispatch's lines are a function of that
 * dispatch's entries alone, and re-running it costs nothing but the reading.
 *
 * `lastSaid` is the last thing the agent itself said, kept UNCAPPED as the loop goes past it: a
 * dispatch with no tool result of its own — a background one, or one the run stopped inside — has it
 * for a **report**, and `reportInFull` has to hand that over whole. Reading it back off the lines
 * afterwards would read the caller's cut of it, which is what ticket 06's paid verification caught a
 * note calling a report "cut off mid-content" over.
 */
export function dispatchLines(
  entries: readonly JsonObject[],
  cap: number,
  elision: Elision,
): { readonly lines: readonly TraceLine[]; readonly lastSaid: string } {
  const lines: TraceLine[] = [];
  const usageOf = usageReporter(entries);
  let lastSaid = "";
  for (const entry of entries) {
    const at = stringField(entry, "timestamp");
    const type = stringField(entry, "type");
    if (type === "assistant") {
      const usage = usageOf(entry);
      for (const block of contentBlocks(objectField(entry, "message"))) {
        const blockType = stringField(block, "type");
        if (blockType === "tool_use") {
          const name = stringField(block, "name") ?? "?";
          const toolInput = objectField(block, "input");
          lines.push({
            at,
            kind: isReviewTool(name) ? "poll" : TASK_TOOLS.has(name) ? "task" : "tool",
            label: isReviewTool(name) ? name.slice(name.indexOf("__code_review_") + 2) : name,
            detail: [stringField(toolInput, "description") ?? "", usage]
              .filter((it) => it !== "")
              .join(" "),
            excerpt: excerpt(toolInput, cap, elision),
            dispatch: undefined,
          });
          continue;
        }
        const said = blockType === "thinking" ? "" : collapse(stringField(block, "text"));
        if (said !== "") lastSaid = said;
        lines.push({
          at,
          kind: blockType === "thinking" ? "think" : "say",
          label: modelLabel(entry),
          detail: usage,
          excerpt: excerpt(
            blockType === "thinking" ? stringField(block, "thinking") : stringField(block, "text"),
            cap,
            elision,
          ),
          dispatch: undefined,
        });
      }
      continue;
    }
    if (type === "user") {
      for (const block of contentBlocks(objectField(entry, "message"))) {
        const isResult = stringField(block, "tool_use_id") !== undefined;
        lines.push({
          at,
          kind: isResult ? "result" : "human",
          label: isResult ? (field(block, "is_error") === true ? "error" : "ok") : "",
          detail: "",
          excerpt: excerpt(
            isResult ? block["content"] : stringField(block, "text"),
            cap,
            elision,
          ),
          dispatch: undefined,
        });
      }
      continue;
    }
    lines.push(bookkeepingLine(entry, at, type, cap, elision));
  }
  return { lines, lastSaid };
}

/**
 * Whether the entry carrying an `Agent` call's tool result says the dispatch went to the background,
 * so its finish is a `<task-notification>` and not this result.
 *
 * Exported for `./run-facts.ts`, whose reading of a question round asked in text has to know which
 * dispatches are still in flight at a turn's end (a-question-round-may-be-plain-text ticket 01). One
 * definition, so a dispatch the trace calls background is the one that reading waits on.
 */
export function launchedInBackground(resultEntry: JsonObject | undefined): boolean {
  const outcome = asObject(resultEntry?.["toolUseResult"]);
  return (
    stringField(outcome, "status") === "async_launched" || field(outcome ?? {}, "isAsync") === true
  );
}

function buildDispatch(input: DispatchInput): TraceDispatch {
  const outcome = asObject(input.result?.entry["toolUseResult"]);
  const sidecar = input.record?.sidecar;
  const background = launchedInBackground(input.result?.entry);
  const notificationAt = stringField(input.notification, "timestamp");
  const resultAt = stringField(input.result?.entry, "timestamp");
  // A background dispatch's tool result lands in milliseconds and says nothing about the work; its
  // finish is the `<task-notification>` carrying the same tool-use id. Taking the result's own
  // timestamp would report a twenty-minute stage as having taken 17ms, so it is not a fallback —
  // where there is no notification the dispatch's own last entry is, below.
  const endedAt = background ? notificationAt : resultAt;
  const reportedDuration = numberField(outcome, "totalDurationMs");

  const entries = input.record?.file.entries ?? [];
  // Grouped once and read twice, as tokens and as dollars (ticket 06; D18): a second
  // `requestUsage` pass over a dispatch record — 11 MB across 16 files on the largest delivery
  // measured — would buy nothing but the same map again.
  const usages = requestUsage(entries);
  const { lines, lastSaid } = dispatchLines(entries, input.cap, input.elision);

  if (input.record === undefined) {
    input.losses.push(
      `dispatch #${input.ordinal} ` +
        `(${sidecar?.agentType ?? stringField(input.toolInput, "subagent_type") ?? "?"}) left no ` +
        `readable record beside the run's own, so its interior is not in this trace`,
    );
  }

  const stamps = entries.map((entry) => stringField(entry, "timestamp")).filter(isString);
  const lastEntryAt = stamps.slice().sort().at(-1);
  const agentId = input.record?.agentId ?? stringField(outcome, "agentId");
  const continues = entries.filter(
    (entry) =>
      stringField(entry, "type") === "user" &&
      stringField(objectField(entry, "origin"), "kind") === "coordinator",
  ).length;
  // Every notification naming this agent but the dispatch's own: a background dispatch's finish
  // names the `Agent` call, and that is its first return rather than a continue's.
  const returned = [...(agentId === undefined ? [] : (input.notifiedByAgent.get(agentId) ?? []))];
  const continuesReturned = returned.filter((id) => id !== input.toolUseId).length;
  const agentType =
    sidecar?.agentType ??
    stringField(input.toolInput, "subagent_type") ??
    stringField(outcome, "agentType") ??
    "unknown-agent";
  const reported =
    input.result === undefined || background ? lastSaid : input.result.block["content"];
  // An in-session review's report carries the review's own text as its body, so only its header
  // is kept, for the trace's excerpt and a note's reading alike (ADR-0018).
  const header =
    bareAgentName(agentType) === "code-reviewer" ? inSessionReviewHeader(reported) : undefined;
  return {
    ordinal: input.ordinal,
    agentType,
    description:
      sidecar?.description ??
      stringField(input.toolInput, "description") ??
      stringField(outcome, "description") ??
      "",
    toolUseId: input.toolUseId,
    agentId,
    recordPath: input.record?.file.path,
    startedAt: input.at ?? stamps[0],
    endedAt: endedAt ?? lastEntryAt,
    // A continued dispatch's time is its working time — the first attempt plus every continue's own
    // span — so it covers the same work its tokens always did (observer-debrief-defects ticket 08;
    // the spec's *The replaced note*). The host's `totalDurationMs` is the FIRST attempt's alone and
    // would name the put-back's minutes nowhere.
    //
    // **Never the span to the record's last entry.** That was the spec's first wording, and the
    // ticket 03 judged replay's build record showed what it costs: a change-request-creator that
    // worked 3m24s, sat idle 1h37m until the human was done, then was put back for 54s, read
    // 1h41m — the slow stage named was the idle one, which is what user story 3 exists to stop.
    //
    // **Only a continued one.** Taken for every dispatch, the record's end differs from the host's
    // own figure by a second on dispatches that were never continued — measured across the eight
    // put-back-free deliveries on this machine, five of them moved — and a run with no put-back has
    // to replay byte for byte as it did.
    durationMs:
      continues > 0
        ? workingTime(entries, input.at ?? stamps[0], reportedDuration)
        : (reportedDuration ?? elapsed(input.at ?? stamps[0], endedAt ?? lastEntryAt)),
    status: background
      ? (statusOfNotification(input.notification) ??
        "launched in the background, with no completion recorded in this record")
      : stringField(outcome, "status"),
    // A background dispatch's own tool result says nothing about the work, so its finish is the
    // notification and never the result (run-observation ticket 06).
    finished: background ? input.notification !== undefined : input.result !== undefined,
    refusedBy: stringField(input.result?.entry, "toolDenialKind"),
    model: stringField(outcome, "resolvedModel"),
    background,
    toolCalls: numberField(outcome, "totalToolUseCount"),
    entryCount: entries.length,
    tokens: totalTokens(usages.values()),
    spend: pricingOf(usages.values()),
    // Capped ONCE, here. Capping the closing line's excerpt again would cut an already-cut string
    // and report a second elision on top of the first — a figure about the trace rather than about
    // the run.
    //
    // A BACKGROUND dispatch's tool result is the host's own launch notice and not a report at all,
    // so its report is read off its record like a dispatch that never returned one.
    report:
      header !== undefined
        ? excerpt(header, input.cap, input.elision)
        : input.result === undefined || background
          ? lastProseIn(lines)
          : excerpt(input.result.block["content"], input.cap, input.elision),
    // Uncapped, and NOT counted as an elision: nothing was taken off it, and a figure about this
    // field would be a figure about a note's reading rather than about the trace. A dispatch with no
    // result of its own hands over the last thing it said, kept whole as the loop above went past it
    // — never `lastProseIn`, which reads back the trace's cut of that same text and would hand a
    // note a report with an elision marker inside it while telling the note it was whole
    // (run-observation ticket 06).
    reportInFull:
      header ??
      (input.result === undefined || background
        ? lastSaid
        : collapse(input.result.block["content"])),
    lines,
    continues,
    continuesReturned,
    lastEntryAt,
  };
}

/**
 * The four header lines of a `code-reviewer` report, as `plugin/agents/code-reviewer.md` lists
 * them, each with the only shape of value it may carry — so a match can hold an id or a word and
 * never a sentence of the body after it, whether the report arrives with its newlines or collapsed
 * to one line as a dispatch's last words are. The markdown a model may wrap a key in is tolerated.
 */
const REVIEW_HEADER: readonly (readonly [string, RegExp])[] = [
  ["route", /(?:^|\s)[`*_]*route[`*_]*:[\s`*_]*([\w-]+)/i],
  ["review_id", /(?:^|\s)[`*_]*review_id[`*_]*:[\s`*_]*([\w.:-]+)/i],
  [
    "status",
    /(?:^|\s)[`*_]*status[`*_]*:[\s`*_]*(completed|failed|cancelled|unknown id|not started)\b/i,
  ],
  ["refused ids", /(?:^|\s)[`*_]*refused ids[`*_]*:[\s`*_]*([\w.:-]+(?:,\s*[\w.:-]+)*)/i],
];

/**
 * The header of an **in-session review**'s report and nothing else, or `undefined` where the report
 * is not one (rounds-run-in-session review; the spec's § The observer and ADR-0018).
 *
 * **The body is the review itself.** A `completed` in-session round's report carries the review's
 * text verbatim, which is prose about somebody else's change request and every finding in it, so
 * neither the trace's excerpt of the report nor a **dispatch note**'s reading of it may hold it.
 * The header — route, review id, status, refused ids — is the plugin's own account of how the
 * round ran, and `./run-facts.ts` reads a round's route and status off it. A line in place of the
 * body says it was withheld, so a note does not read a report it never saw as one that left its
 * findings out.
 *
 * **A delegated round's report is left whole**, as it always was, and a run of delegated rounds
 * replays byte for byte as it did.
 */
function inSessionReviewHeader(reported: unknown): string | undefined {
  const text =
    typeof reported === "string"
      ? reported
      : (asArray(reported) ?? [])
          .map((block) => stringField(asObject(block), "text") ?? "")
          .join("\n");
  const header = REVIEW_HEADER.flatMap(([key, pattern]) => {
    const value = pattern.exec(text)?.[1];
    return value === undefined ? [] : [`${key}: ${value}`];
  });
  if (header[0]?.toLowerCase() !== "route: in-session") return undefined;
  return (
    `${header.join("\n")}\n` +
    `(the report's body — the review's own text — is withheld from the observation: ADR-0018)`
  );
}

/**
 * A continued dispatch's working time: its first attempt, then each continue from the
 * `coordinator` entry that opens it to the last entry before the next (observer-debrief-defects
 * ticket 08).
 *
 * The gaps between attempts are left out, since the agent did nothing in them. The first attempt
 * takes the host's own `totalDurationMs` where the result carries one. That is the figure an
 * uncontinued dispatch reports, so the put-back's minutes are added to it rather than to a second
 * measure of the same attempt.
 */
function workingTime(
  entries: readonly JsonObject[],
  startedAt: string | undefined,
  firstAttempt: number | undefined,
): number | undefined {
  const spans: { from: string | undefined; to: string | undefined }[] = [
    { from: startedAt, to: undefined },
  ];
  for (const entry of entries) {
    const at = stringField(entry, "timestamp");
    const opensContinue =
      stringField(entry, "type") === "user" &&
      stringField(objectField(entry, "origin"), "kind") === "coordinator";
    if (opensContinue) spans.push({ from: at, to: at });
    else if (at !== undefined) spans[spans.length - 1]!.to = at;
  }
  let total = 0;
  for (const [index, span] of spans.entries()) {
    const ms = index === 0 && firstAttempt !== undefined ? firstAttempt : elapsed(span.from, span.to);
    if (ms === undefined) return undefined;
    total += ms;
  }
  return total;
}

/**
 * What the dispatched agent last said, for a dispatch whose result is not in the record.
 *
 * A dispatch launched in the background reports through a notification carrying no text, and a run
 * that stopped mid-stage has no result at all — but the agent's own record still ends with whatever
 * it had got to, and that is the closest thing to a **report** there is.
 */
function lastProseIn(lines: readonly TraceLine[]): string {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (line?.kind === "say" && line.excerpt !== "") return line.excerpt;
  }
  return "";
}

function statusOfNotification(notification: JsonObject | undefined): string | undefined {
  const content = stringField(notification, "content");
  const status = content === undefined ? null : /<status>([^<]*)<\/status>/.exec(content);
  return status?.[1];
}

function dispatchEndLine(dispatch: TraceDispatch): TraceLine | undefined {
  if (dispatch.status === undefined && dispatch.endedAt === undefined) {
    // A dispatch with no outcome at all: the run stopped while it was still going, or was killed.
    // The absence is the fact, and it is said rather than left as a slice that simply stops.
    return {
      at: undefined,
      kind: "dispatched",
      label: `#${dispatch.ordinal} ${dispatch.agentType}`,
      detail: "no outcome in the record — the run stopped before this dispatch reported",
      excerpt: "",
      dispatch: undefined,
    };
  }
  return {
    at: dispatch.endedAt,
    kind: "dispatched",
    label: `#${dispatch.ordinal} ${dispatch.agentType}`,
    detail: [
      // A refused dispatch and one still going both carry no status, and they are different facts
      // about the run: the first is the orchestrator asking for something the human would not
      // allow, the second is the stage a run died inside (run-observation ticket 06).
      dispatch.refusedBy !== undefined
        ? `refused by the human (${dispatch.refusedBy})`
        : dispatch.finished
          ? (dispatch.status ?? "no status")
          : `${dispatch.status ?? "no status"} — not finished when this was read`,
      `after ${formatDuration(dispatch.durationMs)}`,
      dispatch.model ?? "",
      dispatch.toolCalls === undefined ? "" : `${dispatch.toolCalls} tool calls`,
      tokenDetail(dispatch.tokens),
    ]
      .filter((it) => it !== "")
      .join(" · "),
    // A dispatch's **report** is the only thing it returns, so it is the one excerpt on the line
    // that closes a slice.
    excerpt: dispatch.report,
    dispatch: undefined,
  };
}

/* ────────────────────────────────────── formatting ────────────────────────────────────── */

function modelLabel(entry: JsonObject): string {
  const message = objectField(entry, "message");
  const model = stringField(message, "model") ?? "";
  const effort = stringField(entry, "effort");
  return effort === undefined ? model : `${model}/${effort}`;
}

/**
 * What goes on an assistant line where its API request's tokens do: a reporter over one record.
 *
 * **A turn's figures are stated ONCE, on the first line of the request that produced them, and the
 * request's other lines carry its id alone.** The usage written on an entry is not what is
 * rendered: one request writes several entries repeating the same usage and only the entry carrying
 * the request's `stop_reason` carries its full `output_tokens`, so a per-entry figure is wrong on
 * every line and more than doubles when summed. `requestUsage` in `./records.ts` resolves the
 * request's own figures, and this puts them where a reader can attribute them to a turn.
 *
 * Deterministic: which line is a request's first depends on the order of the record and on nothing
 * else.
 */
function usageReporter(entries: readonly JsonObject[]): (entry: JsonObject) => string {
  const usages = requestUsage(entries);
  // A turn's number, so the lines of one request can be read as one turn without repeating a
  // thirty-character request id on every one of them. The id is stated once, on the turn's first
  // line, where a maintainer can still find it in the record.
  const turns = new Map<string, number>();
  const reported = new Set<string>();
  return (entry) => {
    const requestId =
      stringField(entry, "requestId") ?? stringField(objectField(entry, "message"), "id");
    if (requestId === undefined) return "";
    const turn = turns.get(requestId) ?? turns.size + 1;
    turns.set(requestId, turn);
    const usage = usages.get(requestId);
    if (usage === undefined || reported.has(requestId)) return `turn ${turn}`;
    reported.add(requestId);
    return (
      `turn ${turn} ${requestId} · in ${usage.inputTokens} out ${usage.outputTokens} ` +
      `cache-write ${usage.cacheWriteTokens} cache-read ${usage.cacheReadTokens}`
    );
  };
}

export function tokenDetail(tokens: TokenTotals): string {
  if (tokens.requests === 0) return "";
  return (
    `${tokens.requests} req · in ${tokens.inputTokens} out ${tokens.outputTokens} ` +
    `cache-write ${tokens.cacheWriteTokens} cache-read ${tokens.cacheReadTokens}`
  );
}

export function elapsed(from: string | undefined, to: string | undefined): number | undefined {
  if (from === undefined || to === undefined) return undefined;
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return undefined;
  return end - start;
}

export function formatDuration(ms: number | undefined): string {
  if (ms === undefined) return "an unknown time";
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m${String(seconds % 60).padStart(2, "0")}s`;
  return `${seconds}s`;
}
