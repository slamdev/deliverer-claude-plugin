/**
 * **Replay**: point this at a finished **run**'s records and it writes that run's **debrief**
 * (run-observation ticket 03; D13, D15, D16, D17 and D24).
 *
 * ```
 * CLAUDE_PLUGIN_DATA=<the plugin's data directory> node plugin/mcp/observer/debrief.ts <record>.jsonl
 * ```
 *
 * **This is the seam every ticket after it is verified at, and it is what the scripted backend is
 * to the review**: no model, no host, no forge and no money, the same answer every time. With
 * nothing judging — which is what this command does unless it is asked otherwise — one command
 * exercises ticket 02's distillation and its cap, this ticket's extent and header, D15's footer,
 * D20's third refusal and the debrief writer, for free. CONTRIBUTING § What CI does not check
 * carries the procedure beside the scripted backend's.
 *
 * **`--judge` runs the other half** (run-observation tickets 05 and 06), and it is the one thing
 * here that spends money: a **dispatch note** per dispatch on a cheap tier — up to thirteen of them
 * — and then one long-context reading of the whole **trace** and every note together, on the
 * identity the owner's **environment file** names — the same variable a live observation reads, so
 * this route exercises the path users get — producing the **defect**s a maintainer actually wants. It
 * answers the only question the judging half has — whether the observer finds what a human found by
 * hand — and it is a deliberate paid run rather than something a contributor reaches by accident.
 * The two paths are the same code and the same document; what differs is whether anything read it.
 * There is no flag for the notes alone: D9 keeps depth out of the owner's hands, so the split is
 * between judging and not judging and nothing finer.
 *
 * **It writes beside what is already there and removes nothing** (D19). A second replay of one run
 * lands as `debrief-2.md`, byte for byte identical to the first: the content is deterministic and
 * only the name moves. **That determinism holds on the path where nothing judges**, which is the
 * one tickets 02 and 03 are verified at. A judging replay calls a cheap model per dispatch and a
 * long-context one once, so no debrief it writes can reproduce byte for byte — and its notes land
 * beside any earlier set rather than on top of them, under an ordinal of their own that the debrief
 * names by path.
 *
 * Two callers, exactly as `./distil.ts` has two: a contributor at a terminal, and the **observer**
 * once it exists, which imports `debriefRun` so that what a user gets and what a contributor can
 * reproduce are the same code rather than two renderings of one idea.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stringField, type RecordFile } from "./records.ts";
import { formatDuration, type Trace } from "./trace.ts";
import { DATA_DIRECTORY_ENV, distil, type DistilledFrom } from "./distil.ts";
import { resolvePluginCommit } from "./plugin-commit.ts";
import { synthesisJudge } from "./judge.ts";
import { epicName, runFactsOf, runSkills, type RunFacts } from "./run-facts.ts";
import {
  NOTHING_JUDGED,
  writeDebrief,
  type DebriefInput,
  type DebriefStatus,
  type DebriefWriter,
  type Judging,
  type WrittenDebrief,
} from "./debrief-file.ts";

export type DebriefOutcome =
  /** the run was found, its trace is on disk and its debrief is beside it */
  | {
      readonly kind: "written";
      readonly trace: Trace;
      readonly facts: RunFacts;
      readonly tracePath: string;
      readonly written: WrittenDebrief;
      /** what the judging half contributed, so a caller can report it without re-reading the file */
      readonly judging: Judging;
      /**
       * What this debrief was rendered from, and how far into the session's record that reading
       * got (observer-debrief-defects ticket 06). The live observer re-renders the debrief it
       * already has from these when the record stops being readable — there is no record left to
       * read it again from — so that the file says the observation stopped early, at which entry.
       */
      readonly input: DebriefInput;
      readonly lastRead: LastEntryRead;
    }
  /** the record holds no deliverer run, so there is no trace and no debrief — an answer, not a
   *  failure */
  | { readonly kind: "no-run"; readonly reason: string }
  /** the caller's `writeWhen` held this reading back, so nothing was put on disk */
  | {
      readonly kind: "held";
      readonly trace: Trace;
      /**
       * What this reading read, even though none of it reached disk
       * (the-observation-reports-the-whole-run ticket 03; D5).
       *
       * **A reading held back is still a reading**, and the live **observer** decides the run's
       * lifecycle on one: `./observer.ts` suspends the idle bound while the run is **waiting**, and
       * the only place a pending question exists is here. Answering `held` with the trace alone made
       * that state unreachable for exactly the run that has not named its **epic** yet — a
       * refinement's whole grilling phase, which is where every long wait is.
       *
       * `undefined` only where the facts themselves could not be built: nothing was going on disk
       * either way, so a second read of the record that fails leaves this a courtesy the caller does
       * without rather than a failure it has to handle.
       */
      readonly facts?: RunFacts;
      readonly reason: string;
    }
  /** nothing could be read, or there is nowhere to write */
  | { readonly kind: "refused"; readonly reason: string };

