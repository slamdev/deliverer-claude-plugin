/**
 * The host's own session records, read as a CLAIM and never as a contract (run-observation ticket
 * 02; ADR-0017 accepts the cost of resting on a format the host owns).
 *
 * Nothing in a **run** is instrumented for observation, so this is the whole of the input: the
 * record the host writes for the session, and the one it writes beside it for every agent that
 * session **dispatch**ed. Everything here therefore reaches into `unknown` through the accessors at
 * the top rather than through an interface, and every field it wants is optional at the type level.
 * A field the records stop carrying costs an entry a detail; it may never cost the **trace**.
 *
 * Measured against Claude Code 2.1.241, on eight deliverer runs under
 * `~/.claude/projects/-root-workspace-preview-env-foundation/`. What was checked, and what each
 * criterion of ticket 02 it answers:
 *
 *  - **Attribution is two fields on assistant entries**, `attributionPlugin` and `attributionSkill`
 *    (`deliverer:refine` / `deliverer:build`). Nothing else identifies a run, and nothing has to:
 *    the plugin marks no record of its own.
 *  - **A mention is not attribution.** Eight other sessions in that same directory match the word
 *    `deliverer` while carrying neither field — seven because the host listed the agent types the
 *    install added (an `agent_listing_delta` attachment naming `deliverer:spec-writer` and the
 *    rest), and one because a human was asking about the plugin. That last one had CALLED the
 *    plugin's own tools, so it carries `attributionMcpServer: "plugin:deliverer:tools"` — which is
 *    exactly why `attributionOf` refuses to look at the MCP fields. Matching on them identifies a
 *    human's session about the plugin as a run of it.
 *  - **Tokens are per API request, never per entry.** One request writes several assistant entries
 *    repeating the same usage, and only the entry carrying the request's `stop_reason` carries its
 *    full `output_tokens`. One delivery's main record holds 169 assistant entries against 79
 *    request ids, so counting entries inflates every figure by more than double — and every figure
 *    a **debrief** carries downstream rests on this one. `e2e-tests/README.md` § The four things
 *    that make the arithmetic wrong settled the rule this implements; nothing in that package
 *    ships, so the rule is re-implemented here rather than imported.
 *  - **Each dispatch names itself.** Beside `agent-<id>.jsonl` sits `agent-<id>.meta.json` carrying
 *    `agentType`, `description` and the `toolUseId` of the `Agent` call that started it. Checked
 *    across three runs: 15, 13 and 4 dispatches, every sidecar matching a call and every call a
 *    sidecar. So the agent a dispatch ran is READ rather than inferred from its prompt.
 */
import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

/* ────────────────────────────── reaching into unknown JSON ────────────────────────────── */

export type JsonObject = Record<string, unknown>;

