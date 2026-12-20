/**
 * The server's startup configuration: the plugin's `userConfig` options, substituted into this
 * process's environment by the host through `plugin/.mcp.json` (delegated-review ticket 03).
 *
 * Nothing here re-defaults anything. The shipped defaults live in the manifest — measured to reach a
 * server's `env` even when nobody has opened the configuration dialog (ticket 02) — so a second copy
 * of them in here could only ever disagree with the first. An option this process was not given is
 * therefore reported ABSENT, not silently replaced with what the manifest happens to say today.
 *
 * That principle governs the three DECLARED options only. The variables added for the review
 * lifecycle (ticket 04) — the backend selector, the scripted double's script and the store's TTL —
 * are not plugin options at all: the manifest declares exactly three, and these reach the process
 * through the inherited environment rather than through `${user_config.*}`. They therefore have
 * nowhere else to be defaulted, and their defaults live here. That is also why only the declared
 * three carry the `DELIVERER_CODE_REVIEW_` prefix that mirrors their option names: a knob nobody can
 * set from the configuration dialog is not an option, and naming it as one would say it was.
 *
 * The review DEADLINE used to be a fourth declared option and is now the two constants below — an
 * idle bound and an absolute one. Bounding a failure is their whole job, which is exactly what makes
 * them the server's to state rather than the owner's to tune: an owner who can raise them can turn a
 * hung review into a hung session, and an owner who can lower them can make every honest review
 * fail. They are handed to the review lifecycle, which is not the same as configurable — the host
 * boundary offers no knob for either.
 */
import * as fs from "node:fs";

import { REVIEW_COMMAND } from "./agent-backend.ts";
import { parseEnvFile } from "./env-file.ts";
import { DEFAULT_TTL_SEC } from "./store.ts";

/** The env var each declared option lands in. Mirrors the `env` map in `plugin/.mcp.json`. */
export const EFFORT_ENV = "DELIVERER_CODE_REVIEW_EFFORT";
export const MODEL_ENV = "DELIVERER_CODE_REVIEW_MODEL";
export const CLAUDE_ENV_FILE_ENV = "DELIVERER_CODE_REVIEW_CLAUDE_ENV_FILE";

/** The undeclared knobs: which backend runs a review, how it is scripted, how long records live. */
export const BACKEND_ENV = "DELIVERER_REVIEW_BACKEND";
export const SCRIPT_ENV = "DELIVERER_REVIEW_SCRIPT";
export const STORE_TTL_ENV = "DELIVERER_REVIEW_STORE_TTL_SEC";

/**
 * The two bounds every review runs under. Both fixed, and whichever arrives first ends the round.
 *
 * IDLE — THIRTY MINUTES with no event of any kind. This is the bound that catches the failure the
 * pair exists for, a review nothing is coming back from, and it is measured from the last event
 * rather than from the start: the server already treats the event counter and the last-event time as
 * the whole of what tells a working review from a wedged one, so silence is the signal and elapsed
 * time is not.
 *
 * **Thirty minutes is a judgement and not a measurement, and the measurement that would settle it
 * does not exist.** The figure this shipped with was fifteen, argued as four times the largest
 * AVERAGE gap between two events (26 of them across 94.2 minutes, so a 3.6-minute mean). An average
 * says nothing about the tail, and the tail is the only thing this bound meets: 26 events across 94
 * minutes is equally consistent with one twenty-minute stretch and twenty-five short ones. No
 * MAXIMUM inter-event gap was ever recorded, and the observation record it would have come from
 * does not survive — so what governs the number is the shape of the evidence, not a figure in it:
 *
 *  - **An event means the inner agent called a tool, and nothing else produces one** (see
 *    `./agent-backend.ts`'s header — the message iterable stays silent until the result). A review
 *    that does its work through sub-agents can spend one call on a long stretch of another agent's
 *    work, and a deep pass over an epic-sized diff has long non-tool phases by construction.
 *  - So the bound has to sit well above ordinary sparsity — thirty minutes is over eight times the
 *    sparsest mean anyone has observed — and well below the absolute cap, or a wedged round becomes
 *    a four-hour wait. An eighth of the cap keeps both.
 *
 * What that trade buys and what it costs are stated rather than implied: a plainly-working review
 * whose silence crosses this bound is still aborted, which is the defect the fixed hour had, and it
 * is reported as `deadline_exceeded` with the idle bound NAMED in the reason so it can be told from
 * the cap. The maximum inter-event gap of a round that COMPLETED is the one figure that would
 * replace this judgement with a measurement, and it is worth recording on the next epic-sized round
 * anyone drives.
 *
 * ABSOLUTE — FOUR HOURS from the start, whatever the review is doing. It catches nothing on its own
 * account; it exists so that "never" is unreachable, because an inner agent emitting one event a
 * minute for a week resets the idle clock every time. Four hours is above any round anyone has seen
 * finish and still finite. Neither figure travels on an answer: both are documented where a caller
 * reads what `code_review_status` does, and named again in the refusal a second start meets
 * (ADR-0007).
 *
 * A FIXED HOUR used to be the whole of this, and it was picked against the wrong measurement: a round
 * at the shipped depth on a twenty-line diff runs ~122 s, which made an hour look far above anything
 * observed. An epic is a different order of input — two rounds against one observed 66-file change
 * request were aborted at the hour while still emitting events, 273 of them — so the bound whose job
 * is to report a wedged review was killing reviews that were plainly working (review-reliability
 * ticket 04).
 */