/** The last entry of the session's own record a reading got to, 1-based as the extent counts. */
export interface LastEntryRead {
  readonly entry: number;
  readonly at: string | undefined;
}

/** What a judge is handed: the whole run, mechanically read, and nothing else. */
export interface JudgingInput {
  readonly trace: Trace;
  readonly facts: RunFacts;
}

/**
 * What the judging half contributed, either as an answer or as the thing that produces one.
 *
 * **The function form is the seam tickets 05 and 06 land on**, and it exists because a judge needs
 * the trace and the facts — which are built here — before it can say anything. Passing an answer
 * is what replay does, since replay's answer is D17's and needs no input at all.
 */
export type JudgingSource = Judging | ((input: JudgingInput) => Promise<Judging>);

export interface DebriefOptions {
  readonly recordPath: string;
  readonly dataDirectory: string;
  /** what the judging half contributed; the default is the facts-only path D17 settles */
  readonly judging?: JudgingSource;
  /**
   * How the pair of files is put on disk (run-observation ticket 04). The default is replay's —
   * beside whatever is already there, rewriting nothing — and the live **observer** passes
   * `refreshDebrief`, which keeps exactly one current for the run it is watching.
   */
  readonly write?: DebriefWriter;
  /** absent means the run is over, which is what a replay always looks at (D23) */
  readonly status?: DebriefStatus;
  /** `./distil.ts`'s gate: `false` puts nothing on disk and answers `held` */
  readonly writeWhen?: (trace: Trace) => boolean;
  /** what the OBSERVER itself lost, as against what the records lost (D29) */
  readonly observationLosses?: readonly string[];
}

/**
 * One run's records in, one debrief out.
 *
 * The trace is distilled first and by the same code `./distil.ts` runs, so what a debrief rests on
 * is the distillation a contributor can produce by hand rather than a second one — and the debrief
 * lands in the same per-run directory, beside it.
 *
 * **The two documents move into place together** (the-observation-reports-the-whole-run ticket 04;
 * D9). The trace is staged under a name of its own and renamed into place only once the debrief and
 * its **identity file** are written, because everything between the two is a window a death can fall
 * into and the window was minutes wide: the judging below is a whole-run synthesis on a long-context
 * model. Before this, a process that stopped in there left a newer trace beside an older debrief —
 * measured, on the run this epic was written from: a trace ending 11:23:52, a debrief whose own
 * **hunch** said the trace it read "run[s] to `[09:24:42]`", and an identity file still saying
 * `finalised: yes`. Now the pair appears together or the previous consistent pair stays.
 *
 * **The path both documents carry is the trace's final one throughout** — `staged.path` is where the
 * rename puts it, never the staging name, which `./trace-file.ts` alone ever sees. A staged name in
 * the debrief would point a maintainer at a file that never exists, which is worse than the
 * inconsistency this closes.
 *
 * **Records that produce no trace produce no debrief**, and the caller is told why. An empty
 * debrief about a session that never ran the plugin would be worse than none.
 */