export function asObject(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

export function asArray(value: unknown): readonly unknown[] | undefined {
  return Array.isArray(value) ? (value as readonly unknown[]) : undefined;
}

export function field(object: JsonObject | undefined, key: string): unknown {
  return object === undefined ? undefined : object[key];
}

export function stringField(object: JsonObject | undefined, key: string): string | undefined {
  const value = field(object, key);
  return typeof value === "string" ? value : undefined;
}

export function numberField(object: JsonObject | undefined, key: string): number | undefined {
  const value = field(object, key);
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function objectField(object: JsonObject | undefined, key: string): JsonObject | undefined {
  return asObject(field(object, key));
}

export function arrayField(object: JsonObject | undefined, key: string): readonly unknown[] {
  return asArray(field(object, key)) ?? [];
}

/* ─────────────────────────────────── reading one record ─────────────────────────────────── */

/**
 * One record file, and what could not be read of it.
 *
 * A line that is not JSON is COUNTED and skipped, never thrown on: a record the host is still
 * writing ends in a partial line, and a truncated or malformed one is the case ticket 02 requires a
 * trace for rather than a crash. `unreadable` is set only when the file could not be opened at all,
 * and then `entries` is empty — the caller decides whether that is a refusal (the main record) or a
 * loss the trace records and carries on from (a dispatch's).
 */
export interface RecordFile {
  readonly path: string;
  readonly entries: readonly JsonObject[];
  /** 1-based line numbers that were not JSON — a truncated tail, or a line still being written */
  readonly unreadableLines: readonly number[];
  /** why the file could not be opened at all; `entries` is empty when this is set */
  readonly unreadable: string | undefined;
  /**
   * The 1-based line the file ENDS inside — no newline after it, and not JSON — or `undefined`
   * (observer-debrief-defects ticket 06). It is one of `unreadableLines` and is told apart from the
   * rest because it is a different claim: every other unreadable line is a loss in the middle of a
   * record that carries on, and this one is where the reading stopped. The host ends every entry
   * with a newline, so an intact record never has one.
   */
  readonly cutAt?: number;
}

export async function readRecordFile(path: string): Promise<RecordFile> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    return {
      path,
      entries: [],
      unreadableLines: [],
      unreadable: error instanceof Error ? error.message : String(error),
    };
  }
  let cutAt: number | undefined;
  const entries: JsonObject[] = [];
  const unreadableLines: number[] = [];
  const lines = text.split("\n");
  for (const [index, line] of lines.entries()) {
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      unreadableLines.push(index + 1);
      if (index === lines.length - 1) cutAt = index + 1;
      continue;
    }
    const entry = asObject(parsed);
    if (entry === undefined) unreadableLines.push(index + 1);
    else entries.push(entry);
  }
  return { path, entries, unreadableLines, unreadable: undefined, cutAt };
}

/* ───────────────────────────────────── identifying a run ───────────────────────────────────── */

/** The plugin's own name, as `plugin/.claude-plugin/plugin.json` declares it. */
export const PLUGIN_NAME = "deliverer";

/** An agent type with this plugin's `deliverer:` prefix taken off, and any other left as it is. */
export function bareAgentName(agentType: string): string {
  const prefix = `${PLUGIN_NAME}:`;
  return agentType.startsWith(prefix) ? agentType.slice(prefix.length) : agentType;
}

/** The two skills a **run** can be. Recorded verbatim; a third would be reported, not refused. */
export const RUN_SKILLS = ["deliverer:refine", "deliverer:build"] as const;

/**
 * Which of the plugin's skills produced entries in this record, in first-seen order.
 *
 * Empty means this record holds no run — a mention of the plugin, or nothing to do with it. Both
 * fields are required together and `attributionSkill` must be the plugin's own namespace: a session
 * that ran another plugin's skill beside a deliverer one carries both, entry by entry, and is a run
 * (one refinement on disk carried `mattpocock-skills:grilling` alongside `deliverer:refine`).
 *
 * **A `Skill` call is not attribution, and this is not widened to take one**
 * (the-observation-reports-the-whole-run ticket 02). `./run-facts.ts` counts a `Skill` call the run
 * made as one of the run's own signals, and that decides where a run already found STOPS — never
 * whether a session holds one. The two questions are answered in two places on purpose: a session
 * that invoked some skill of its own, and one whose entries another plugin's skill is attributed
 * to, are both nothing to do with this plugin, so letting either answer HERE would write a debrief
 * beside every session on the machine that ever used a skill.
 */
export function attributionOf(entries: readonly JsonObject[]): readonly string[] {
  const skills: string[] = [];
  for (const entry of entries) {
    if (stringField(entry, "attributionPlugin") !== PLUGIN_NAME) continue;
    const skill = stringField(entry, "attributionSkill");
    if (skill === undefined || !skill.startsWith(`${PLUGIN_NAME}:`)) continue;
    if (!skills.includes(skill)) skills.push(skill);
  }
  return skills;
}

/* ───────────────────────────────── tokens, per API request ───────────────────────────────── */

