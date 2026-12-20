/**
 * The real review backend: the platform's own code review, driven through the Agent SDK
 * (delegated-review ticket 05).
 *
 * It is the DEFAULT backend — a server nobody configured runs this one, because the alternative
 * default would be a server that replayed a script and reported a round nobody ran. It owns nothing
 * of the lifecycle: it starts one SDK query, narrows what comes back to the lifecycle's five events,
 * and stops when told to. The state machine, the store, the deadline and the tool contract all live
 * in `./lifecycle.ts` and `./review-state.ts`.
 *
 * Three things about it are decisions rather than details, and each one is load-bearing:
 *
 *  - **The prompt form is what decides what gets reviewed.**
 *    `/code-review <effort> … --comment <url>` reviews the change request rather than the local
 *    tree: a bare ref reviews the working diff and finds nothing, because the change request's
 *    commits are not in that tree. The flag asks for the findings as inline comments, and on the
 *    forge the command was written for it delivers them; on a forge it was not written for, it was
 *    measured to post nothing and say so. So the prompt carries a posting instruction after the URL
 *    as well as the flag — see `POSTING_INSTRUCTION` below.
 *  - **No structured output format.** Measured across three identical prototype runs, setting one
 *    cost roughly 1.7× the money and 1.9× the time to return ZERO findings while still reporting
 *    success — a silent failure with nothing to detect it by. There is also nothing to parse for:
 *    nothing downstream consumes structured findings and the prose is the deliverable — a finding
 *    the reviewer posted is on the change request already, and one it did not post exists only in
 *    that prose. So there is no findings parser here, no two-turn extraction and no findings-tool
 *    shim, and there must not be one added.
 *
 *    The result message's own **usage metadata** — the token counters, the durations, the model
 *    that served the round — is read, and is not that. It says what the run COST and never what it
 *    found, so no judgment is extracted and no structure of the review's is consumed. It is read
 *    because nothing upstream can see it otherwise: the parent accounting sees the poller that
 *    waited, which on one measured epic was $0.50 against the $8.61 the review behind it spent.
 *  - **No denied-tool list and no pre-tool guard.** The inner agent runs with permission prompting
 *    bypassed: no `disallowedTools`, no `canUseTool`, and no hook that DENIES anything. The failure
 *    mode is that a review can write, delete or push inside the delivery repository and nothing
 *    here would stop it. That absence is deliberate; do not "harden" it here without recording the
 *    decision somewhere a reader can find.
 *
 *    One `PreToolUse` hook IS installed, and it is an OBSERVER: it returns `{}` for every tool
 *    every time, so it changes nothing about what the inner agent may do, and the accepted risk
 *    above is exactly as it was. It is here because it is the only real-time signal this seam has.
 *    Measured on one review: the hook fired at 3.6 s, 8.2 s, 11.9 s and 20.4 s while the message
 *    iterable stayed silent until 27.3 s — when `system/init`, the assistant text and the result
 *    all arrived within 2 ms of each other. Without it `code_review_status` reports `preparing` with
 *    `events: 1` for a whole 170-second review, and a poller cannot tell a review that is working
 *    from one that is wedged; both shipped `code-reviewer` runs answered that by inventing
 *    exponential backoff, and one noticed its round ~70 s late. The alternatives were measured
 *    first and are not alternatives: `includePartialMessages: true` yields NOTHING (zero
 *    `stream_event` messages, same one-batch arrival), and the child writes no stderr at all.
 *
 * Effort, model and the inner agent's environment come from the server's startup configuration
 * (`./config.ts`), never from a caller: no `code-reviewer` agent can quietly review at a different
 * depth, on a different model, or as a different identity than the owner configured. The model is
 * passed VERBATIM and unchecked — an alias resolves against whatever provider the environment file
 * selects, which is why one is portable where a pinned id is not — and an EMPTY model means take
 * that environment's own default instead.
 *
 * The shipped default is the bare `opus` alias, because the in-session route takes an alias only
 * (ADR-0020). `opus[1m]` — that alias with the one-million-context suffix on it — stays available
 * on this route, and it is what lets a delegated round load an epic-sized diff at all. The SUFFIX
 * carries no portability claim of its own — it was measured on one provider, accepted on the opus
 * and sonnet aliases and refused outright on haiku — so an owner sets it only where the provider
 * and account offer that window. Nothing here checks it or strips it: a bare alias meeting a large
 * diff surfaces as a failed round naming the option, which is why the `prompt_too_long` branch
 * below carries that pointer.
 *
 * **How the review is authenticated.** Nothing here reads, forwards or names a credential. The
 * plugin's `code_review_claude_env_file` option names a `.env` file — optional, but this route
 * refuses to start without one — `./config.ts` parses it, and its variables are layered over this
 * process's own environment for the SDK subprocess. That is the whole mechanism. The alternative it
 * replaced — copying a fixed set of `CLAUDE_CODE_OAUTH_TOKEN` / `ANTHROPIC_*` variables through the
 * MCP configuration — made the plugin quietly single-provider and gave an owner authenticated any
 * other way no way in.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ReviewBackend, ReviewRequest, ReviewRun } from "./backend.ts";
import {
  failureReason,
  type FailureCode,
  type ReviewEvent,
  type ReviewSpend,
} from "./review-state.ts";

export const AGENT_BACKEND_ID = "agent";

/** The package the Agent SDK ships as, installed beside this source by the `SessionStart` hook. */
export const AGENT_SDK_PACKAGE = "@anthropic-ai/claude-agent-sdk";