export const IDLE_DEADLINE_SEC = 30 * 60;
export const DEADLINE_SEC = 4 * 60 * 60;

/**
 * The HELD POLL — how long one `code_review_status` call waits on a review that is not terminal
 * before answering with what is known (idp-scaffold-defects, "The held poll"). A third bound, but of
 * a call rather than of a review: it ends nothing, and a review that becomes terminal while a poll
 * is held answers that poll at once.
 *
 * It exists because nothing else made the answer's timing matter. The second round of one observed
 * delivery was refused a bare delay by its host, fell back to polling flat out, and spent 432
 * requests and 32.1M cache-read tokens — 29% of the whole run's cache-read — on a dispatch whose
 * only output is a status and a block of prose. Holding here paces every caller, whatever its host
 * lets it do, and the input schema is unchanged so no caller can opt out. A rising event count does
 * NOT end the hold: it rises with every tool call the inner reviewer makes, about every three seconds
 * on the measured round, so answering on it would restore the cost this removes.
 *
 * FIFTY SECONDS, chosen against the host's timeout on an MCP tool call, which was established by
 * hand on Claude Code 2.1.311 (the figures and their sources are in the ticket's Comments). That
 * host puts three limits on a call to a stdio server like this one: an overall tool timeout of 1e8
 * ms (about 28 hours) by default, `MCP_TOOL_TIMEOUT`; an idle abort after 30 minutes with no response
 * or progress, `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT`; and no per-request timer at all. The tightest
 * figure anywhere near it is the 60 s per-request limit the same host puts on a NETWORK server, and
 * fifty seconds sits inside even that — so the hold stays a wait and never becomes a failed call,
 * should this server ever be reached some other way. A healthy round runs ~122 s, so it is about
 * three polls; a four-hour cap is under three hundred.
 */
export const POLL_HOLD_SEC = 50;

/**
 * The backend a server runs with when nothing selects one: the real delegated review. Naming it the
 * default rather than the double is the whole point — a server that silently replayed a script would
 * report a clean round nobody ran.
 */
export const DEFAULT_BACKEND = "agent";

/**
 * The effort tiers this server accepts, and the trade that comes with enumerating them.
 *
 * A tier is passed VERBATIM into `/code-review <tier> --include-nits … --comment <url>`, so an
 * unrecognised one is an owner-configuration defect with two possible outcomes, both bad and
 * indistinguishable from here: the review command errors or it ignores the argument and reviews
 * at its own default — a silent depth change the owner set the dial precisely to avoid. So it FAILS
 * CLOSED, in the same shape a malformed environment file already does.
 *
 * The accepted cost, chosen knowingly (PR #11 grill, agenda A15): **a tier the platform adds later is
 * refused by a server shipped before it**, and the owner's fix is a plugin update. This is the one
 * option in this file that breaks forward compatibility with a future platform tier; the alternative
 * was failing open on a value nobody has measured, which is what the ruling rejected.
 */
