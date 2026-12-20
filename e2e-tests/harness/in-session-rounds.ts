/**
 * What a delivery's **in-session review**s left in the run's own **session record**s
 * (rounds-run-in-session ticket 02).
 *
 * This reads; `./matchers.ts` judges — the split `./polls.ts` keeps, for the same reason.
 *
 * **What is taken for an in-session round is the review's fork.** The platform's review runs as a
 * forked skill beneath the `code-reviewer` **dispatch** that invoked it, and the host writes two
 * files beside its record in the session's `subagents/` directory: a marker saying it is a forked
 * skill and naming the skill, and a meta file saying whose fork it is, what model it ran on and
 * whether it finished. The prototype measured that shape (the spec, § The observer):
 *
 *   `<agent>.forked-skill.marker.json` — `{"forkedSkill": true, "skillName": "code-review"}`
 *   `<agent>.meta.json` — `{"parentAgentId": …, "model": …, "finished": true, …}`
 *
 * A fork is one review invocation, not one **round**: a round whose review read nothing invokes it
 * a second time. So this counts invocations, and the bar a matcher holds them to is a floor.
 *
 * **Nothing of the review's prose is read.** The fork's own record is never opened; the two small
 * files beside it say everything this needs, and the round's outcome is the run's report's to say
 * (`./report.ts`).
 */
import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { SessionRecords } from "./run.ts";

/** The two files the host writes beside a forked skill's record, and the skill a round forks. */
const MARKER_SUFFIX = ".forked-skill.marker.json";
const META_SUFFIX = ".meta.json";
const REVIEW_SKILL = "code-review";

/** One invocation of the platform's review, as the files beside its fork describe it. */
export interface InSessionReview {
  /** the marker's path, relative to the records' root, for a failure to quote */
  readonly where: string;
  /** the agent whose fork it is — the `code-reviewer` dispatch, when the shape holds */
  readonly parentAgentId: string | undefined;
  /** the model the review ran on, which is the dispatch's */
  readonly model: string | undefined;
  /** whether the host says the fork finished; `undefined` where its meta file is missing */
  readonly finished: boolean | undefined;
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
  let entries: string[];
  try {
    entries = await readdir(records.root, { recursive: true });
  } catch {
    return [];
  }
  const reviews: InSessionReview[] = [];
  for (const entry of entries.filter((name) => name.endsWith(MARKER_SUFFIX))) {
    const marker = await objectAt(join(records.root, entry));
    if (marker?.["forkedSkill"] !== true || marker["skillName"] !== REVIEW_SKILL) continue;
    const agent = basename(entry).slice(0, -MARKER_SUFFIX.length);
    const meta = await objectAt(join(records.root, dirname(entry), `${agent}${META_SUFFIX}`));
    const finished = meta?.["finished"];
    reviews.push({
      where: entry,
      parentAgentId: stringOf(meta, "parentAgentId"),
      model: stringOf(meta, "model"),
      finished: typeof finished === "boolean" ? finished : undefined,
    });
  }
  return reviews;
}

/** One review fork in a line, for a diagnostic and for a failure to quote. */
export function describeInSessionReview(review: InSessionReview): string {
  const finished =
    review.finished === undefined ? "no meta file" : review.finished ? "finished" : "unfinished";
  return (
    `${review.where} — ${finished}, on ${review.model ?? "an unrecorded model"}, beneath ` +
    `${review.parentAgentId ?? "an unrecorded parent"}`
  );
}

async function objectAt(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function stringOf(held: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = held?.[key];
  return typeof value === "string" ? value : undefined;
}
