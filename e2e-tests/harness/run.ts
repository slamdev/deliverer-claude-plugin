/**
 * One whole **run**, driven and observed from outside it (end-to-end-tests ticket 02).
 *
 * This is the seam, and it is the only one. A test hands the session a command, waits for the
 * report, and then reads what a human could read afterwards: the files in the working tree, what
 * the forge has, and the run's own session records. **Nothing below that is watched** — not which
 * agents were dispatched, not in what order, not a single tool call to the tools server. That is
 * the spec's whole argument, and it is why no test here is coupled to how a stage happens to be
 * implemented.
 *
 * So this module keeps the result and the host's stderr, and deliberately keeps no message stream.
 * What it does reach into mid-run is where the human would have been sitting, which is not an
 * observation. A question reaches that seat one of two ways (a-question-round-may-be-plain-text).
 * Through `AskUserQuestion`, the host asks the permission callback, which answers it. In text, the
 * **orchestrator** simply writes its questions and ends its turn. That second way is why a refine
 * run reads two things off the stream as they pass, and keeps neither once the run is over: the
 * main thread's own prose, and the host's level of background work in flight.
 *
 * The ceilings are enforced here because this is the only place that knows both what a run has
 * spent and how long it has been going. The wall clock is the harness's own timer, since nothing
 * else would stop a wedged orchestrator. The spend takes two, and it takes two because the SDK's
 * figure is fixed when the query is built: `maxBudgetUsd` was measured to bind against the provider
 * the environment file selects (ticket 02 settled it) and reports a run it stopped rather than
 * raising a failure of its own, but it covers the SESSION and cannot hear about a dollar the
 * **responder** spends in the human's seat an hour later. So the harness watches the pair itself —
 * what the session has reported spending plus what was spent beside it — and stops the run when
 * together they pass the ceiling. Without that second guard a refinement could reach the whole
 * ceiling and the responder's spend ride on top of it, with nothing noticing until after the run,
 * which reports but cannot un-spend (a review round found exactly that).
 *
 * **The input stream is held open for the whole run, and that is load-bearing.** A **dispatch**
 * does not block the orchestrator: the agent goes away to work and a notification brings the
 * orchestrator back when its **report** lands. So a run's own turn ends several times before the
 * run does — and a one-shot prompt closes the session at the first of them. Measured (ticket 02):
 * driven that way, `/deliverer:refine` ended `success` with its spec writer still working, having
 * published no tickets and reported nothing, which is a green light for a run that delivered half
 * an epic. Held open, the same session takes the notification and carries on by itself, exactly as
 * the interactive one a user drives does.
 *
 * That leaves the harness to decide when a run is OVER, and it has two answers rather than one.
 * The run's own last word is the first: a report that names the call that delivers what it built is
 * a run that reached its final stage. Silence is the backstop — nothing at all for the grace period
 * below — because a report whose wording moves must not hang a test until the wall clock.
 *
 * **A refine run's turn end can also be a question round asked in text**, and then the run is
 * waiting on its human rather than over. The rule that says so is the spec's, and the **observer**
 * applies the same one to the records: a turn that ended with no **dispatch** in flight, no
 * `AskUserQuestion` unanswered, and nothing in it naming `/deliverer:build`. A fixed rule over what
 * the stream carries, and no model reads the turn to decide. A turn that meets it goes to the
 * **responder**'s text path, which either types one reply in as the human's next turn or says that
 * nothing was asked. Then nothing is typed, and silence ends the run as it always did. A build run
 * hands the driver no text path, so none of this ever fires on one.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  query,
  type CanUseTool,
  type SDKMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { CeilingReached, minutes, type Ceilings } from "./ceilings.ts";
import { sessionEnvironment, type RunDirectory } from "./run-directory.ts";

/** How much of the host's stderr to keep for a failure to quote. It is unbounded; this is not. */
const STDERR_LINES_KEPT = 60;

/**
 * What a **run** runs on, pinned here rather than inherited.
 *
 * The plugin's own agents pin `opus` in their frontmatter, so a **dispatch** has never drifted.
 * The **orchestrator** and the general-purpose agent a **sweep** goes to pin nothing, and without
 * these two they take whatever the machine running the tests happens to default to that day — so
 * two runs of the same test against the same tree are two different measurements, and neither says
 * which. That is not hypothetical: one refinement measured on 2026-09-10 ran its orchestrator and
 * its sweep on `sonnet` while its writers ran on `opus`, and nothing in the run directory said so
 * except the model on each request. Every figure this harness has ever reported inherited the same
 * way, which is a floor under the run-to-run spread that nobody put there on purpose.
 *
 * `opus` and `high` because that is what a user of this plugin gets: the alias rather than a dated
 * id, exactly as the agents' own frontmatter names it, and the effort tier every measured run has
 * recorded. The other three agents the harness starts — the **responder**, the **verifier** and the
 * smoke test's session — pin their own, and those are the harness's choices rather than a user's.
 */