export const EFFORT_TIERS: readonly string[] = ["low", "medium", "high", "xhigh", "max"];

/** How the accepted set reads in a refusal, once, so message and check cannot drift apart. */
const TIER_LIST = "low, medium, high, xhigh or max";

/**
 * Why the configured effort tier was rejected, or null when it is absent, empty or usable.
 *
 * Absence is the manifest's business — this module re-defaults nothing — and an empty tier is a SET
 * value meaning "leave the command's own default", which `reviewPrompt` honours by omitting the
 * argument. Anything else must be a single word the review command knows.
 */
export function effortError(effort: string | null): string | null {
  if (effort === null) return null;
  const tier = effort.trim();
  if (tier === "") return null;
  if (/\s/.test(tier)) {
    return (
      `the review effort tier "${effort}" contains whitespace, so it cannot be passed as one ` +
      `argument to ${REVIEW_COMMAND}. Set the plugin's code_review_effort option to a single tier ` +
      `(${TIER_LIST}).`
    );
  }
  if (!EFFORT_TIERS.includes(tier)) {
    return (
      `the review effort tier "${effort}" is not one this server accepts, so no review can be ` +
      `run at a depth the owner asked for and none will be started. Set the plugin's ` +
      `code_review_effort option to one of: ${TIER_LIST}.`
    );
  }
  return null;
}

export interface ReviewConfig {
  /** the effort tier, verbatim, or null when the host set nothing */
  effort: string | null;
  /**
   * the model, verbatim — an alias or an id — or null when unset. An EMPTY value is a SET value,
   * meaning "take the default the configured environment already selects".
   */
  model: string | null;
  /**
   * why the effort tier that arrived was rejected, or null when none arrived or it was usable.
   *
   * A value that never arrived and one that arrived malformed are different facts. The first is the
   * manifest's business and this module re-defaults nothing; the second is a configuration DEFECT,
   * and treating it as absence would silently review at a depth nobody chose. So it is held here and
   * refused at every `code_review_start`, as the environment file's own defect is.
   */
  effortTierError: string | null;
  /**
   * the variables the owner's environment file assigned. Empty when no file was named: the option
   * is optional, because only the **delegated review** reads it (ADR-0009's amendment). "No file"
   * is then `claudeEnvError`, and the empty map that comes with it never reaches a backend because
   * every `code_review_start` is refused first.
   */
  claudeEnv: Record<string, string>;
  /**
   * why the environment file could not be used, or null when it was usable — named-but-unusable,
   * or not named at all. Fails closed for the same reason the effort tier does, and harder: the
   * file exists to carry the delegated review's CREDENTIALS, so proceeding without it means a
   * review that either cannot log in or — worse — runs as whatever identity the environment
   * happened to have lying around.
   */
  claudeEnvError: string | null;
  /** which backend runs a review; `DEFAULT_BACKEND` when nothing selects one */
  backend: string;
  /** the scripted double's script, verbatim and unparsed — only the double reads it */
  scriptRaw: string | null;
  /** how long a finished review stays addressable, in seconds */
  storeTtlSec: number;
  /** anything that arrived malformed, said on stderr at startup rather than swallowed */
  warnings: string[];
}

/** An env var that was never set and one set to the empty string are different facts here. */
const raw = (env: NodeJS.ProcessEnv, key: string): string | null => {
  const value = env[key];
  return value === undefined ? null : value;
};

