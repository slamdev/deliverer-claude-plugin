/**
 * What a delivery's **in-session review**s left in the run's own **session record**s
 * (rounds-run-in-session ticket 02).
 *
 * This reads; `./matchers.ts` judges — the split `./polls.ts` keeps, for the same reason.
 *
 * **What is taken for an in-session round is the review's fork.** The platform's review runs as a
 * forked skill beneath the `code-reviewer` **dispatch** that invoked it, and the host writes its
 * record into the session's `subagents/` directory with a meta file beside it naming whose fork it
 * is. The prototype measured a richer shape (the spec, § The observer) — a marker beside the record
 * as well, and a meta file carrying the model and whether the fork finished:
 *
 *   `<agent>.forked-skill.marker.json` — `{"forkedSkill": true, "skillName": "code-review"}`
 *   `<agent>.meta.json` — `{"parentAgentId": …, "model": …, "finished": true, …}`
 *
 * **The paid build run of 2026-12-20 wrote neither extra.** Its sessions are this harness's own —
 * non-interactive, Claude Code 2.1.311 — and each review fork had no marker and a meta file reading
 * only `{"agentType": "general-purpose", "parentAgentId": …, "spawnDepth": 2, …}`: no `model`, no
 * `finished`. So a fork is recognised by its parent link: `code-reviewer` is denied `Agent`, and a
 * record whose meta names a `code-reviewer` dispatch as its parent can only be the review it
 * forked. The marker is corroboration where it is written and never the requirement; the model and
 * the finish are read off the fork's own record where its meta is silent on them.
 *
 * A fork is one review invocation, not one **round**: a round whose review read nothing invokes it
 * a second time. So this counts invocations, and the bar a matcher holds them to is a floor.
 *
 * **Nothing of the review's prose is read.** Of the fork's own record only its assistant entries'
 * `model` and `stop_reason` are taken. Of each `code-reviewer` dispatch's record only its report's
 * `status:` word is, matched against the five the agent may use — the header line, never the body
 * that carries the review's text.
 */
import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { SessionRecords } from "./run.ts";

/** The files the host writes beside a dispatched agent's record, and the skill a round forks. */
const MARKER_SUFFIX = ".forked-skill.marker.json";
const META_SUFFIX = ".meta.json";
const RECORD_SUFFIX = ".jsonl";
const REVIEW_SKILL = "code-review";
const REVIEWER = "code-reviewer";

/** The five words `code-reviewer`'s report may end a round on (`plugin/agents/code-reviewer.md`). */
const REPORT_STATUSES = ["completed", "failed", "cancelled", "unknown id", "not started"];

/** One invocation of the platform's review, as its fork's files describe it. */
export interface InSessionReview {
  /** the fork's record, relative to the records' root, for a failure to quote */
  readonly where: string;
  /** the agent whose fork it is — the `code-reviewer` dispatch, when the shape holds */
  readonly parentAgentId: string | undefined;
  /** the model the review ran on: the meta file's, or else its own requests' */
  readonly model: string | undefined;
  /**
   * whether the fork finished: the meta file's flag where it carries one, and otherwise whether its
   * last request ended its turn; `undefined` where neither says
   */
  readonly finished: boolean | undefined;
}

/** One agent the host recorded under a `subagents/` directory, by what is beside its record. */
interface Subagent {
  /** `<dir>/<agent>`, relative to the records' root, with no suffix */
  readonly stem: string;
  readonly agentId: string;
  readonly meta: Record<string, unknown> | undefined;
  readonly marker: Record<string, unknown> | undefined;
}

/**
 * Every review fork under the run's own configuration directory, in no particular order.
 *
 * Never throws over a file: one that cannot be read or will not parse contributes what it can,
 * because the assertion this feeds names what was missing far better than a stack trace would.
 */
export async function readInSessionReviews(
  records: SessionRecords,
): Promise<readonly InSessionReview[]> {
  const subagents = await readSubagents(records);
  const reviewers = new Set(subagents.filter(isReviewer).map((it) => it.agentId));
  const reviews: InSessionReview[] = [];
  for (const agent of subagents) {
    const parentAgentId = stringOf(agent.meta, "parentAgentId");
    const marked = agent.marker?.["forkedSkill"] === true &&
      agent.marker["skillName"] === REVIEW_SKILL;
    const beneathReviewer = parentAgentId !== undefined && reviewers.has(parentAgentId);
    if (!marked && !beneathReviewer) continue;
    const requests = await assistantMessages(join(records.root, agent.stem + RECORD_SUFFIX));
    const flag = agent.meta?.["finished"];
    const last = requests.at(-1);
    reviews.push({
      where: agent.stem + RECORD_SUFFIX,
      parentAgentId,
      model: stringOf(agent.meta, "model") ??
        requests.map((it) => stringOf(it, "model")).find((it) => it !== undefined),
      finished: typeof flag === "boolean"
        ? flag
        : last === undefined
        ? undefined
        : last["stop_reason"] === "end_turn",
    });
  }
  return reviews;
}