const RUN_MODEL = "opus";
const RUN_EFFORT = "high";

/**
 * How long a run may say nothing at all before it is taken to be over.
 *
 * Generous, and deliberately so. A session waiting on a **dispatch** is not silent — the host
 * reports the dispatched agent's progress while it works — but a single long turn inside a writer
 * running at `opus` and `high` effort can be, and ending a run in the middle of one would fail a
 * test on the harness's impatience. It is only ever paid by a run whose report did not say it had
 * finished, and the wall clock sits above it either way.
 */
const IDLE_GRACE_MS = 10 * 60 * 1000;

/** How often that silence, and what has been spent beside the run, are checked. */
const WATCH_POLL_MS = 15_000;

/**
 * The call a refinement's **report** ends on, so a turn naming it is a run that is over.
 *
 * The third clause of the rule for a question round asked in text: a turn whose prose names this
 * is never read as one. The refine run's own `finished` looks for it in the report
 * (`./refine-run.ts`), and the driver looks for it in everything the main thread wrote that turn —
 * one constant for both, so the two can never name different calls.
 */
export const BUILD_COMMAND = "/deliverer:build";

/**
 * The host's tool for putting a question to the human, and the one call the permission callback
 * is asked about that the driver counts while it waits.
 *
 * Here, beside the session it belongs to, rather than in the seat that answers it: the responder
 * reads it from the driver (`./responder.ts`), and the driver reaches into no seat.
 */
export const ASK_TOOL = "AskUserQuestion";

/**
 * The human's seat at a question round asked in text (a-question-round-may-be-plain-text).
 *
 * It is handed the **orchestrator**'s own prose since the human last spoke, main thread only, and
 * the run's abort signal. It returns the one message the human types back, or `null`, which says
 * nothing was asked and so nothing is typed. It never throws: a seat that could not answer says so
 * in its own record, exactly as the permission callback does.
 */
export type TextRoundAnswerer = (prose: string, signal: AbortSignal) => Promise<string | null>;

export interface RunOptions {
  readonly runDirectory: RunDirectory;
  /** where the session runs: the clone, which is how a fixture's conventions reach the plugin */
  readonly cwd: string;
  /** what the session is asked — `/deliverer:refine <idea>` */
  readonly command: string;
  readonly ceilings: Ceilings;
  /** the human's seat: everything allowed, every question answered (`./responder.ts`) */
  readonly canUseTool: CanUseTool;
  /**
   * The same seat, for a question round asked in text rather than through the tool.
   *
   * Optional, and a refine run is the only one that passes it. Its absence is what drives a build
   * run exactly as before: a delivery is unattended, and a build turn that ends with nothing in
   * flight still means finished or stuck.
   */
  readonly answerTextRound?: TextRoundAnswerer;
  /**
   * What the harness's own agents have spent so far, so one ceiling covers the whole run.
   *
   * Asked repeatedly while the run is going rather than once at the start — at the start the answer
   * is nothing, because nobody has been asked anything yet. It is what the harness's own spend watch
   * adds to the session's own figure.
   */
  readonly spentElsewhere: () => number;
  /**
   * How far the run had got, in one line, for a ceiling to report.
   *
   * A stopped run leaves no outcome for a test to read, so whatever the caller knows about its
   * progress has to reach the failure from here or not at all — and "it answered nine rounds of
   * questions" is the difference between a slow run and a stuck one. It may go and look: a delivery
   * leaves its progress on the forge rather than in the harness's own counters.
   */
  readonly progress: () => string | Promise<string>;
  /**
   * Whether a report is the run's last word, so a finished run is not waited out.
   *
   * Optional: the grace period stands in for it, and a run whose report this does not recognise
   * finishes late rather than not at all. It may go and look, for the same reason `progress` may —
   * and a caller that reads the forge here is reading what a human watching would read, not what
   * the run is doing.
   */
  readonly finished?: (report: string) => boolean | Promise<boolean>;
}