/**
 * Read and parse the owner's environment file, or say why it could not be.
 *
 * Read ONCE, here, rather than per review: the path is startup configuration like everything else in
 * this file, so a defect in it is discovered at startup and refused at every start, instead of
 * arriving as a new failure mode in the middle of a round. The option's own description says an edit
 * takes effect in a new session, which is the honest reading of that.
 *
 * Every way this can go wrong is a REFUSAL of every `code_review_start`, including the file being
 * absent. Absence is no longer a defect — the option is optional, because the default **in-session
 * review** never reaches this server and needs no file (ADR-0009's amendment, ticket 03) — so it is
 * not said on stderr at startup: an owner on the default route would read a warning about a route
 * they never chose. But a **delegated review** with no configured identity must still never run, so
 * the refusal stays, and it says the delegated route needs the file rather than that the option is
 * required. The host expands an unset optional `${user_config.*}` to the empty string, which is why
 * the empty path and the missing variable are the same fact here.
 *
 * A file that parses to NO variables is a rejection for the same reason. An owner who named a file
 * meant it to matter, so the two ways it can silently not matter — the wrong path (caught by the
 * read) and the right path with everything commented out (caught here) — are both defects rather
 * than a quiet fallback to the ambient environment.
 *
 * No message here contains a VALUE from the file; see `./env-file.ts`.
 */
function loadClaudeEnv(path: string | null): {
  env: Record<string, string>;
  error: string | null;
  /**
   * `unset` when no file was named at all — refused at start, but no startup defect; `unusable`
   * when one was named and is a defect; `usable` when its variables are `env`
   */
  kind: "usable" | "unset" | "unusable";
} {
  const file = path === null ? "" : path.trim();
  if (file === "") {
    return {
      env: {},
      error:
        `the delegated review needs an environment file, and the plugin's ` +
        `code_review_claude_env_file option names none, so no delegated review can be given the ` +
        `identity it must run as and none will be started. Set that option to a file in .env ` +
        `format carrying the credentials the delegated review should run under, or set ` +
        `code_review_route to in-session, which needs no file.`,
      kind: "unset",
    };
  }

  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    return {
      env: {},
      error:
        `the environment file the plugin's code_review_claude_env_file option names (${file}) ` +
        `could not be read, so no review can be given the environment the owner configured and ` +
        `none will be started: ${(error as Error).message}. Point that option at a readable file ` +
        `in .env format.`,
      kind: "unusable",
    };
  }

  let variables: Record<string, string>;
  try {
    variables = parseEnvFile(text);
  } catch (error) {
    return {
      env: {},
      error:
        `the environment file the plugin's code_review_claude_env_file option names (${file}) is ` +
        `not in .env format, so no review can be given the environment the owner configured and ` +
        `none will be started: ${(error as Error).message}. Every line must be blank, a "#" ` +
        `comment, or KEY=value.`,
      kind: "unusable",
    };
  }

  if (Object.keys(variables).length === 0) {
    return {
      env: {},
      error:
        `the environment file the plugin's code_review_claude_env_file option names (${file}) ` +
        `assigns no variables, so it would change nothing about the review it was configured for ` +
        `and no review will be started. Put the variables the review needs in it — at least the ` +
        `credentials it runs under.`,
      kind: "unusable",
    };
  }

  return { env: variables, error: null, kind: "usable" };
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): ReviewConfig {
  const warnings: string[] = [];

  const effort = raw(env, EFFORT_ENV);
  const effortTierError = effortError(effort);
  if (effortTierError !== null) warnings.push(effortTierError);

  const claude = loadClaudeEnv(raw(env, CLAUDE_ENV_FILE_ENV));
  if (claude.error !== null && claude.kind === "unusable") warnings.push(claude.error);

  const backendRaw = raw(env, BACKEND_ENV);
  const backend = backendRaw === null || backendRaw === "" ? DEFAULT_BACKEND : backendRaw;

  const ttlRaw = raw(env, STORE_TTL_ENV);
  let storeTtlSec = DEFAULT_TTL_SEC;
  if (ttlRaw !== null && ttlRaw !== "") {
    const parsed = Number(ttlRaw);
    if (Number.isFinite(parsed) && parsed > 0) storeTtlSec = parsed;
    else warnings.push(`${STORE_TTL_ENV}="${ttlRaw}" is not a positive number of seconds`);
  }

  return {
    effort,
    model: raw(env, MODEL_ENV),
    effortTierError,
    claudeEnv: claude.env,
    claudeEnvError: claude.error,
    backend,
    scriptRaw: raw(env, SCRIPT_ENV),
    storeTtlSec,
    warnings,
  };
}