/** What one API request cost, taken from the one entry of that request that carries the total. */
export interface RequestUsage {
  readonly requestId: string;
  readonly model: string | undefined;
  readonly effort: string | undefined;
  /**
   * The id the provider gave this request's message, for its PREFIX alone
   * (the-observation-reports-the-whole-run ticket 06; D13).
   *
   * A record's only vendor signal: `msg_bdrk_*` is Amazon Bedrock's shape and `msg_*` the
   * first-party one, and a run priced at first-party rates has to be able to say which of the two it
   * was. `./rates.ts` reads the prefix and nothing else of it.
   */
  readonly messageId: string | undefined;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheWriteTokens: number;
  /**
   * The same writes split by the TTL they were written at, which is what prices them (ticket 06;
   * D14).
   *
   * A write costs 1.25× input at the five-minute TTL and 2× at the one-hour one, so the flat total
   * above cannot price one: `cacheWriteTokens` is what every figure ABOUT tokens reports and these
   * two are what the arithmetic uses. A record carrying no split at all puts its whole total in the
   * five-minute half — that is the host's own default TTL and what every write in the run this was
   * measured against used — so the sum of the two is always the flat total and never more.
   */
  readonly cacheWrite5mTokens: number;
  readonly cacheWrite1hTokens: number;
  readonly cacheReadTokens: number;
}

export interface TokenTotals {
  readonly requests: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheWriteTokens: number;
  readonly cacheReadTokens: number;
}

export const NO_TOKENS: TokenTotals = {
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
};

/**
 * One usage record per API request, keyed by `requestId`, in the order the requests first appear.
 *
 * **Grouping is the whole point.** A response carrying a text block and two tool calls is written
 * as three assistant entries, all with the same `requestId` and the same request-level usage, and
 * only the last of them carries the request's full `output_tokens`. Keeping the entry with the
 * highest `output_tokens` is what `e2e-tests/README.md` reconciled against the tools server's own
 * SDK-reported figure, to the token — so it is the rule here too.
 *
 * `message.id` is the fallback key, because an entry with no `requestId` still belongs to exactly
 * one request and dropping it would under-count instead of over-counting.
 */
export function requestUsage(entries: readonly JsonObject[]): Map<string, RequestUsage> {
  const byRequest = new Map<string, RequestUsage>();
  for (const entry of entries) {
    if (stringField(entry, "type") !== "assistant") continue;
    const message = objectField(entry, "message");
    const usage = objectField(message, "usage");
    if (usage === undefined) continue;
    const requestId = stringField(entry, "requestId") ?? stringField(message, "id");
    if (requestId === undefined) continue;
    const cacheCreation = objectField(usage, "cache_creation");
    // `cache_creation` splits the write by lifetime; the flat field is the same total and is what a
    // record without the split carries. Their SUM is never taken — that would double it. Read once
    // here, because the split is now what prices the writes and the total is what reports them
    // (the-observation-reports-the-whole-run ticket 06; D14).
    const split = cacheCreation !== undefined;
    const flatWrite = numberField(usage, "cache_creation_input_tokens") ?? 0;
    const write5m = split
      ? (numberField(cacheCreation, "ephemeral_5m_input_tokens") ?? 0)
      : flatWrite;
    const write1h = split ? (numberField(cacheCreation, "ephemeral_1h_input_tokens") ?? 0) : 0;
    const candidate: RequestUsage = {
      requestId,
      model: stringField(message, "model"),
      effort: stringField(entry, "effort"),
      messageId: stringField(message, "id"),
      inputTokens: numberField(usage, "input_tokens") ?? 0,
      outputTokens: numberField(usage, "output_tokens") ?? 0,
      cacheWriteTokens: write5m + write1h,
      cacheWrite5mTokens: write5m,
      cacheWrite1hTokens: write1h,
      cacheReadTokens: numberField(usage, "cache_read_input_tokens") ?? 0,
    };
    const held = byRequest.get(requestId);
    if (held === undefined || candidate.outputTokens > held.outputTokens) {
      byRequest.set(requestId, candidate);
    }
  }
  return byRequest;
}