export async function debriefRun(options: DebriefOptions): Promise<DebriefOutcome> {
  const distilled = await distil(options);
  if (distilled.kind === "held") {
    // Held back means nothing goes on disk — the gate is exactly as ticket 04 left it, staged trace
    // and all — and NOT that the reading is thrown away (ticket 03; D5). The live observer takes the
    // waiting-versus-dead decision off these facts, and a run that has not named its epic yet is the
    // one whose every reading arrives here. Its failure is not the caller's problem: there was
    // nothing on disk to be inconsistent with, and `./observer.ts` treats absent facts as "nothing
    // to suspend the idle bound with", which is the lifecycle it shipped.
    //
    // **What it costs is the facts below, on ticks that were already due**: a held reading now
    // costs what a written one does apart from the write, and the observer's own throttle is what
    // bounds how often either happens. The alternative was the loop asking a second time for what
    // this pass had already worked out, which is a second reading of the whole record set to learn
    // one timestamp.
    let facts: RunFacts | undefined;
    try {
      facts = factsOf(distilled.trace, distilled.from);
    } catch {
      facts = undefined;
    }
    return { ...distilled, facts };
  }
  if (distilled.kind !== "traced") return distilled;
  const { staged } = distilled;

  try {
    const { record } = distilled.from;
    const facts = factsOf(distilled.trace, distilled.from);
    const commit = await resolvePluginCommit({
      inRecords: facts.commitInRecords,
      dataDirectory: options.dataDirectory,
    });
    const source = options.judging ?? NOTHING_JUDGED;
    const judging =
      typeof source === "function" ? await source({ trace: distilled.trace, facts }) : source;
    const lastRead = lastEntryRead(record);
    const input: DebriefInput = {
      trace: distilled.trace,
      facts,
      commit,
      judging,
      tracePath: staged.path,
      status: options.status ?? stoppedEarlyIn(record, lastRead),
      observationLosses: options.observationLosses,
    };
    const written = await (options.write ?? writeDebrief)(options.dataDirectory, input);
    // The debrief and its identity file are on disk, so the trace may be. Last, and only here: the
    // writers above are the ones that put a pair together — `writeDebrief` removes its own debrief
    // where the identity file could not follow it — so nothing before this line is a pair yet.
    await staged.place();
    return {
      kind: "written",
      trace: distilled.trace,
      facts,
      tracePath: staged.path,
      written,
      judging,
      input,
      lastRead,
    };
  } catch (error) {
    // Whatever went wrong between the two writes, the pair already on disk is untouched and this
    // reading leaves nothing of its own behind — including the staged trace (ticket 04; D9).
    await staged.discard();
    throw error;
  }
}

/**
 * One reading's facts, off the records the trace was built from.
 *
 * **The records themselves, and not the trace.** A **trace** is bounded by nothing while a
 * debrief's every figure is bounded by the run, and the excerpt cap is what keeps the facts off the
 * trace: a **round**'s poll payload and the skill preamble naming the plugin's commit are both
 * longer than a large run's cap, so neither survives into it.
 *
 * **The same read the trace was distilled from, and the bounds it settled** (a-question-round-may-
 * be-plain-text review). They were read a second time once, and settled a second time with them;
 * on a file still growing that is two readings of the run, and the trace's question rounds asked in
 * text could then be another reading's than the debrief's. Handed on whole instead, so the trace,
 * the facts and the entry the reading stopped at (ticket 06) are one read.
 *
 * One function for both paths, because a reading held off disk answers with the same facts a written
 * one does (ticket 03; D5) and two ways of building them would let the two disagree about the run.
 */
function factsOf(trace: Trace, from: DistilledFrom): RunFacts {
  return runFactsOf({
    record: from.record,
    dispatchRecords: from.dispatchRecords,
    trace,
    bounds: from.bounds,
  });
}

function lastEntryRead(record: RecordFile): LastEntryRead {
  const last = record.entries.at(-1);
  return { entry: record.entries.length, at: stringField(last, "timestamp") };
}

/**
 * Replay's own "stopped early" (observer-debrief-defects ticket 06): a record that ENDS inside a
 * line is a reading that stopped there, which is what a copy taken mid-write, or a record whose
 * writer died, looks like. Replay carries no status otherwise — a record on disk is a run that
 * stopped — and that is why this applies only where the caller gave none: the live observer reads
 * records the host is still writing, whose tail is mid-line on any tick, and decides its own state.
 * An intact record ends in a newline and gets `undefined`, which renders as it always did.
 */
function stoppedEarlyIn(record: RecordFile, lastRead: LastEntryRead): DebriefStatus | undefined {
  if (record.cutAt === undefined) return undefined;
  return stoppedEarlyAt(
    lastRead,
    `the record ends partway through line ${record.cutAt}, which could not be read`,
  );
}

/**
 * The status of a debrief whose observation stopped early at `lastRead`, and why (ticket 06) — the
 * one builder for both the replay's case above and the live observer's.
 */
export function stoppedEarlyAt(lastRead: LastEntryRead, reason: string): DebriefStatus {
  return {
    state: "stopped early",
    stoppedEarly: { lastEntry: lastRead.entry, lastEntryAt: lastRead.at, reason },
  };
}