/**
 * A run, as everything that judges one sees it: what it did, where its leavings are, and what it
 * kept.
 *
 * Both builders' outcomes carry these three, which is what lets the matchers that judge a **run**
 * rather than what it delivered — it finished, its session records are there — be written once.
 */
export interface ObservedRun {
  readonly runDirectory: RunDirectory;
  readonly run: RunOutcome;
  readonly records: SessionRecords;
}

export interface RunOutcome {
  /** how the session classified the run: `success`, or what stopped it */
  readonly resultSubtype: string;
  /** the orchestrator's last report — a run's own last word, and the last thing it does */
  readonly report: string;
  /** what the run cost in all: the host reports a session's running total on every result */
  readonly costUsd: number;
  readonly durationMs: number;
  /**
   * how many times the host reported a finished turn.
   *
   * More than one means the run went idle waiting on a **dispatch** and was brought back by the
   * notification when its **report** landed — which is the whole reason the input stream is held
   * open, and worth seeing in a diagnostic.
   */
  readonly resultsSeen: number;
  /**
   * What the stream told the driver of background work, counted as it passed
   * (a-question-round-may-be-plain-text review).
   *
   * The text path's "no dispatch in flight" rests on `background_tasks_changed` alone, and that the
   * event reaches the stream by default was read off the SDK's types and never seen. A paid run
   * that prints these is the evidence: dispatches started and notified with no level event beside
   * them means the in-flight reading was blind for that run.
   */
  readonly backgroundTasks: BackgroundTaskEvents;
  readonly numTurns: number;
  readonly sessionId: string;
  readonly stderr: readonly string[];
  /**
   * The environment the session was actually given — the object handed to `query()` and no
   * recomputation of it.
   *
   * A bar on what reached a run has to be asked of what reached it. `assertNoScriptedBackend` asks
   * whether the scripted review double got into the session, and a review round found it asking
   * that of a freshly built environment instead: built by the same helper that strips those two
   * variables, so the answer was no whatever the run had been given. Carried out here, the two can
   * diverge and the assertion is able to fail for the reason it names.
   */
  readonly environment: NodeJS.ProcessEnv;
}