/** The platform's own review command. The pipeline cannot reach it in-session; the SDK can. */
export const REVIEW_COMMAND = "/code-review";

/**
 * How many lines of the SDK's stderr to keep. It is the only diagnostic a dead agent leaves, and it
 * is unbounded, so a window is kept rather than the whole stream or nothing.
 */
const STDERR_LINES_KEPT = 20;

/**
 * The `query` function this backend needs, stated structurally rather than imported as a type.
 *
 * The SDK is loaded through a dynamic import at server startup (see `./index.ts`), so this file
 * carries no static dependency on it: the review tools must still register on a host where the
 * install has not finished — so a caller is told what is missing rather than meeting no tool at all
 * — and a static import would take the whole server down with it.
 */
export interface AgentQueryParams {
  prompt: string;
  options: Record<string, unknown>;
}
export type AgentQueryMessage = Record<string, unknown>;
export type AgentQuery = (params: AgentQueryParams) => AsyncIterable<AgentQueryMessage>;

/**
 * The instruction that makes the review post its own findings, appended after the change request's
 * URL on every prompt this file builds — "text C" of the rounds-run-in-session spec.
 *
 * **It lives in `./posting-instruction.txt`, not here**, because two routes send it and the two
 * must be identical: this file builds the delegated review's prompt from it, and the in-session
 * review's `code-reviewer` sends the same line from the same file. One line, no newline inside it;
 * the trailing newline an editor may add is dropped, and anything else refuses to load rather than
 * ship a prompt nobody measured.
 *
 * **This wording is MEASURED, and an edit to it invalidates the evidence for it.** Its first
 * sentence was measured first (delegated-review): on a forge whose review command does not
 * recognise the posting flag, the flag alone posted nothing at all — 3 findings, 0 comments, the
 * findings printed to a terminal nobody reads while the round reported success — and with that
 * sentence after the URL the same target took 3 resolvable comments, while where the flag DOES work
 * it left the flag's anchored inline comments undisplaced, which is why the flag stays.
 *
 * The worked examples were measured next (rounds-run-in-session prototype, 2026-12-20, Claude Code
 * 2.1.348, throwaway change requests on GitHub and a self-managed GitLab): without them GitLab took
 * every finding as a resolvable thread and silently dropped its anchoring — five unanchored threads
 * with the bare sentence and five again with a form-field example, because form fields lose the
 * `position` without an error. With this text it took six resolvable threads each anchored to its
 * line, and GitHub six anchored inline comments.
 *
 * The examples name forges only to ILLUSTRATE the operation (ADR-0012's carve-out): nothing here or
 * anywhere branches on which forge is in play, and struck out, the instruction still stands. Every
 * clause is load-bearing. Change a character and the behaviour above is no longer evidence for
 * anything, so a change carries a fresh measurement or is not made.
 */
export const POSTING_INSTRUCTION = loadPostingInstruction();

function loadPostingInstruction(): string {
  const path = fileURLToPath(new URL("./posting-instruction.txt", import.meta.url));
  const text = readFileSync(path, "utf8").replace(/\r?\n$/, "");
  if (text.trim() === "" || /[\r\n]/.test(text)) {
    throw new Error(`${path} must hold the posting instruction as exactly one line`);
  }
  return text;
}