export function totalTokens(usages: Iterable<RequestUsage>): TokenTotals {
  let requests = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheWriteTokens = 0;
  let cacheReadTokens = 0;
  for (const usage of usages) {
    requests += 1;
    inputTokens += usage.inputTokens;
    outputTokens += usage.outputTokens;
    cacheWriteTokens += usage.cacheWriteTokens;
    cacheReadTokens += usage.cacheReadTokens;
  }
  return { requests, inputTokens, outputTokens, cacheWriteTokens, cacheReadTokens };
}

export function addTokens(left: TokenTotals, right: TokenTotals): TokenTotals {
  return {
    requests: left.requests + right.requests,
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    cacheWriteTokens: left.cacheWriteTokens + right.cacheWriteTokens,
    cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
  };
}

/* ──────────────────────────────── the records a dispatch left ──────────────────────────────── */

/** What the sidecar beside a dispatch's record says about it. Every field is a claim. */
export interface DispatchSidecar {
  readonly agentType: string | undefined;
  readonly description: string | undefined;
  readonly toolUseId: string | undefined;
  readonly spawnDepth: number | undefined;
  /**
   * The agent this one was started beneath, where it was not the session's own dispatch — a
   * forked skill's sidecar names the dispatch that invoked it here, and carries no `toolUseId`
   * (rounds-run-in-session ticket 04).
   */
  readonly parentAgentId: string | undefined;
  /**
   * the model the host says the agent ran on — for a forked skill, its dispatch's; absent from the
   * review fork's sidecar in non-interactive sessions, where `./trace.ts` reads its requests'
   */
  readonly model: string | undefined;
  /**
   * whether the host says the agent finished; `undefined` where the sidecar does not say, which a
   * review fork in a non-interactive session never does (the paid build run of 2026-12-20)
   */
  readonly finished: boolean | undefined;
}

export interface DispatchRecord {
  /** the host's own id for the dispatched agent, off the file name */
  readonly agentId: string;
  readonly sidecar: DispatchSidecar | undefined;
  /**
   * The skill that left this record as a **forked skill**, where the host marked it one, and
   * `undefined` for every record a dispatch left (rounds-run-in-session ticket 04).
   *
   * A skill that runs forked — the platform's `code-review` is one — writes its own record into
   * the same `subagents/` directory as the dispatches, with a `<agent>.forked-skill.marker.json`
   * beside it reading `{"forkedSkill": true, "skillName": …}`. Nothing in the run's own record
   * calls it with `Agent`, so without this it would be traced as a dispatch nothing claims. It is
   * not a dispatch: it is work done inside one, and `./trace.ts` places it under the dispatch its
   * sidecar's `parentAgentId` names. Measured on the prototype's five forked skills, Claude Code
   * 2.1.348 — a claim like every other shape here.
   *
   * **The marker is corroboration, never the requirement.** The paid build run of 2026-12-20 —
   * Claude Code 2.1.311, the harness's non-interactive SDK sessions — wrote the review's fork with
   * no marker at all, and a sidecar reading only `{"agentType": "general-purpose", "parentAgentId":
   * …, "spawnDepth": 2, "requestNonInteractive": true, …}`: no `name`, no `model`, no `finished`.
   * What it did keep is the parent link, and that is enough on its own: `code-reviewer` is denied
   * `Agent`, so a record started beneath one can only be the forked `code-review` it invokes.
   * `readDispatchRecords` names such a record `REVIEW_FORK` where no marker named it first.
   */
  readonly forkedSkill: string | undefined;
  readonly file: RecordFile;
}

/**
 * Every per-dispatch record beside a session's own, sorted by file name.
 *
 * Sorted rather than left in directory order because replaying the same records twice has to
 * produce the same trace byte for byte, and `readdir` promises no order at all.
 *
 * The layout is the host's: `<dir>/<session-id>.jsonl` with `<dir>/<session-id>/subagents/` beside
 * it. A session that dispatched nothing has no such directory, which is not a loss.
 */