export async function driveRun(options: RunOptions): Promise<RunOutcome> {
  const { runDirectory, ceilings } = options;
  const environment = await sessionEnvironment(runDirectory);

  const started = Date.now();
  const stopped = new AbortController();
  let wallClockReached = false;
  const timer = setTimeout(() => {
    wallClockReached = true;
    stopped.abort(new Error("the wall-clock ceiling"));
  }, ceilings.wallClockMs);
  // Everything a run produced is on disk by the time the ceiling fires, so a failure stays readable
  // afterwards — it is only the process that goes.
  timer.unref();

  // The input stream, held open until the run is over. Closing it is what ends the session.
  const input = holdInput(options.command);
  const turns = readTurns();

  const stderr: string[] = [];
  const session = query({
    prompt: input.messages,
    options: {
      cwd: options.cwd,
      // User and project settings and nothing else. User scope is the run's own configuration
      // directory — the marketplaces, the install and the three options it wrote; project scope is
      // the clone's, which is how a fixture tells the plugin what its repository's conventions are.
      // The contributor's own machine settings are never a source, and neither are this
      // repository's.
      settingSources: ["user", "project"],
      // The measured arrangement, and the reason a question can reach the responder at all: the
      // callback is what the host asks when it has an `AskUserQuestion` to put and no human to put
      // it to.
      permissionMode: "bypassPermissions",
      canUseTool: turns.counting(options.canUseTool),
      // Pinned rather than inherited, for the reason beside the two constants: an orchestrator and
      // a sweep that take the machine's default make two runs of one test two measurements.
      model: RUN_MODEL,
      effort: RUN_EFFORT,
      // What a run REASONED, and not only what it did. `display` defaults to `omitted` on the models
      // these runs use, which writes every thinking block to the **session record** with its text
      // empty and an encrypted signature in place of it — so a record says which files an agent
      // opened and never why it opened them. `summarized` is what puts prose there instead, and it
      // reaches a **dispatch**'s own record as well as the orchestrator's, which is the half that
      // matters: the writers and a **sweep** are where the reasoning worth reading is. Verified on a
      // throwaway session that dispatched a sub-agent, both records carrying text and no empty
      // block. Two things it is not. It is not the raw reasoning — no model exposes that, and a
      // summary is what the provider returns. And it is not free: the summary is output tokens, so
      // a figure taken after this line is a little above one taken before it, and the pair recorded
      // in `docs/specs/the-interview-stops-reading/spec.md` was measured without it.
      thinking: { type: "adaptive", display: "summarized" },
      // The whole ceiling, because this figure is fixed here and can only ever be about the session:
      // what is spent beside it is not the session's to know, and the watch below is what holds the
      // pair of them to the same ceiling.
      maxBudgetUsd: ceilings.spendUsd,
      abortController: stopped,
      env: environment,
      stderr: (data: string) => {
        for (const line of data.split("\n")) {
          if (line.trim() === "") continue;
          stderr.push(line);
          if (stderr.length > STDERR_LINES_KEPT) stderr.shift();
        }
      },
    },
  });

  let result: Extract<SDKMessage, { type: "result" }> | undefined;
  let resultsSeen = 0;
  let streamFailure: unknown;
  let lastHeardFrom = Date.now();

  /**
   * The ceiling held against the run AND what was spent beside it, while there is still a run to
   * stop.
   *
   * The session reports its running total on every result, so this figure moves at the end of each
   * turn and stands still inside one — it is as tight as anything watching from outside can be, and
   * the SDK's own `maxBudgetUsd` is what covers a single turn running away. What this one catches is
   * the pair: a run at nine tenths of the ceiling with a responder answering rounds beside it.
   */
  let spendCeilingReached = false;
  const holdSpendBetweenThem = (): void => {
    if (spendCeilingReached) return;
    if ((result?.total_cost_usd ?? 0) + options.spentElsewhere() <= ceilings.spendUsd) return;
    spendCeilingReached = true;
    stopped.abort(new Error("the spend ceiling"));
  };

  // Silence is the backstop: a run that has reported at least once and then said nothing at all
  // for the grace period is over, whatever its report happened to say. The spend is watched on the
  // same beat, because what is spent beside the run moves while the run itself says nothing.
  const watch = setInterval(() => {
    if (result !== undefined && Date.now() - lastHeardFrom >= IDLE_GRACE_MS) input.close();
    holdSpendBetweenThem();
  }, WATCH_POLL_MS);
  watch.unref();

  try {
    for await (const message of session) {
      lastHeardFrom = Date.now();
      turns.read(message);
      if (message.type !== "result") continue;
      result = message;
      resultsSeen += 1;
      holdSpendBetweenThem();
      const report = message.subtype === "success" ? message.result : "";
      const ended = turns.end(report);
      if (await options.finished?.(report) === true) {
        input.close();
        continue;
      }
      // The text path, for a refine run alone. A turn that met the rule is handed to the seat, and
      // what it types back is the human's next turn. Where it says nothing was asked, nothing is
      // typed and the silence backstop above ends the run.
      if (options.answerTextRound === undefined || !ended.waitingOnTheHuman) continue;
      const reply = await options.answerTextRound(ended.prose, stopped.signal);
      if (reply === null || stopped.signal.aborted) continue;
      turns.humanSpoke();
      input.type(reply);
      // The seat's own thinking time is not the run's silence.
      lastHeardFrom = Date.now();
    }
  } catch (error) {
    // The host raises after reporting a run it stopped itself — a budget it reached arrives as a
    // result and then as a throw. The result is the better of the two, so it wins where there is
    // one.
    streamFailure = error;
  } finally {
    clearTimeout(timer);
    clearInterval(watch);
    input.close();
  }

  const elapsedMs = Date.now() - started;
  const spentUsd = (result?.total_cost_usd ?? 0) + options.spentElsewhere();
  if (wallClockReached) {
    throw new CeilingReached("wall-clock", minutes(ceilings.wallClockMs), {
      elapsedMs,
      spentUsd,
      detail: `it had reached ${await options.progress()}, ` +
        `${result === undefined ? "still going" : `at ${result.num_turns} turns`}, when it was ` +
        `stopped. Its session records are in ${runDirectory.configDir}.`,
    });
  }
  if (spendCeilingReached || result?.subtype === "error_max_budget_usd") {
    // Two ways to arrive and they are worth telling apart: the host stops a SESSION that reached the
    // ceiling on its own, and the harness stops a run whose spend and the harness's own beside it
    // passed it between them.
    const stoppedBy = spendCeilingReached
      ? `the harness stopped the run: what the session had spent and what was spent beside it ` +
        `passed the ceiling between them`
      : `the host stopped the run itself`;
    throw new CeilingReached("spend", `$${ceilings.spendUsd}`, {
      elapsedMs,
      spentUsd,
      detail: `${stoppedBy}. It had reached ${await options.progress()}, ` +
        `${result === undefined ? "with no turn reported" : `at ${result.num_turns} turns`}. Its ` +
        `session records are in ${runDirectory.configDir}.`,
    });
  }
  if (result === undefined) {
    throw new Error(
      `the run never finished, so there is nothing to assert about what it produced. This is the ` +
        `harness or the host failing rather than a finding about the plugin.` +
        `${streamFailure === undefined ? "" : `\n  cause: ${String(streamFailure)}`}` +
        `${stderr.length === 0 ? "" : `\n  stderr: ${stderr.join("\n    ")}`}`,
    );
  }

  return {
    resultSubtype: result.subtype,
    report: result.subtype === "success" ? result.result : "",
    costUsd: result.total_cost_usd,
    durationMs: elapsedMs,
    resultsSeen,
    backgroundTasks: turns.backgroundTasks(),
    numTurns: result.num_turns,
    sessionId: result.session_id,
    stderr,
    environment,
  };
}