/**
 * The flags every round sends, on both routes (rounds-run-in-session spec, § The invocation): nits
 * included, so breaks of the repository's own `CLAUDE.md` rules reach the fix wave; no cap on
 * findings, so a large epic is not reviewed only up to the review's usual count; and posting
 * requested. Never `--fix` (a round does not edit the tree), `--include-pre-existing` (the fix
 * wave stays inside the epic), `--stack` or `ultra`.
 */
export const REVIEW_FLAGS = "--include-nits --max-findings all --comment";

/**
 * Build the review prompt:
 * `/code-review <effort> --include-nits --max-findings all --comment <url> <posting instruction>`.
 *
 * The effort tier is passed VERBATIM, and it has already been checked
 * against the accepted set (`./config.ts`'s `effortError`, refused at every `code_review_start`).
 * That check is the trade PR #11's grill accepted knowingly: a tier the platform adds later is
 * refused by a server shipped before it, and the owner's fix is a plugin update — chosen over
 * failing open, where an unrecognised tier either errors the round or silently reviews at the
 * command's own default. An absent or empty tier is omitted entirely, leaving that default.
 *
 * The posting instruction rides on every prompt, tier or no tier, and always after the URL — that
 * is the shape it was measured in. A depth nobody configured is no reason for a round's findings to
 * reach nobody.
 */
export function reviewPrompt(changeRequestUrl: string, effort: string | null): string {
  const tier = effort === null ? "" : effort.trim();
  const command = tier === "" ? REVIEW_COMMAND : `${REVIEW_COMMAND} ${tier}`;
  return `${command} ${REVIEW_FLAGS} ${changeRequestUrl} ${POSTING_INSTRUCTION}`;
}

/** The text of every text block in an assistant message, or null when there is none. */
function assistantText(message: AgentQueryMessage): string | null {
  const inner = message.message as { content?: unknown } | undefined;
  const content = inner?.content;
  if (!Array.isArray(content)) return null;
  const parts = content
    .filter(
      (block): block is { type: string; text: string } =>
        typeof block === "object" &&
        block !== null &&
        (block as { type?: unknown }).type === "text" &&
        typeof (block as { text?: unknown }).text === "string",
    )
    .map((block) => block.text.trim())
    .filter((text) => text !== "");
  return parts.length === 0 ? null : parts.join("\n");
}

/**
 * The SDK's own not-logged-in answer, anchored to the START of the result so a REVIEW whose prose
 * discusses a login bug cannot fail its own round. The separator between the two clauses has been
 * seen as both `·` and `-`, so only the first clause is matched.
 */
const NOT_LOGGED_IN = /^\s*not logged in\b/i;

/**
 * The other answers the SDK reports as a SUCCESS while the whole result is its own failure text,
 * each with the code it ends the round on (ADR-0010). One observed epic lost two of its
 * four rounds this way: each published as a completed review carrying this text where the findings
 * belonged, and each counted toward the two completed rounds a change request is flipped ready
 * against, so the only way to learn they were dead was to query the forge for comments that never
 * came.
 *
 * **Anchored at the START, and that is the whole trade.** A review of a networking change writes
 * about dropped connections and a review of a prompt-building change writes about prompt length, so
 * an unanchored match would fail a round for the findings it went and found. Anchored, the
 * classification only ever DEMOTES text it can identify as the SDK talking about itself: prose that
 * merely mentions an API error somewhere in the middle stays `completed`, because a review the
 * server does not recognise is a review, not a suspect.
 *
 * The two anchors are the two strings that were OBSERVED, in the shape they were observed in — one
 * leads with `API Error:` and the other does not, so neither is anchored behind a tidied form of the
 * other's prefix. Like `NOT_LOGGED_IN` above these are fixed strings: nothing is extracted from the
 * prose and no structure of the reviewer's is consumed, so this is not the findings parser this
 * module's header forbids.
 */