export async function readDispatchRecords(recordPath: string): Promise<{
  readonly records: readonly DispatchRecord[];
  readonly losses: readonly string[];
}> {
  const sessionId = basename(recordPath).replace(/\.jsonl$/, "");
  const directory = join(dirname(recordPath), sessionId, "subagents");
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return { records: [], losses: [] };
  }
  const losses: string[] = [];
  const records: DispatchRecord[] = [];
  for (const name of names.filter((it) => it.endsWith(".jsonl")).sort()) {
    const path = join(directory, name);
    const file = await readRecordFile(path);
    if (file.unreadable !== undefined) {
      losses.push(`the dispatch record ${name} could not be read (${file.unreadable})`);
    }
    records.push({
      agentId: name.replace(/^agent-/, "").replace(/\.jsonl$/, ""),
      sidecar: await readSidecar(path.replace(/\.jsonl$/, ".meta.json"), name, losses),
      forkedSkill: await readForkedSkillMarker(
        path.replace(/\.jsonl$/, ".forked-skill.marker.json"),
      ),
      file,
    });
  }
  return { records: withReviewForks(records), losses };
}

/** The skill `code-reviewer` forks, and the only one it can: it is denied `Agent`. */
export const REVIEW_FORK = "code-review";

/**
 * Every record started beneath a `code-reviewer` dispatch named the review's fork, marker or not
 * (the paid build run of 2026-12-20; `DispatchRecord.forkedSkill` has the measurement).
 *
 * Read off the parent's own sidecar in this same directory, so the link rests on the host's
 * `parentAgentId` and the agent type it recorded for that parent — nothing the fork itself said.
 * A record a marker already named keeps that name, and a record whose parent is anything other
 * than `code-reviewer` is left exactly as read: no other agent of this plugin forks a skill, so
 * nothing else is guessed at.
 */
function withReviewForks(records: readonly DispatchRecord[]): readonly DispatchRecord[] {
  const reviewers = new Set(
    records
      .filter((it) => bareAgentName(it.sidecar?.agentType ?? "") === "code-reviewer")
      .map((it) => it.agentId),
  );
  return records.map((record) => {
    const parent = record.sidecar?.parentAgentId;
    if (record.forkedSkill !== undefined || parent === undefined || !reviewers.has(parent)) {
      return record;
    }
    return { ...record, forkedSkill: REVIEW_FORK };
  });
}

async function readSidecar(
  path: string,
  name: string,
  losses: string[],
): Promise<DispatchSidecar | undefined> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    // Not a loss worth a line on its own: the `Agent` call in the parent record names the agent
    // type too, and the trace falls back to it. Only a sidecar that EXISTS and is unreadable is
    // worth saying, because that one means the host's shape moved.
    return undefined;
  }
  let parsed: JsonObject | undefined;
  try {
    parsed = asObject(JSON.parse(text));
  } catch {
    parsed = undefined;
  }
  if (parsed === undefined) {
    losses.push(
      `the sidecar beside ${name} is not readable JSON, so its stage is read off the call`,
    );
    return undefined;
  }
  return {
    agentType: stringField(parsed, "agentType"),
    description: stringField(parsed, "description"),
    toolUseId: stringField(parsed, "toolUseId"),
    spawnDepth: numberField(parsed, "spawnDepth"),
    parentAgentId: stringField(parsed, "parentAgentId"),
    model: stringField(parsed, "model"),
    finished: typeof parsed["finished"] === "boolean" ? parsed["finished"] : undefined,
  };
}

/**
 * The skill a forked-skill marker names, or `undefined` where there is no marker, it is not
 * readable JSON, or it does not say `forkedSkill: true` with a skill name. Silent in every case: a
 * record with no marker is a dispatch's, which is what every record was before forked skills
 * existed.
 */
async function readForkedSkillMarker(path: string): Promise<string | undefined> {
  let parsed: JsonObject | undefined;
  try {
    parsed = asObject(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return undefined;
  }
  return parsed?.["forkedSkill"] === true ? stringField(parsed, "skillName") : undefined;
}