/** The input stream a session reads, and the two things the harness ever does to it. */
interface HeldInput {
  readonly messages: AsyncIterable<SDKUserMessage>;
  /** the human's next turn, typed into the held input. Typed after `close`, it reaches nobody */
  type(text: string): void;
  /** the end of the input, which is what ends the session */
  close(): void;
}

/**
 * The command first, then whatever the human's seat types, held open until it is closed.
 *
 * Held open for the reason the header gives. The queue is what lets a reply to a question round
 * asked in text reach the same session as the human's next turn, rather than a session of its own.
 */
function holdInput(command: string): HeldInput {
  const typed: string[] = [];
  let open = true;
  let wake: (() => void) | undefined;
  const nudge = (): void => {
    const waiting = wake;
    wake = undefined;
    waiting?.();
  };
  const turn = (text: string): SDKUserMessage => ({
    type: "user",
    message: { role: "user", content: text },
    parent_tool_use_id: null,
  });
  async function* messages(): AsyncGenerator<SDKUserMessage> {
    yield turn(command);
    for (;;) {
      const next = typed.shift();
      if (next !== undefined) {
        yield turn(next);
        continue;
      }
      if (!open) return;
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  }
  return {
    messages: messages(),
    type(text) {
      if (!open) return;
      typed.push(text);
      nudge();
    },
    close() {
      open = false;
      nudge();
    },
  };
}

/** One turn end, as the rule for a question round asked in text reads it. */
interface TurnEnd {
  /** no dispatch in flight, no `AskUserQuestion` unanswered, nothing naming the hand-over call */
  readonly waitingOnTheHuman: boolean;
  /** the main thread's own prose since the human last spoke: what the seat is handed to read */
  readonly prose: string;
}

/** The background-task events a run's stream delivered, by kind. */
export interface BackgroundTaskEvents {
  /** `background_tasks_changed`: the level the in-flight reading replaces its count with */
  readonly changed: number;
  /** the most dispatches that level ever counted in flight at once */
  readonly mostInFlight: number;
  /** `task_started` and `task_notification`, the edges the level is read instead of */
  readonly started: number;
  readonly notified: number;
}

/** What the driver reads off the stream as it passes, to apply that rule at each turn end. */
interface TurnReading {
  /** the permission callback, wrapped so a tool question still waiting on it is counted */
  counting(canUseTool: CanUseTool): CanUseTool;
  read(message: SDKMessage): void;
  /** the turn that just ended, read against the rule. The next turn's prose starts empty */
  end(report: string): TurnEnd;
  /** the human typed: their seat's next read starts from what the run says after this */
  humanSpoke(): void;
  /** every background-task event read so far */
  backgroundTasks(): BackgroundTaskEvents;
}

/**
 * The rule for a question round asked in text, read off the stream (a-question-round-may-be-plain-
 * text). Each clause is read where the stream carries it, and the session records are never read.
 *
 * - **A dispatch in flight** is read from the host's `background_tasks_changed`, the level of live
 *   background work. The SDK's own guidance is to replace the set with each payload rather than
 *   pair `task_started` with `task_notification`, so a missed edge cannot wedge a stale entry, and
 *   that is what this does. A put-back continue is in it too: the host registers a resumed agent as
 *   background work. Two kinds of entry are left out. An `ambient` one is housekeeping rather than
 *   activity, by the SDK's own definition. One a dispatched agent launched, which carries a
 *   `parent_task_id`, wakes that agent and not the **orchestrator**, so it cannot be what the turn
 *   ended to wait for. Anything else the main thread left running counts, whatever its kind,
 *   because its notification is what wakes the run.
 * - **An `AskUserQuestion` unanswered** is a permission callback for one that has not returned. A
 *   question round asked through the tool is answered inside the callback before the turn can go
 *   on, so at a main-thread turn end this is all but always clear. It is counted rather than
 *   assumed.
 * - **Naming the hand-over call** is looked for in every text the main thread wrote this turn, and
 *   in the report.
 *
 * "Since the human last spoke" runs from the command, from a reply the seat typed, and from the
 * answer to a main-thread `AskUserQuestion`, whose tool result the stream carries in order.
 * A dispatch's own prose is never in it: only messages with no parent tool use and no agent id are
 * the main thread's.
 */
function readTurns(): TurnReading {
  let inFlight = 0;
  const events = { changed: 0, mostInFlight: 0, started: 0, notified: 0 };
  let toolQuestionsWaiting = 0;
  const askedThroughTool = new Set<string>();
  let sinceHumanSpoke: string[] = [];
  let thisTurn: string[] = [];

  return {
    counting(canUseTool) {
      return async (toolName, input, options) => {
        if (toolName !== ASK_TOOL) return canUseTool(toolName, input, options);
        toolQuestionsWaiting += 1;
        try {
          return await canUseTool(toolName, input, options);
        } finally {
          toolQuestionsWaiting -= 1;
        }
      };
    },
    read(message) {
      if (message.type === "system" && message.subtype === "background_tasks_changed") {
        inFlight = message.tasks.filter(
          (task) => task.ambient !== true && task.parent_task_id === undefined,
        ).length;
        events.changed += 1;
        events.mostInFlight = Math.max(events.mostInFlight, inFlight);
        return;
      }
      if (message.type === "system" && message.subtype === "task_started") {
        events.started += 1;
        return;
      }
      if (message.type === "system" && message.subtype === "task_notification") {
        events.notified += 1;
        return;
      }
      if (message.type === "assistant") {
        if (message.parent_tool_use_id !== null || message.agent_id !== undefined) return;
        for (const block of message.message.content) {
          if (block.type === "text" && block.text.trim() !== "") {
            sinceHumanSpoke.push(block.text);
            thisTurn.push(block.text);
          } else if (block.type === "tool_use" && block.name === ASK_TOOL) {
            askedThroughTool.add(block.id);
          }
        }
        return;
      }
      if (message.type === "user") {
        if (message.parent_tool_use_id !== null || typeof message.message.content === "string") {
          return;
        }
        for (const block of message.message.content) {
          if (block.type !== "tool_result" || !askedThroughTool.delete(block.tool_use_id)) continue;
          sinceHumanSpoke = [];
        }
      }
    },
    end(report) {
      const namesHandOver = [...thisTurn, report].some((text) => text.includes(BUILD_COMMAND));
      thisTurn = [];
      return {
        waitingOnTheHuman: inFlight === 0 && toolQuestionsWaiting === 0 && !namesHandOver,
        prose: sinceHumanSpoke.join("\n\n"),
      };
    },
    humanSpoke() {
      sinceHumanSpoke = [];
    },
    backgroundTasks() {
      return { ...events };
    },
  };
}

/**
 * What a run left in its own configuration directory: one record per session, and one per
 * **dispatch**.
 *
 * Every agent the run dispatched wrote its own, beside the orchestrator's, because the whole
 * configuration directory belongs to this run. That is what makes a failure inside one writer
 * readable rather than inferred from its report — and it is only true because the directory is per
 * run, so nothing here has to work out which of a contributor's sessions was this one.
 */
export interface SessionRecords {
  readonly root: string;
  /** one per session: the orchestrator's, and the harness's own agents' */
  readonly sessions: readonly string[];
  /** one per dispatched agent */
  readonly dispatched: readonly string[];
}

export async function readSessionRecords(runDirectory: RunDirectory): Promise<SessionRecords> {
  const root = join(runDirectory.configDir, "projects");
  const sessions: string[] = [];
  const dispatched: string[] = [];
  let entries: string[];
  try {
    entries = await readdir(root, { recursive: true });
  } catch {
    return { root, sessions, dispatched };
  }
  for (const entry of entries) {
    if (!entry.endsWith(".jsonl")) continue;
    if (entry.includes("subagents")) dispatched.push(entry);
    else sessions.push(entry);
  }
  return { root, sessions, dispatched };
}