const SDK_FAILURES: readonly {
  readonly pattern: RegExp;
  readonly code: FailureCode;
  /**
   * What the OWNER can change, said in the failure. Present only where there is one: nothing an
   * owner sets makes a connection hold, so `connection_lost` carries none and gets no invented
   * advice. `prompt_too_long` is the one failure the model default exists to remove, so its reason
   * names the option and what to set it to — the same shape the `not_logged_in` branch below uses,
   * and what makes a round that meets an account without the one-million-context entitlement
   * actionable rather than merely reported.
   */
  readonly remedy?: string;
}[] = [
  { pattern: /^\s*API Error:\s*Connection closed mid-response\b/i, code: "connection_lost" },
  {
    pattern: /^\s*Prompt is too long\b/i,
    code: "prompt_too_long",
    remedy:
      `The whole diff goes into the review's prompt before the model runs, so a round this large ` +
      `needs a model with the room to hold it: set the plugin's code_review_model option to an ` +
      `alias carrying the one-million-context suffix — opus[1m] or sonnet[1m] — which this ` +
      `delegated route accepts and the in-session one does not. Where the account or the ` +
      `provider behind code_review_claude_env_file does not offer that window, no model setting ` +
      `makes this change request reviewable whole.`,
  },
];

const asNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const asString = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/**
 * The `modelUsage` entry that cost the most, with the key naming it — or nothing, on a result that
 * reported no per-model usage at all.
 *
 * A review can call more than one model: a cheap one for subtasks beside the one the round was
 * configured with. The most expensive entry is the model that actually served the review, where
 * the first key is only whichever the SDK happened to write first.
 */
function costliestModel(
  modelUsage: unknown,
): { key: string; entry: Record<string, unknown> } | undefined {
  let best: { key: string; entry: Record<string, unknown>; cost: number } | undefined;
  for (const [key, value] of Object.entries(asRecord(modelUsage) ?? {})) {
    const entry = asRecord(value);
    if (entry === undefined) continue;
    const cost = asNumber(entry.costUSD) ?? 0;
    if (best === undefined || cost > best.cost) best = { key, entry, cost };
  }
  return best === undefined ? undefined : { key: best.key, entry: best.entry };
}

/**
 * One token counter summed across every `modelUsage` entry, or nothing when no entry reported it.
 *
 * This is where a DELEGATING review's tokens are, and the reason the counters are read here at all
 * (build-run-defects ticket 06). The platform's review command does its work through sub-agents, so
 * the result message's own aggregate counters come back as zeros — one observed round published
 * `$5.01` beside a confident `0` while the per-model map held ~48,200 output and ~344,100
 * cache-creation tokens. Every entry in that map is real spend: the cheap model a subtask ran on
 * cost money exactly as the one the round was configured with did, so the entries SUM rather than
 * one of them winning. That is the opposite of `costliestModel` above, which picks a single entry
 * because a label cannot be added up — one map, two readings, both deliberate.
 *
 * The field names here are the map's own camelCase ones and NOT the aggregate counters'
 * snake_case: the two shapes ride on the same message and are narrowed separately for that reason.
 */
function summedTokens(modelUsage: unknown, field: string): number | undefined {
  let total: number | undefined;
  for (const value of Object.values(asRecord(modelUsage) ?? {})) {
    const count = asNumber(asRecord(value)?.[field]);
    if (count === undefined) continue;
    total = (total ?? 0) + count;
  }
  return total;
}

/**
 * A counter nobody measured and a counter measured at zero are the same answer: unknown.
 * `GLOSSARY.md` defines **spend** so that unknown is the honest answer for a figure nobody measured
 * and never zero, and a confident zero beside a real dollar figure reads as a cheap review.
 */
const measured = (count: number | undefined): number | undefined =>
  count === undefined || count === 0 ? undefined : count;

/**
 * What a result message says the round spent. Narrowed STRUCTURALLY, like `AgentQueryMessage`
 * above: this module imports nothing from the SDK, not even a type, so every field is checked for
 * its shape here rather than trusted to a declaration that is not in scope.
 *
 * Every field it cannot find it leaves absent. Nothing is defaulted to zero — a counter the SDK
 * did not report is one nobody measured, and `code-reviewer` is told to report unknown as unknown.
 *
 * The token counters have two sources, and the source is chosen ONCE PER MESSAGE rather than once
 * per counter: the per-model usage whenever the message carries any, which is where a delegating
 * review's tokens survive, and the aggregate counters otherwise, which are correct whenever the
 * review did its own work and are all a result reporting no per-model usage has.
 *
 * Choosing per counter mixed the two scopes into one row. The SDK declares all four per-model
 * counters as required numbers on a non-optional map, so a real zero ARRIVES rather than being
 * absent, and `measured()` inside a `??` turned that zero into a source switch: 137 aggregate input
 * tokens published beside 1,840,000 per-model cache reads, with nothing on the row saying which
 * figure came from where (build-run-defects review, finding 13). Choosing first makes that row
 * unreachable instead of merely unlikely, and leaves `measured()` the one job its own comment
 * describes. Nothing reads a transcript off disk for any of it: the counters are already on the
 * message this function is handed.
 */