/** What the judging half did, for the line the command prints. */
function judgingLine(outcome: Extract<DebriefOutcome, { kind: "written" }>): string {
  const { judging } = outcome;
  const dollars =
    judging.cost.costUsd === undefined ? "spend unknown" : `$${judging.cost.costUsd.toFixed(2)}`;
  // Printed on BOTH paths, because the notes are written before the synthesis runs: a run whose
  // synthesis was refused still had thirteen cheap calls made for it, and a contributor watching
  // this command needs to see them (run-observation ticket 06).
  const notes =
    judging.notes === undefined || judging.notes.attempted === 0
      ? ""
      : `\n  notes: ${judging.notes.written}/${judging.notes.attempted} dispatches read from the ` +
        `inside on ${judging.notes.model}, ` +
        // The cheap half's spend on its own, which the debrief's own header deliberately does not
        // split: a contributor about to judge a thirteen-dispatch delivery is deciding whether to
        // spend, and the two tiers differ by an order of magnitude (run-observation ticket 06). It
        // says "of that" because the figure on the line above already covers both halves, and the
        // paid verification read the two as one sum before the wording said so.
        (judging.notes.spend.costUsd === undefined
          ? "spend unknown"
          : `$${judging.notes.spend.costUsd.toFixed(2)}` +
            (judging.kind === "none" ? "" : " of that")) +
        (judging.notes.path === undefined ? "" : ` → ${judging.notes.path}`);
  // What continuity the reading had, for the contributor watching this command: replaying two runs
  // of one epic in order is how ticket 07 is verified by hand, and the second replay has to be able
  // to say it read what the first left without opening the debrief (run-observation ticket 07).
  const continuity =
    judging.continuity === undefined
      ? ""
      : `\n  continuity: ${judging.continuity.read.length} earlier debrief(s) of this epic read` +
        (judging.continuity.unreadable.length === 0
          ? ""
          : `, ${judging.continuity.unreadable.length} unreadable`) +
        (judging.continuity.elsewhere === 0
          ? ""
          : `, ${judging.continuity.elsewhere} another repository's`) +
        (judging.continuity.hole === undefined
          ? ""
          : ", and this run resumed work none of them covers");
  // What the calls above ran under, PATH AND ALL (one-environment-file ticket 02; D12). This is
  // stdout and not the debrief: the debrief may never carry that path, and this is how a contributor
  // verifying the judging half sees that the file they named is the file that was read.
  const environment =
    judging.modelEnvironment === undefined
      ? ""
      : judging.modelEnvironment.kind === "file"
        ? `\n  environment: ${judging.modelEnvironment.path}, layered over this process's own`
        : `\n  environment: inherited — ${judging.modelEnvironment.why}`;
  if (judging.kind === "none") {
    return `judging: none — ${judging.reason}${notes}${continuity}${environment}`;
  }
  return (
    `judging: ${judging.defectCount} defect(s) on ` +
    `${judging.model ?? "no model named — the provider's own default"} ` +
    `(${judging.servedBy ?? "an unnamed model"}), ${dollars}, ` +
    `read against ${judging.judgedAgainst.source}${notes}${continuity}${environment}`
  );
}

/**
 * One line summarising what was written, for whoever asked for it.
 *
 * It carries the run's own dollars for the same reason the announcement does (ticket 06; D16), and
 * for one more: this is the line a contributor checking the pricing by hand reads the figure off,
 * against their own count from the same record's `usage` fields.
 */
export function summariseDebrief(outcome: Extract<DebriefOutcome, { kind: "written" }>): string {
  const { facts, trace } = outcome;
  const spend = facts.spend.usd;
  return (
    // Both names of a renamed epic, as its debrief's own title gives them (ticket 05).
    `${runSkills(facts, trace) || "unknown skill"} · slug ${epicName(facts, trace)} · ` +
    `${formatDuration(facts.extent.durationMs)} · ` +
    `${spend === undefined ? "spend unknown" : `about $${spend.toFixed(2)}`} · ` +
    `${facts.dispatches.length} dispatches · ` +
    `${facts.rounds.length} rounds ` +
    `(${facts.rounds.map((it) => it.status ?? "unreported").join(", ") || "none"})\n` +
    `  ${facts.ending.kind} · ${facts.human.questionRounds} question rounds · ` +
    `${formatDuration(facts.human.totalWaitMs)} waited on the human\n` +
    `  entries ${facts.extent.firstEntry}–${facts.extent.lastEntry} of the session's record are ` +
    `the run; ${facts.extent.entriesOutside} lie outside it`
  );
}

/* ────────────────────────────────── run by hand ────────────────────────────────── */