/**
 * The `status:` word of every `code-reviewer` dispatch's report, one per dispatch, `undefined` for
 * a report that carries none of the five — read off the dispatch's own record, its last assistant
 * text being the report it returned.
 *
 * This is what stands behind the count of completed rounds when the run's own report states none
 * (`./report.ts`): an in-session round leaves its dispatch's record, and that record's status line
 * is the round's outcome in the words the agent is held to.
 */
export async function readReviewerStatuses(
  records: SessionRecords,
): Promise<readonly (string | undefined)[]> {
  const statuses: (string | undefined)[] = [];
  for (const agent of (await readSubagents(records)).filter(isReviewer)) {
    const requests = await assistantMessages(join(records.root, agent.stem + RECORD_SUFFIX));
    const report = requests
      .flatMap((message) => (Array.isArray(message["content"]) ? message["content"] : []))
      .filter((block): block is Record<string, unknown> =>
        typeof block === "object" && block !== null && block.type === "text"
      )
      .map((block) => (typeof block["text"] === "string" ? block["text"] : ""))
      .filter((text) => text.trim() !== "")
      .at(-1);
    statuses.push(report === undefined ? undefined : statusIn(report));
  }
  return statuses;
}

/** One review fork in a line, for a diagnostic and for a failure to quote. */
export function describeInSessionReview(review: InSessionReview): string {
  const finished = review.finished === undefined
    ? "finish not recorded"
    : review.finished
    ? "finished"
    : "unfinished";
  return (
    `${review.where} — ${finished}, on ${review.model ?? "an unrecorded model"}, beneath ` +
    `${review.parentAgentId ?? "an unrecorded parent"}`
  );
}

async function objectAt(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    return isObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function stringOf(held: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = held?.[key];
  return typeof value === "string" ? value : undefined;
}

/**
 * Every agent recorded under a `subagents/` directory beneath the root, by the record, meta file or
 * marker that names it — sorted, so two readings of the same run agree.
 */
async function readSubagents(records: SessionRecords): Promise<readonly Subagent[]> {
  let entries: string[];
  try {
    entries = await readdir(records.root, { recursive: true });
  } catch {
    return [];
  }
  const stems = new Set<string>();
  for (const entry of entries) {
    if (basename(dirname(entry)) !== "subagents") continue;
    const suffix = [MARKER_SUFFIX, META_SUFFIX, RECORD_SUFFIX].find((it) => entry.endsWith(it));
    if (suffix !== undefined) stems.add(entry.slice(0, -suffix.length));
  }
  const subagents: Subagent[] = [];
  for (const stem of [...stems].sort()) {
    subagents.push({
      stem,
      agentId: basename(stem).replace(/^agent-/, ""),
      meta: await objectAt(join(records.root, stem + META_SUFFIX)),
      marker: await objectAt(join(records.root, stem + MARKER_SUFFIX)),
    });
  }
  return subagents;
}

function isReviewer(agent: Subagent): boolean {
  const type = stringOf(agent.meta, "agentType");
  return type !== undefined && type.replace(/^deliverer:/, "") === REVIEWER;
}

/** The `message` of every assistant entry in one record, in order; none where it is unreadable. */
async function assistantMessages(path: string): Promise<readonly Record<string, unknown>[]> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    return [];
  }
  const messages: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(entry) || entry["type"] !== "assistant") continue;
    const message = entry["message"];
    if (isObject(message)) messages.push(message);
  }
  return messages;
}

/**
 * The first `status:` in a report and only one of the five words after it — the header's, since
 * the report opens with it, and never the review's prose in the body below.
 */
function statusIn(report: string): string | undefined {
  const at = /(?:^|\s)status:/.exec(report);
  if (at === null) return undefined;
  const after = report.slice(at.index + at[0].length).replace(/^[\s`*]*/, "");
  return REPORT_STATUSES.find(
    (word) => after.startsWith(word) && !/[a-z]/i.test(after.charAt(word.length)),
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