function spendFromResult(message: AgentQueryMessage): ReviewSpend {
  const usage = asRecord(message.usage);
  const model = costliestModel(message.modelUsage);
  const perModel = asRecord(message.modelUsage);
  // An empty map is a message with no per-model usage, not a message reporting four zeros.
  const fromPerModel = perModel !== undefined && Object.keys(perModel).length > 0;
  const tokens = (perModelField: string, aggregateField: string): number | undefined =>
    measured(
      fromPerModel ? summedTokens(perModel, perModelField) : asNumber(usage?.[aggregateField]),
    );
  return {
    costUsd: asNumber(message.total_cost_usd),
    inputTokens: tokens("inputTokens", "input_tokens"),
    outputTokens: tokens("outputTokens", "output_tokens"),
    cacheReadTokens: tokens("cacheReadInputTokens", "cache_read_input_tokens"),
    cacheCreationTokens: tokens("cacheCreationInputTokens", "cache_creation_input_tokens"),
    agentDurationMs: asNumber(message.duration_ms),
    model: model?.key,
    provider: asString(model?.entry.provider),
  };
}

/**
 * Narrow one SDK message to a lifecycle event, or null for the ones that say nothing the lifecycle
 * has a vocabulary for. The `completed` event carries the prose and nothing about what the review
 * found: there is no findings parser (above), and no judgement of the reviewer's rides beside the
 * prose, which `code_review_status` reports as the whole answer.
 *
 * The spend is the exception, and it rides on EVERY event this branch can return — the failures as
 * much as the success. `SDKResultError` carries the identical counters, and a review that burned
 * twelve minutes and died spent that money whether or not it produced prose. One extraction called
 * once per result, which is why it is not a second feature.
 *
 * Every `failed` event it returns carries a `FailureCode` on the front of its message, and so does
 * every other terminal failure this server can produce — see `./review-state.ts` for the closed
 * vocabulary and what a caller may read off it.
 *
 * A pure function of one message: everything it reports is on the message it is handed.
 */