const USAGE =
  `usage: ${DATA_DIRECTORY_ENV}=<the plugin's data directory> node observer/debrief.ts ` +
  `[--judge] <path to a session record.jsonl>`;

/**
 * Whether this replay spends money (run-observation ticket 05).
 *
 * **Off by default, and that is the whole of why the free seam survives.** Without it the same
 * records give the same debrief byte for byte, no model is called and nothing is spent — which is
 * what tickets 02 and 03 are verified at and what CONTRIBUTING's replay procedure documents. With
 * it, this command runs the whole feature: one long-context reading of the run, on the identity the
 * owner's **environment file** names — the same variable the live observation reads, and the
 * inherited environment where nothing usable is named — answering the only question the judging half
 * has: whether the observer finds what a human found by hand.
 *
 * It switches judging on and nothing else, and no flag here reaches the model or the depth. The
 * depth is the plugin's (D9); the synthesis's model is the owner's own `code_review_model`, read from
 * the environment by the same variable a live observation reads (one-environment-file ticket 03; D7),
 * so this route exercises that path rather than a second one.
 */
const JUDGE_FLAG = "--judge";

async function main(argv: readonly string[]): Promise<number> {
  const judging = argv.includes(JUDGE_FLAG);
  const rest = argv.filter((it) => it !== JUDGE_FLAG);
  const recordPath = rest[0];
  if (recordPath === undefined || rest.length > 1) {
    process.stderr.write(`deliverer observer: one record path, and only one.\n${USAGE}\n`);
    return 1;
  }
  const dataDirectory = process.env[DATA_DIRECTORY_ENV];
  if (dataDirectory === undefined || dataDirectory.trim() === "") {
    // Required exactly as `./distil.ts` and `../launch.mjs` require it, and for the same reason:
    // the host names this directory, and a second notion of where it is would put a debrief where
    // no observer looks.
    process.stderr.write(
      `deliverer observer: ${DATA_DIRECTORY_ENV} is not set, so the plugin's data directory ` +
        `cannot be resolved and there is nowhere to write a debrief. It is where the host puts ` +
        `this plugin's dependencies and published source.\n${USAGE}\n`,
    );
    return 1;
  }

  const outcome = await debriefRun({
    recordPath: resolve(recordPath),
    dataDirectory,
    // A replay looks at a run that has stopped, so its one reading IS the synthesis's moment —
    // there is no `finalising` to wait for and no second reading to hold an answer for. Every
    // dispatch is therefore noted here, including any the run left in flight, and then the whole
    // run is read once. `beside: true` puts those notes in a file of their own next to whatever an
    // earlier observation left, which is D19's rule holding for the notes as it holds for the
    // debrief; the debrief names the file it rests on.
    judging: judging
      ? (input) =>
          synthesisJudge(dataDirectory, { beside: true })({
            trace: input.trace,
            facts: input.facts,
            finalising: true,
          })
      : undefined,
  });
  if (outcome.kind === "refused") {
    process.stderr.write(`deliverer observer: ${outcome.reason}\n`);
    return 1;
  }
  if (outcome.kind === "no-run") {
    process.stdout.write(
      `no deliverer run in this record, so no trace and no debrief were written.\n` +
        `  ${outcome.reason}\n`,
    );
    return 2;
  }
  if (outcome.kind === "held") {
    // Unreachable from here for the reason `./distil.ts`'s own branch gives — this command passes
    // no `writeWhen` — and kept for the same one.
    process.stderr.write(`deliverer observer: ${outcome.reason}\n`);
    return 1;
  }
  process.stdout.write(
    `${outcome.written.debriefPath}\n  ${summariseDebrief(outcome)}\n` +
      `  ${judgingLine(outcome)}\n` +
      // Only where it applies, so an intact record's output is what it always was (ticket 06).
      (outcome.input.status?.state !== "stopped early"
        ? ""
        : `  observation stopped early: last read at entry ` +
          `${outcome.input.status.stoppedEarly.lastEntry}, so this debrief is not final\n`) +
      `  trace ${outcome.tracePath}\n` +
      `  identity ${outcome.written.identityPath} (never forwarded)\n` +
      (outcome.written.ordinal === 1
        ? ""
        : `  replay ${outcome.written.ordinal}: written beside the ${outcome.written.ordinal - 1} ` +
          `already there, none of which was touched\n`),
  );
  return 0;
}

// Only when this file IS the command. `debriefRun()` is imported by the observer, which must not
// have a process exit code decided for it here.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