export function eventFromMessage(message: AgentQueryMessage): ReviewEvent | null {
  if (message.type === "system" && message.subtype === "init") return { type: "running" };
  if (message.type === "assistant") {
    const text = assistantText(message);
    return text === null ? null : { type: "text", text };
  }
  if (message.type === "result") {
    const spend = spendFromResult(message);
    if (message.subtype === "success") {
      const summary = typeof message.result === "string" ? message.result : "";
      // A result with NO PROSE IN IT is not a review, and after ADR-0005's amendment that is not
      // cosmetic: the prose is the only carrier of a finding the reviewer did not post, and
      // `skills/build/SKILL.md` counts a `completed` round toward the two a change request is
      // flipped ready against. Left alone, an empty or whitespace-only result — or a non-string
      // one, which narrows to the same empty string — published a completed round whose whole
      // deliverable was "", `code-reviewer` reported that verbatim, the fix wave was dispatched
      // with nothing, and the branch flipped ready having had one real review: the exact shape
      // ADR-0010's amendment says must not survive, arriving through the most trivial input rather
      // than through text this file can recognise. Checked BEFORE the two narrowings below, which
      // both need text to match. `no_result` and not a seventh word: the closed vocabulary already
      // has the word for a review that reported nothing, and a result carrying no prose reported
      // nothing (review-reliability PR review).
      if (summary.trim() === "") {
        return {
          // Spent, for the reason both branches below give: this is manufactured from a `success`
          // message, so the counters riding on it are real.
          ...spend,
          type: "failed",
          message: failureReason(
            "no_result",
            `the delegated review was reported as successful, but its result carries no text at ` +
              `all, so there is no review to report and nothing for a fix wave to act on. The ` +
              `round's prose is the whole deliverable, so an empty one is a failed round.`,
          ),
        };
      }
      // The ONE invisible failure this design can mechanically detect (PR #11 grill, agenda A11).
      // An unauthenticated run is classified by the SDK as `success` with an empty `errors` array
      // and this exact prose — an agent did start, emit text and exit cleanly, so nothing upstream
      // is lying — and mapping it to `completed` publishes a round whose whole prose says nobody
      // reviewed anything, which is the spec's largest named risk arriving green. There is no error
      // to propagate: MCP's error channel works and the domain status field works; the
      // misclassification is upstream, so the server has to manufacture the failure from the one
      // observable that differs. It is a FIXED STRING, not a judgment, and it extracts nothing and
      // consumes no structure — so it is not the findings parser this module's header forbids. A
      // preflight on the configured environment is not a substitute, in either direction: an
      // interactively logged-in host keeps its credentials on disk rather than in any variable, and
      // no variable being present proves the credential in it is still good.
      if (NOT_LOGGED_IN.test(summary)) {
        return {
          // Spent, and worth reporting: this round is manufactured from a `success` message, so the
          // counters on it are real. What they measure is an agent that started, spent and
          // reviewed nothing, which is exactly the round an owner needs to see the price of.
          ...spend,
          type: "failed",
          message: failureReason(
            "not_logged_in",
            `the delegated review ran but was NOT LOGGED IN, so nothing was reviewed — the ` +
              `reviewer answered: ${summary.trim()}. The review runs in this server's own ` +
              `environment, plus whatever the plugin's code_review_claude_env_file option names; ` +
              `authentication the host holds some other way does not reach it. Point that option ` +
              `at a .env file carrying the credentials the review should run under, then run the ` +
              `round again.`,
          ),
        };
      }
      // The same manufacture, for the two failures a real epic met — see `SDK_FAILURES` for why
      // each one is anchored where it is, and why prose this list does not recognise stays a review.
      const selfReported = SDK_FAILURES.find(({ pattern }) => pattern.test(summary));
      if (selfReported !== undefined) {
        const remedy = selfReported.remedy === undefined ? "" : ` ${selfReported.remedy}`;
        return {
          // Spent, for the reason the branch above gives: this failure is manufactured from a
          // `success` message, so the counters riding on it are real. One of the observed rounds
          // burned $7.97 and 88,000 output tokens before its connection went.
          ...spend,
          type: "failed",
          message:
            failureReason(
              selfReported.code,
              `the delegated review was reported as successful, but its result opens with the ` +
                `SDK's own failure text rather than with a review, so nothing was reviewed — it ` +
                `answered: ${summary.trim()}`,
            ) + remedy,
        };
      }
      return { ...spend, type: "completed", summary };
    }
    const errors = Array.isArray(message.errors) ? message.errors.map(String) : [];
    const detail = errors.length === 0 ? "" : `: ${errors.join("; ")}`;
    return {
      ...spend,
      type: "failed",
      // `backend_error` and not a guess at which one: the SDK reported the failure itself, and the
      // vocabulary only ever says what the server KNOWS. Demoting this to a narrower code would mean
      // reading the subtype for a cause it does not carry.
      message: failureReason(
        "backend_error",
        `the delegated review ended as ${String(message.subtype)}${detail}`,
      ),
    };
  }
  return null;
}

export interface AgentBackendDeps {
  /** the SDK's `query`, loaded by the caller so this module has no static dependency on it */
  query: AgentQuery;
}

export function createAgentBackend(deps: AgentBackendDeps): ReviewBackend {
  return {
    id: AGENT_BACKEND_ID,
    start(request: ReviewRequest, emit: (event: ReviewEvent) => void): ReviewRun {
      const controller = new AbortController();
      let aborted = false;
      const stderr: string[] = [];

      // The review is under way the instant this returns; `preparing` says so before the SDK has
      // spawned anything, which is the difference a poller sees between a handle and a run.
      emit({ type: "preparing" });

      const model = request.model === null ? "" : request.model.trim();

      /**
       * The liveness observer. It returns an empty result for every tool every time, so it permits
       * exactly what the permission mode already permitted — see this module's header for why it is
       * here and what was measured before it.
       *
       * It reports `running`, which is the honest reading: an inner agent that is calling a tool is
       * running, whatever the message stream has got round to saying. Each firing is one more event,
       * so `events` rises for the whole review, and the reducer's "terminal states absorb" rule
       * discards any firing that races the result.
       *
       * It cannot fail a review. A throw here would cross the SDK's control channel and take the
       * round with it, and a lost heartbeat is a cosmetic loss against a review that is plainly
       * still working — so the emit path is guarded and the hook always answers.
       */
      const liveness = async (): Promise<Record<string, never>> => {
        if (!aborted) {
          try {
            emit({ type: "running" });
          } catch {
            // Deliberately silent: the lifecycle owns the record, and there is nowhere here to say
            // it that would not itself be a new failure path.
          }
        }
        return {};
      };

      const options: Record<string, unknown> = {
        // Bypassed prompting, and nothing that DENIES: no `disallowedTools`, no `canUseTool`, and
        // one `PreToolUse` observer that refuses nothing. See this module's header — the accepted
        // risk is precisely those absences, and the observer does not narrow them.
        permissionMode: "bypassPermissions",
        allowDangerouslySkipPermissions: true,
        hooks: { PreToolUse: [{ hooks: [liveness] }] },
        // What the round REASONED, and not only what it did. `display` defaults to `omitted` on the
        // models a round runs on, which writes every thinking block to the round's own **session
        // record** with its text empty and an encrypted signature in place of it — a record saying
        // which files the reviewer opened and never why. Measured on four deliveries of
        // 2026-09-13: all eighteen thinking blocks across their eight rounds were empty, so when
        // one round raised three findings a round before it had missed, why it looked where it
        // looked was unrecoverable and had to be inferred from its tool calls. The run's own
        // session sets this (`e2e-tests/harness/run.ts`) and a round is a separate process that
        // never inherited it. Not free: the summary is output tokens, so a round costs a little
        // more than one measured before this line.
        thinking: { type: "adaptive", display: "summarized" },
        abortController: controller,
        stderr: (data: string) => {
          for (const line of data.split("\n")) {
            if (line.trim() === "") continue;
            stderr.push(line);
            if (stderr.length > STDERR_LINES_KEPT) stderr.shift();
          }
        },
      };
      // Handed the delivery worktree when the caller named one; the SDK's own default otherwise.
      if (request.cwd !== null) options.cwd = request.cwd;
      // An empty model is a SET value meaning "take the configured environment's own default", so
      // the option is left off entirely rather than sent as an empty id no provider recognises.
      if (model !== "") options.model = model;
      // The owner's environment file, layered OVER this process's own environment rather than
      // replacing it: the SDK's `env` is documented to replace the subprocess environment entirely,
      // so a bare map would take `PATH` and `HOME` away from the agent and it would not start at
      // all. Set unconditionally, because the option is required — and an empty map, which only a
      // server that already refuses every start can hold, spreads to exactly the environment the
      // SDK would have inherited anyway.
      options.env = { ...process.env, ...request.claudeEnv };
      // Deliberately NOT set: `outputFormat`. See this module's header — it is the measured trap.

      const run = async (): Promise<void> => {
        let sawResult = false;
        for await (const message of deps.query({
          prompt: reviewPrompt(request.changeRequestUrl, request.effort),
          options,
        })) {
          if (aborted) return;
          if (message.type === "result") sawResult = true;
          const event = eventFromMessage(message);
          if (event !== null) emit(event);
        }
        if (!sawResult && !aborted) {
          // The agent stopped talking without ever reporting a result. Reported as a FAILURE rather
          // than left running: a review that did not complete is not a clean review, and a poller
          // that never saw a terminal status would wait for its deadline for nothing.
          emit({
            type: "failed",
            message:
              failureReason("no_result", "the delegated review ended without reporting a result") +
              stderrSuffix(stderr),
          });
        }
      };

      void run().catch((error: unknown) => {
        if (aborted) return; // the lifecycle owns the cancellation and deadline events
        emit({
          type: "failed",
          // The query itself threw, so what the server knows is that the backend broke and nothing
          // about why. A throw whose message happens to mention a lost connection is not matched
          // against `SDK_FAILURES`: those anchors are for a REVIEW's prose, and reusing them on
          // an exception message would be classifying text nobody measured.
          message:
            failureReason(
              "backend_error",
              `the delegated review failed: ${(error as Error).message}`,
            ) + stderrSuffix(stderr),
        });
      });

      return {
        abort(reason: string) {
          aborted = true;
          controller.abort(reason);
        },
      };
    },
  };
}

const stderrSuffix = (stderr: string[]): string =>
  stderr.length === 0 ? "" : `\nlast stderr from the review agent:\n${stderr.join("\n")}`;
