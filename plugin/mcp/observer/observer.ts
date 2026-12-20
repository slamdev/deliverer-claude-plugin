/**
 * The **observer**: it watches one live **run** and keeps that run's **debrief** current
 * (run-observation ticket 04; D1, D3, D22, D23, D25 and D29).
 *
 * **It is a detached process outside the run.** `../../hooks/observe-run.sh` starts it on the
 * prompt that begins a run and never waits for it; the **orchestrator** does not dispatch it, is
 * not instrumented for it, keeps no task for it and never learns it exists. Nothing here can slow,
 * block, edit or fail the run: it holds no lock the run wants, writes nothing the run reads, and
 * its exit code is seen by nobody.
 *
 * **What it reads is what the host was already writing down** — the session record and the
 * per-**dispatch** records beside it — through exactly the code a contributor runs by hand
 * (`./debrief.ts`). One composition, so what a user gets and what can be reproduced from a record
 * on disk are the same thing rather than two renderings of one idea.
 *
 * **Five readings, and they are different claims:**
 *
 *  - *A stage landed* — a per-dispatch record appeared — so the debrief is rewritten at once. In
 *    between, a rewrite is throttled: re-reading a delivery's 6.7 MB of records for every entry
 *    would spend a core for the whole run on a file nobody is reading yet.
 *  - *The session ended* — the `SessionEnd` hook left a signal. That finalises the debrief, which
 *    is the flag D23 makes it, and announces it. It is the surest end there is, and the only one
 *    the observer exits on at once — but not a final one: `claude --resume` brings the same session
 *    back with the same record (PR #18 review), and the next hook event re-arms.
 *  - *The terminal is gone* — nothing has been written anywhere, main record or per-dispatch, for
 *    the idle bound, and the run is not **waiting** on a question it asked. That finalises it too,
 *    and it is a guess where the session's own end is a signal: D23 lets silence be a poor signal
 *    here because getting it wrong costs a label and never the content. So it is reversible — a run
 *    that turns out to be alive un-finalises and carries on.
 *  - *A wait ran out* — the question the run is waiting on was asked longer ago than the wait's own
 *    ceiling (the-observation-reports-the-whole-run ticket 03; D5 and D6). It is the bound above
 *    deferred rather than a fourth idea: nothing is written anywhere while a run waits, which is
 *    exactly what a killed terminal looks like, so the pending question is what tells the two apart
 *    and the ceiling is what still stops a watcher whose terminal really was killed with a question
 *    on screen.
 *  - *A finished run settled* — the freshest reading says `finished` and nothing has been written
 *    anywhere for the settle bound (idp-scaffold-defects, § The finished-and-settled finaliser). A
 *    guess beside the idle bound and the ceiling, never a signal, and reversed exactly as they are.
 *
 * **Those four finalisers are the whole of it, and only the first is a signal.** D23 names session
 * end and the idle bound, ticket 03 adds the ceiling on one wait, and the settled finish is the
 * records' own word weighed against a short silence. The finalise below carries why that reading,
 * once deliberately left out, is one now, and what it measured.
 *
 * **An observer that finalised and exited is started again** (idp-scaffold-defects ticket 02). A
 * run that outlives its observer — finalised on any of the four, `AFTER_FINALISE_MS` gone by or the
 * session ended, the process exited — is observed again on the session's next `Stop` or prompt: the hook reads
 * the marker's state and the `.lock`'s pid, and starts a fresh observer through the same spawn. That
 * one begins where the dead one left off rather than from nothing — the debrief on disk final, and
 * the extent it was finalised on and the answer its judge held read back from `.final-reading` —
 * so it un-finalises exactly when the dead observer would have, finalises again on that same
 * answer, and otherwise leaves the debrief and its announcement alone. `probing` below is that
 * state.
 *
 * **The stop line is best-effort by construction and the prompt line is the guarantee** (D25). The
 * host writes a run's last entry and then fires its `Stop` hooks immediately, so whether this loop
 * has caught up in between is a race it cannot win reliably — which is exactly why the criterion
 * is "prints nothing at all when there is no debrief to name" rather than "always prints". What is
 * never lost is the debrief itself: the announcement waits in the data directory until some hook
 * prints it, including the first prompt of a session started days later.
 *
 * **Failure is never silent** (D29). Anything that stops a debrief being produced is written into
 * `.announce/`, which is the line the human was going to be shown anyway; anything that merely
 * degrades one is written into the debrief's own "what this observation lost" section. What never
 * happens is an error in the session, an exit code that matters, or something the human must act
 * on.
 */
import { readdir, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  clearAnnouncement,
  clearFinalReading,
  clearFinaliseSignal,
  clearMarker,
  finaliseSignalPath,
  readFinalReading,
  SESSION_ENDED_STATE,
  STOPPED_EARLY_STATE,
  writeAnnouncement,
  writeFinalReading,
  writeMarker,
  type Announcement,
  type FinalReading,
} from "./announce.ts";
import { NOTHING_JUDGES_YET, refreshDebrief, type Judging } from "./debrief-file.ts";
import {
  debriefRun,
  stoppedEarlyAt,
  type DebriefOutcome,
  type JudgingInput,
} from "./debrief.ts";
import { synthesisJudge } from "./judge.ts";
import { epicName, runSkills, type RunFacts } from "./run-facts.ts";
import { formatDuration } from "./trace.ts";

/* ────────────────────────────────────── the clocks ────────────────────────────────────── */

/**
 * How often the records' own footprint is looked at. A handful of `stat`s and one directory
 * listing — cheap enough to run for thirty hours, which is what the longest delivery on record
 * would ask of it.
 */
const TICK_MS = bound("DELIVERER_OBSERVER_TICK_MS", 2_000);

/**
 * The floor between two rewrites while a run is merely proceeding.
 *
 * A stage landing jumps this queue, so "rewritten as each stage lands" is literal. What the
 * throttle bounds is the rest: a delivery writes entries continuously, and re-reading its records
 * for each of them would spend a core all run on a file nobody is reading yet.
 */
const REFRESH_THROTTLE_MS = bound("DELIVERER_OBSERVER_REFRESH_MS", 15_000);

/**
 * How long everything has to be silent before the debrief is finalised on the idle bound alone.
 *
 * Generous on purpose, and D23 says why: this is the bound that catches a killed terminal and a
 * `SessionEnd` signal that never landed, and getting it wrong costs a label rather than content. A
 * human thinking about a grilling question for half an hour is what it must not mistake for a dead
 * terminal — and where it does, the run resuming un-finalises it again.
 *
 * **The value is unchanged and the case that comment names is no longer left to the reversal**
 * (the-observation-reports-the-whole-run ticket 03; D5): while the run is **waiting** — its own last
 * act an `AskUserQuestion` nobody has answered — this bound does not fire at all, because the run
 * resuming could not have un-finalised anything. The measured refinement's human thought for 1h56m,
 * the observer finalised at half an hour, watched `AFTER_FINALISE_MS` and exited an hour before they
 * came back; no hook fires for the whole of a wait, so there was no process left to reverse it.
 * `WAITING_CEILING_MS` below is what a killed terminal is caught by instead. A refinement's question
 * asked in text is the same wait (a-question-round-may-be-plain-text ticket 01), read off the same
 * `waitingSince`.
 */
const IDLE_FINALISE_MS = bound("DELIVERER_OBSERVER_IDLE_MS", 30 * 60_000);

/**
 * How long a run may sit **waiting** on one question before the debrief is finalised anyway
 * (the-observation-reports-the-whole-run ticket 03; D6).
 *
 * **Measured from when that question was asked, and deliberately not from the watcher's own
 * lifetime.** `TICK_MS`'s comment above names the longest delivery on record at thirty hours, so a
 * ceiling on how long the observer may live that was short of that would kill a watcher whose run is
 * still going — and this one cannot, because a run that keeps writing is not waiting: every entry it
 * writes is an answer or a later question, and either way this clock starts again or stops.
 *
 * **Why twelve and not thirty.** The longest wait measured on any record is 7,004s — 1h56m over one
 * grilling question — so twelve hours is six times it. It covers an afternoon away from the desk,
 * and it leaves nothing ticking overnight on the machine of somebody whose terminal was killed at
 * five with a question on screen. When it expires the debrief is finalised on exactly the guess the
 * idle bound makes today, in its own wording (`why` below), and the loop exits as it does after any
 * other unsignalled finalise.
 */
const WAITING_CEILING_MS = bound("DELIVERER_OBSERVER_WAITING_MS", 12 * 60 * 60_000);

/**
 * How long a run whose latest reading is `finished` has to be silent before the debrief is
 * finalised on that reading (idp-scaffold-defects, § The finished-and-settled finaliser).
 *
 * **The same silence the idle bound measures, and a far shorter one, because it is weighed with
 * more evidence.** The idle bound has nothing but silence to go on, so it waits out a human thinking;
 * this one also has the run's own records saying every stage completed and the last word was prose,
 * which is what a run returning looks like. The measured delivery returned at 21:32:36 in a session
 * that stayed open, and without this its debrief waited half an hour on the idle bound — and was in
 * fact only got by the human killing the session.
 *
 * **Two minutes, because a run passing through `finished` between two stages is not silent for
 * that long.** Between two stages the orchestrator is writing — a task update, a dispatch, its
 * records growing — and every entry starts this clock again. Where the guess is still wrong, it is
 * reversed exactly as the idle bound's is.
 */
const SETTLE_FINALISE_MS = bound("DELIVERER_OBSERVER_SETTLE_MS", 2 * 60_000);

/**
 * How long the observer keeps watching after finalising on its own reading rather than on a
 * signal. With `RUN_PATIENCE_MS` below this is the whole of "nothing waits forever": a signalled
 * finalise exits at once, every other one exits this long after, and a record that stops being
 * readable exits on the patience instead.
 *
 * **Not the only chance a resumed run has any more** (idp-scaffold-defects ticket 02): a run that
 * resumes after this window gets a fresh observer from the next `Stop` or prompt, and that one
 * probes for this same while before it exits having found the run unmoved.
 */
const AFTER_FINALISE_MS = bound("DELIVERER_OBSERVER_AFTER_FINALISE_MS", 30 * 60_000);

/**
 * How long a record gets to show a run in it at all.
 *
 * The hook starts an observer on the prompt carrying the command, which is BEFORE the run has
 * written a single attributed entry — so "no run here" is the normal first answer and is waited
 * through. A `/deliverer:` command typed and immediately interrupted never produces one, and that
 * is what this bound is for.
 *
 * It bounds the same wait at the other end too: a record that stops being readable once a debrief
 * has been written gets this long to come back, and then the debrief already on disk is announced
 * and the loop stops. Nothing else would ever stop it there — a record that never comes back reaches
 * neither the `SessionEnd` signal nor the idle bound.
 */
const RUN_PATIENCE_MS = bound("DELIVERER_OBSERVER_PATIENCE_MS", 10 * 60_000);

/** How many readings may throw in a row before the observer gives up and says so. */
const MOST_CONSECUTIVE_FAILURES = 5;

/**
 * Every bound above is overridable, and the reason is the same one `e2e-tests` gives for its
 * ceilings: the states this loop has — a killed terminal, an idle bound that fires, a run that
 * resumes after one, a wait that runs out — are otherwise walkable only by waiting half an hour
 * each, and twelve hours for the last of them (D8). CONTRIBUTING's by-hand procedure sets them.
 */
function bound(name: string, fallback: number): number {
  // Unset and set-but-empty both mean "no override", told apart from a real `0` — the distinction
  // `../launch.mjs` and `../server/config.ts` both draw, and for the same reason: `Number("")` is
  // `0`, which here would switch every bound off at once.
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/* ─────────────────────────────────────── the seams ─────────────────────────────────────── */

export interface JudgeInput extends JudgingInput {
  /** true on the last reading of the run, which is the one synthesis's moment */
  readonly finalising: boolean;
  /**
   * true on the first finalise after an un-finalise (ticket 10): the one moment a judge holding an
   * answer may read the run again rather than return it. Whether it does — whether the extent grew
   * past the one its held reading was taken of — is the judge's to ask, in `./judge.ts`'s
   * `owesReading`
   */
  readonly readAgain?: boolean;
}

/**
 * What the judging half contributes to a debrief, asked once per rewrite.
 *
 * **The seam tickets 05 and 06 land on.** `./judge.ts` holds both halves of it: on every rewrite it
 * catches this run's **dispatch note**s up with the dispatches that have finished, on a cheap tier,
 * and answers that nothing has judged the run yet; on the one rewrite where `finalising` is true it
 * reads the whole **trace** and every note together, once.
 */
export type Judge = (input: JudgeInput) => Promise<Judging>;

export interface ObserveOptions {
  readonly recordPath: string;
  readonly dataDirectory: string;
  readonly sessionId: string;
  /**
   * What judges this run. The default is `./judge.ts`'s synthesis, which is the whole point of
   * observing at all; a caller passes one only to observe with no model in play.
   */
  readonly judge?: Judge;
  /** what was already lost before the loop began — an install that never finished, say */
  readonly startupLosses?: readonly string[];
}

export type ObserveOutcome =
  /** a debrief was written and finalised */
  | { readonly kind: "debriefed"; readonly debriefPath: string }
  /** the record never held a run: the command was typed and abandoned, or never really typed */
  | { readonly kind: "no-run"; readonly reason: string }
  /** nothing could be observed, and the human has been told through the line they were owed */
  | { readonly kind: "failed"; readonly reason: string };

/* ─────────────────────────────────────── the loop ─────────────────────────────────────── */

interface Footprint {
  /** size and modification time of everything this run writes, as one comparable string */
  readonly key: string;
  readonly dispatchRecords: number;
}

/**
 * Watch one run to its end.
 *
 * Returns when the run is over and its debrief is finalised, when the record turns out to hold no
 * run, or when something stopped a debrief being produced. It never throws: every path out is one
 * of those three, because the caller is a detached process whose exceptions nobody would ever see.
 */
export async function observeRun(options: ObserveOptions): Promise<ObserveOutcome> {
  /**
   * Where an earlier observer of this session finalised and then exited (idp-scaffold-defects
   * ticket 02). Read once, at the start: it is what this process inherits.
   *
   * Inherited even where a `SessionEnd` signal is already waiting, because the debrief it names is
   * final already: the loop takes a signal that lands on a finalised debrief by marking the session
   * ended and exiting, where an unfinalised one would finalise a debrief that needed nothing, and
   * announce it a second time. The hook removes a stale signal before it re-arms, so one waiting
   * here landed after the spawn.
   */
  const inherited = await readFinalReading(options.dataDirectory, options.sessionId);
  // `beside: false` is the live observer's placement for its **dispatch note**s: it comes back to
  // the one file it has been appending to all run, where a REPLAY of the same run afterwards writes
  // a set of its own beside it (D19). The same split the debrief writer already makes. `held` is
  // the answer the dead observer's judge had, so a later finalise here reuses it as that judge
  // would have rather than paying for the one synthesis twice.
  const judge =
    options.judge ??
    synthesisJudge(options.dataDirectory, { beside: false, held: inherited?.judging });
  const startedAt = Date.now();

  let footprint: Footprint = { key: "", dispatchRecords: -1 };
  let lastActivityAt = startedAt;
  let lastRefreshAt = 0;
  let wasQuiet = true;

  let written: Extract<DebriefOutcome, { kind: "written" }> | undefined;
  /**
   * What the freshest reading of the records read, whether or not it reached disk
   * (the-observation-reports-the-whole-run ticket 03; D5).
   *
   * **Kept apart from `written`, and the whole of the reason is the `writeWhen` gate below.** That
   * gate holds a run that has not named its **epic** yet off disk entirely, so `written` is the last
   * reading that was ALLOWED on disk and not the last one taken — up to a whole `RUN_PATIENCE_MS`
   * older, and older still once a first forced write has stopped every tick from being due. The
   * lifecycle is decided on what the records say now, so it is decided on this.
   */
  let lastFacts: RunFacts | undefined;
  let heldSince: number | undefined;
  /** the first reading that came back unreadable after one had come back written */
  let unreadableSince: number | undefined;
  // An inherited finalise is this process's own from its first tick: the debrief on disk is final,
  // its extent is the one to tell "moved past" by, and the window after it runs from now.
  let finalisedAt: number | undefined = inherited === undefined ? undefined : startedAt;
  let finalisedBySignal = false;
  let extentEnd = inherited?.extentEnd ?? "";
  let dispatchesInRun = inherited?.dispatches ?? -1;
  /** what the last finalise left on disk, kept so the session's end can restate it */
  let finalReading: FinalReading | undefined = inherited;
  let consecutiveFailures = 0;
  /**
   * Whether the debrief on disk is a finalised one this process has not yet seen the run move past
   * (ticket 02). While it is, every reading is taken off disk — `probe` — because the only reading
   * that could be written here is a finalised one, and writing it would rewrite and re-announce a
   * debrief nothing has moved past; and where no answer was held for it, this process's judge would
   * spend a second synthesis on it besides. Everything else is the ordinary loop with `finalisedAt`
   * already set (PR #18 review): a reading whose extent has advanced takes the one un-finalise
   * below, the session's end takes the one late-signal exit, and otherwise the process exits
   * `AFTER_FINALISE_MS` after it started, as the dead observer would have after its finalise.
   */
  let probing = inherited !== undefined;
  /**
   * Whether the run resumed since its last finalise (observer-debrief-defects ticket 10).
   *
   * Set by the un-finalise below — the run gained an own signal past the extent that finalise read
   * — and handed to the next finalise's judge, whichever of the four finalisers that is, then
   * cleared there: one reading per un-finalise, never one on the signal itself. Whether a reading
   * is in fact owed — the extent past the one the held reading was taken of, whatever that reading
   * came to — is asked in one place, the judge's `owesReading`, so a finalise of the same extent
   * pays for nothing. Not written anywhere, because a finalise always follows it in this same
   * process or the observer is gone — and a fresh one re-armed over a finalise asks the same of the
   * answer it inherits.
   */
  let resumedSinceFinalise = false;

  // Written back verbatim while probing, so a probe that exits having found nothing leaves the
  // marker reading as the same finalise — and the next hook event can start another.
  await mark(options, inherited?.state ?? "watching");

  for (;;) {
    const now = Date.now();
    const signalled = await signalArrived(options);
    const seen = await footprintOf(options.recordPath);
    const grew = seen.key !== footprint.key;
    const previousDispatchRecords = footprint.dispatchRecords;
    // A probe has no `written` of its own, and a new dispatch record is the plainest sign there is
    // that the run moved past the debrief it inherited.
    const stageLanded =
      (written !== undefined || probing) && seen.dispatchRecords !== previousDispatchRecords;
    if (grew) lastActivityAt = now;
    // One tick of silence after a change is what makes a finished run readable within seconds of
    // its last entry rather than at the throttle's cadence. It is the difference between the stop
    // line naming a debrief and the next prompt having to.
    const settling = !grew && !wasQuiet;
    wasQuiet = !grew;
    footprint = seen;

    // **The session's own end, landing on a debrief already finalised** (PR #18 review). Before the
    // settle bound this was the rare case — a guess was half an hour of silence, and `SessionEnd`
    // usually beat it — and the finalise block below, which is only entered while the finalise is
    // owed, never saw it: the observer watched on for `AFTER_FINALISE_MS` after its session was
    // gone. Now a finished run settles first, so this is the ordinary way a session ends. The
    // debrief is final and announced already, so nothing is read or rewritten: the reading left on
    // disk is restated as the session's end, and the signal is consumed, so a `--resume` of this
    // same session re-arms an observer that does not take it for a second end.
    if (signalled && finalisedAt !== undefined) {
      if (finalReading !== undefined) {
        finalReading = { ...finalReading, state: SESSION_ENDED_STATE };
        await writeFinalReading(options.dataDirectory, options.sessionId, finalReading).catch(
          () => undefined,
        );
      }
      await clearFinaliseSignal(options.dataDirectory, options.sessionId).catch(() => undefined);
      await mark(options, SESSION_ENDED_STATE);
      return outcomeOf(written, inherited);
    }

    // **A run waiting on its human is not a dead terminal** (ticket 03; D5 and D6). While the
    // freshest reading found the run's own last act to be an `AskUserQuestion` nobody has answered,
    // silence is the run WAITING rather than evidence of anything, so the idle bound is suspended —
    // and nothing is announced either, because nothing is finalised and an unfinalised debrief has
    // always printed nothing at the stop. The ceiling is what still ends a wait that is really a
    // killed terminal, and it is measured from the question's own timestamp rather than from this
    // loop's start, so a watcher that began mid-wait inherits the same deadline.
    //
    // **A refinement's question asked in text is the same wait** (a-question-round-may-be-plain-text
    // ticket 01): `waitingSince` carries the timestamp of the turn that asked it, so everything
    // below reads it exactly as it reads a pending tool question. Unlike a question round asked
    // through the tool, it is a real turn boundary — the `Stop` hook fires as it goes out and the
    // typed answer is a prompt — and the stop finalises nothing and announces nothing because
    // nothing here has finalised.
    //
    // **`lastFacts` and not `written`, and that distinction is the whole of whether any of this
    // fires.** The `writeWhen` gate in `read()` holds a run that has not named its **epic** yet off
    // disk, so on a refinement the readings taken through the entire grilling phase are held — the
    // measured run had no **slug** until 11:59 and asked the question this epic exists for at
    // 09:24:42. Reading the wait off the last WRITTEN debrief there means reading it off a reading
    // taken before the question was asked: the pending question is invisible, `idle` is true, and
    // the finalise proceeds on the one shape it must never fire on. Walked on a record of that
    // shape, with the patience shorter than the idle bound as it ships: `finalised — nothing was
    // written anywhere for the idle bound`, on a record whose last entry is an unanswered
    // `AskUserQuestion`, and the watcher exiting `AFTER_FINALISE_MS` later. The gate is untouched
    // and nothing extra reaches disk (ticket 04; D9) — what changed is that a reading held back
    // still tells this loop what it read.
    //
    // **The facts are as fresh as the silence they are weighed against.** The settling tick below is
    // due one tick after the records stop growing, whatever the throttle is doing, so the last
    // reading of any silence is taken inside it — and a reading that produced no facts at all
    // suspends nothing, exactly as `waitingSince` documents. That is what keeps `idle` and the
    // ceiling gated on the same observed silence rather than on two of different ages.
    //
    // **Both of them are the same silence, and that is deliberate**: `waitedOut` finalises on
    // exactly the guess the bound below makes and never on a run that has written something. The
    // reading it reads the pending question off is as old as the throttle, and `lastActivityAt` is
    // not — so without `silent` here, the tick that saw a record grow would re-finalise on a stale
    // question the human had just answered, which is the reversal under this comment being undone in
    // the case it exists for.
    const silent = now - lastActivityAt >= IDLE_FINALISE_MS;
    const askedAt = waitingSince(lastFacts);
    const waitedOut = askedAt !== undefined && silent && now - askedAt >= WAITING_CEILING_MS;
    const waiting = askedAt !== undefined && !waitedOut;
    const idle = silent && !waiting;
    // The third guess, and the same silence measured against a shorter bound: the freshest reading
    // says the run finished, so what is left to wait for is that it stays that way. `lastFacts` for
    // the reason the wait above uses it, and fresh for the same reason — the settling tick reads the
    // records one tick after they stop growing, so this is never weighed on a stale `finished`.
    //
    // **Never while the run is waiting** (a-question-round-may-be-plain-text ticket 01). A pending
    // `AskUserQuestion` never met it — a run whose last act is a tool call does not close with
    // prose, so it never reads `finished` — but a question asked in text is prose, and a refinement
    // whose stages all read completed can still be asking one: the question round that closes a
    // report's forks, say. Walked on a refinement cut to end on such a turn, this finalised and
    // announced the debrief at the settle bound with the facts saying the run was waiting. A wait
    // that runs out is `waitedOut` above.
    const settled =
      !waiting &&
      lastFacts?.ending.kind === "finished" &&
      now - lastActivityAt >= SETTLE_FINALISE_MS;
    const finalising = signalled || idle || waitedOut || settled;
    const throttleExpired = now - lastRefreshAt >= REFRESH_THROTTLE_MS;
    const due =
      // Only while the finalise is still owed, and that is what keeps the throttle applying
      // afterwards. `idle` cannot go back to false on its own — `lastActivityAt` only moves when
      // something is written — so `finalising` stays true for the whole of `AFTER_FINALISE_MS`, and
      // an unqualified term here made every tick of that window due: with the shipped bounds, some
      // 900 further whole readings of an 11 MB record set, each rebuilding the trace and the facts
      // and rewriting both files, on a machine whose terminal has just been killed. A run that
      // turns out to be alive still un-finalises at once: that is `grew`, `stageLanded` and
      // `settling` below, none of which this touches. `waitedOut` and `settled` cannot go back on
      // their own either, for the same reason — each is that same silence with a test on top.
      (finalising && finalisedAt === undefined) ||
      stageLanded ||
      settling ||
      (grew && throttleExpired) ||
      // Not while probing: a probe never writes, so `written` stays empty for its whole window, and
      // a reading on every throttle of a record nothing is adding to would be 120 of them for an
      // answer the first one already gave. `grew`, `stageLanded` and `settling` still apply.
      (written === undefined && !probing && throttleExpired) ||
      // A record that stopped being readable is re-read on the throttle until it comes back or the
      // patience below runs out. Under the throttle rather than every tick, because the patience is
      // ten minutes and nothing else here needs the record to have changed to notice time passing —
      // and re-reading it is what lets a record that recovers by some route the footprint cannot see
      // (a permission put back) be picked up at all.
      (unreadableSince !== undefined && throttleExpired);

    if (due) {
      lastRefreshAt = now;
      let outcome: DebriefOutcome;
      // `finalisedAt` is carried into every later reading, so a debrief that has been finalised does
      // not lose the flag to the next rewrite. Only the un-finalise below takes it away, and it
      // rewrites the file itself when it does. Held in a name rather than recomputed, because the
      // finalise block needs to know whether the reading it is about to announce already has it.
      // Never while probing, which is a reading off disk and judged by nobody.
      let readAsFinal = !probing && (finalising || finalisedAt !== undefined);
      try {
        outcome = await read(options, judge, {
          finalise: readAsFinal,
          // A run that has been found but has not named its epic yet is held off disk — for one
          // reading or for its whole first minute, which is measured: the delivery this was walked
          // against carried attribution for 1m20s before its first task update. Past the patience
          // it is written under the stand-in, because a run that never creates a task has no
          // better answer and a debrief nobody can find is worth less than an ugly directory name.
          force: heldSince !== undefined && now - heldSince >= RUN_PATIENCE_MS,
          probe: probing,
          readAgain: resumedSinceFinalise,
        });
        consecutiveFailures = 0;
      } catch (error) {
        // A probe that fails leaves a final debrief exactly as it was, so it is no failure of the
        // observation and nothing to tell the human about: the next due tick asks again.
        if (probing) {
          await sleep(TICK_MS);
          continue;
        }
        consecutiveFailures += 1;
        if (consecutiveFailures >= MOST_CONSECUTIVE_FAILURES) {
          const reason =
            `reading this run's records failed ${MOST_CONSECUTIVE_FAILURES} times in a row ` +
            `(${errorText(error)}), so the observer stopped`;
          // A debrief already on disk and not final says so rather than standing as the run's last
          // word (ticket 06). The error text stays out of it: it names paths on this machine.
          if (written !== undefined && finalisedAt === undefined) {
            await stopEarly(
              options,
              written,
              `reading the session's records failed ${MOST_CONSECUTIVE_FAILURES} times in a ` +
                `row, so the observer stopped`,
            );
            await mark(options, `${STOPPED_EARLY_STATE}${reason}`);
          }
          await announce(options, { kind: "failure", reason });
          return { kind: "failed", reason };
        }
        await sleep(TICK_MS);
        continue;
      }

      if (outcome.kind === "held") {
        // The run IS here — it is its epic that is not named yet. Never a reason to give up, and
        // never counted against the patience below, which is about a record with no run in it.
        //
        // **And it was read, so what it read is kept** (ticket 03; D5): this is the only reading a
        // waiting refinement gets for as long as it has no slug, and the wait it is holding is in
        // here and nowhere else. The fallback is for a reading whose facts could not be built at all
        // — it leaves the tick before it standing rather than blanking a wait already in hand.
        lastFacts = outcome.facts ?? lastFacts;
        const movedPast =
          probing &&
          outcome.facts !== undefined &&
          advancedPast(outcome.facts, extentEnd, dispatchesInRun);
        if (!movedPast) {
          // A probe is held by construction, so it says nothing about an unnamed epic.
          if (!probing) heldSince ??= now;
          await sleep(TICK_MS);
          continue;
        }
        // The run moved past the debrief a dead observer finalised: from here this process is the
        // observer that never died. Read again for the disk, not as final, and the reversal below
        // takes it from there exactly as it would for a reading of this process's own. A reading
        // that does not reach the disk leaves the probe standing, and the next due tick asks again.
        const onDisk = await read(options, judge, { finalise: false }).catch(() => undefined);
        if (onDisk?.kind !== "written") {
          await sleep(TICK_MS);
          continue;
        }
        probing = false;
        outcome = onDisk;
        readAsFinal = false;
      }
      if (outcome.kind !== "written") {
        // A probe that cannot read the record leaves the final debrief as it found it, and neither
        // the patience nor the marker below is its to spend: the marker clearing is for a record
        // that never held a run, and this one held the run its debrief is about.
        if (probing) {
          await sleep(TICK_MS);
          continue;
        }
        // A record that stopped being readable AFTER a debrief was written gets the same patience,
        // counted from the first reading that failed rather than from the start — a blip, a rotated
        // file, a directory being moved under it — and then this loop stops with the debrief it
        // already has. Waiting indefinitely was the one hole in "nothing waits forever": a record
        // that never comes back — a cleaned `~/.claude/projects`, a per-run configuration directory
        // torn down, a lasting permission error — left a detached process ticking every tick with
        // no exit at all and never announcing the debrief it did write, since neither `SessionEnd`
        // nor the idle bound is reached from here.
        if (written !== undefined) {
          unreadableSince ??= now;
          if (now - unreadableSince < RUN_PATIENCE_MS) {
            await sleep(TICK_MS);
            continue;
          }
          // **A debrief that was not final says the observation stopped early** (ticket 06), at the
          // last entry its last reading got to and why. It used to keep whatever flag its last
          // reading gave it, and a reading taken between two stages looked as finished as any
          // other (refine #1, #21 and #22). Re-rendered from that reading rather than read again,
          // because the record is exactly what cannot be read. A finalised one earned its label
          // and keeps it: the finalise had read the run, and only the watch for a resume is cut.
          //
          // Only for a record that could not be READ (`refused`), which is the one exit the spec's
          // *Stopped early* names. A record read whole that holds no run, or none this observer may
          // write yet (`no-run`, `held`), is not a reading cut short, and keeps its flag as before.
          // The reason is the debrief's own words, never the reading's, which names the record by
          // its path on this machine (ADR-0018).
          const stoppedEarly = finalisedAt === undefined && outcome.kind === "refused";
          if (stoppedEarly) {
            await stopEarly(
              options,
              written,
              `the session's record could not be read for ${formatDuration(RUN_PATIENCE_MS)}, so ` +
                `the observer stopped`,
            );
          }
          // Announced as the debrief it is, because it is one: on disk, readable, and the last
          // reading of this run there is ever going to be from this process.
          await announce(options, {
            kind: "debrief",
            debriefPath: written.written.debriefPath,
            headline: headlineOf(written),
            noCredential: nothingJudgedFor(written),
          });
          await mark(
            options,
            `${stoppedEarly ? STOPPED_EARLY_STATE : "stopped watching — "}${outcome.reason}`,
          );
          return { kind: "debriefed", debriefPath: written.written.debriefPath };
        }
        // `refused` is a record nothing could read and `no-run` is one that holds no run YET. Both
        // are waited through, because the observer is started on the prompt carrying the command —
        // before the run has written a single entry of its own — and both run out of patience
        // together.
        if (now - startedAt < RUN_PATIENCE_MS) {
          await sleep(TICK_MS);
          continue;
        }
        if (outcome.kind === "refused") {
          await announce(options, { kind: "failure", reason: outcome.reason });
          return { kind: "failed", reason: outcome.reason };
        }
        // Nothing was ever written for this session, so nothing is announced either: a command
        // typed and abandoned is not a failure, and a line about it would be noise. The marker
        // goes, so a real run later in the same session is still observed.
        await clearMarker(options.dataDirectory, options.sessionId);
        return { kind: "no-run", reason: outcome.reason };
      }

      written = outcome;
      lastFacts = outcome.facts;
      heldSince = undefined;
      unreadableSince = undefined;
      /** whether the reading `written` now holds was taken with the finalise flag already set */
      let heldIsFinal = readAsFinal;

      // The run's OWN extent decides whether it resumed, and never the session's: a human typing
      // unrelated work into the same session after their delivery finished is outside the run by
      // `RunFacts`'s own bound, and must not reopen a debrief that is done.
      const extentNow = outcome.facts.extent.endedAt ?? "";
      const advanced = advancedPast(outcome.facts, extentEnd, dispatchesInRun);
      extentEnd = extentNow;
      dispatchesInRun = outcome.facts.dispatches.length;

      if (finalisedAt !== undefined && advanced && !finalisedBySignal) {
        // The run resumed (ticket 10): its next finalise may read it again, which the judge
        // settles against the reading it holds.
        resumedSinceFinalise = true;
        // Reversible by construction (D23): the idle bound is a guess, and a run that turns out to
        // be alive gets its label back rather than a second debrief written beside the first.
        //
        // **This reversal is untouched by ticket 03, and it starts working again as a consequence of
        // ticket 02** (the-observation-reports-the-whole-run; D7). Its whole test is the run's own
        // extent advancing, and while the extent froze at the run's first delegation `endedAt` never
        // moved — so on the measured refinement a watcher that had never died would not have
        // un-finalised at 11:21 either. Ticket 02's fourth own signal is what makes the extent move;
        // nothing here made this fire, and nothing here needed to.
        //
        // The run's own extent advancing is the whole test, and what the records say about
        // themselves is deliberately not part of it: a run that reads `finished` and then writes
        // more is a run that is alive, and gating this on `ending.kind` would refuse the label
        // back in exactly the case the reading is worst at. What the answer already read is then
        // said in the debrief rather than re-read — `./judge.ts` keeps it and `./debrief-file.ts`
        // names its extent, because a second whole-run reading is not a cost a guess may impose.
        //
        // **The one un-finalise, for this process's own finalise and an inherited one alike**
        // (PR #18 review): a probe that finds the run moved past its inheritance comes here with a
        // reading already taken for the disk and not as final, which is the whole of the difference.
        finalisedAt = undefined;
        // The reading a finalise left is a finalise undone, so no observer after this one inherits
        // it.
        finalReading = undefined;
        await clearFinalReading(options.dataDirectory, options.sessionId).catch(() => undefined);
        // Swallowed like every other side effect in this loop, and for the loop's own reason: this
        // function never throws, and the one path it could throw from is the one that exists because
        // the run turned out to be ALIVE — where `../observe.mjs` would turn the exception into
        // "there is no debrief of your run" about a debrief sitting on disk, and stop observing.
        await clearAnnouncement(options.dataDirectory, options.sessionId).catch(() => undefined);
        await mark(options, "watching — a run that had gone quiet resumed");
        // Rewritten at once rather than at the next throttled reading, because between the two the
        // file on disk would be claiming to be final while the observer already knows it is not —
        // where the reading in hand was taken as final, which a probe's never is.
        if (heldIsFinal) {
          const resumed = await read(options, judge, { finalise: false }).catch(() => outcome);
          if (resumed.kind === "written") {
            written = resumed;
            lastFacts = resumed.facts;
            heldIsFinal = false;
          }
        }
      }

      // D23's two finalisers, ticket 03's ceiling on one wait, and a third guess beside those two:
      // the session's own end, the idle bound for the debrief a killed terminal left, the same guess
      // deferred where that terminal was killed with a question on screen — and a run that reads
      // `finished` and then stays silent for `SETTLE_FINALISE_MS` (idp-scaffold-defects, § The
      // finished-and-settled finaliser).
      //
      // **`finished` used to be deliberately not a finaliser, and the grounds for that have been
      // measured away.** It is a READING of the run's own words rather than a signal about the run:
      // true of any moment where every task is completed and the last word is prose, and nothing
      // about a task list forbids a run passing through that shape between two stages — so
      // finalising on it was argued to spend the one synthesis (D9) on part of a run and hold that
      // answer for the rest of it. Two things answer that now. Re-measured over all eleven run
      // records on the machine this was walked against — five refinements and six deliveries —
      // `finished` first reads within twelve entries of the run's own last entry on every one of the
      // ten that reach it at all, and the eleventh never does: the "part of a run" is a dozen
      // entries, not three quarters of one. And the case it guarded — a run that turns out to carry
      // on — is the case the reversal above already covers for the idle bound, unchanged: the run's
      // extent advances, the label comes back, and `./judge.ts` keeps what the earlier answer read.
      // What leaving it out cost was measured too: a delivery that finished in a session left open
      // waited half an hour for its debrief, and its human killed the session to get it.
      //
      // **It is still a guess and never a signal**, so it is reversible and watched for
      // `AFTER_FINALISE_MS` like the idle bound — only `SessionEnd` is a signal. No ADR: a constant
      // and a condition reverse it.
      if (finalisedAt === undefined && finalising) {
        // The answer the judge gave a reading taken as final, and only that one: a non-final
        // answer held for the next finalise would stand in for the synthesis it never was.
        let finalJudging = heldIsFinal ? written.judging : undefined;

        // Nothing is announced naming a debrief that still says the run is going — and the reading
        // above almost always already carried the flag, since it is taken with `finalising ||
        // finalisedAt !== undefined` and this branch is inside `finalising`. So this re-reads only
        // where it does not: the un-finalise above rewrote the file WITHOUT the flag and a
        // `SessionEnd` signal landed on the same tick, which is the whole of that case. Re-reading
        // unconditionally paid a second whole pass over the session record and every per-dispatch
        // record — 11 MB across 16 files on the largest delivery measured — plus a second trace, a
        // second set of facts and a second write of both files, on the one tick of the run that is
        // already the most expensive there is, because the synthesis ran inside the reading above.
        if (!heldIsFinal) {
          const final = await read(options, judge, {
            finalise: true,
            readAgain: resumedSinceFinalise,
          }).catch(() => undefined);
          if (final?.kind === "written") {
            written = final;
            lastFacts = final.facts;
            finalJudging = final.judging;
          }
        }
        finalisedAt = Date.now();
        finalisedBySignal = signalled;
        // Taken by the reading above where one was owed, and never owed twice for one resumption.
        resumedSinceFinalise = false;
        await announce(options, {
          kind: "debrief",
          debriefPath: written.written.debriefPath,
          headline: headlineOf(written),
          noCredential: nothingJudgedFor(written),
        });
        const state = finalisedState(signalled, waitedOut, settled);
        // Every finalise leaves what an observer started after this one exits needs to reverse it
        // as this one would have (ticket 02) — the session's own end too, because `--resume` brings
        // the same session back with the same record (PR #18 review).
        finalReading = {
          state,
          extentEnd,
          dispatches: dispatchesInRun,
          debriefPath: written.written.debriefPath,
          judging: finalJudging,
        };
        await writeFinalReading(options.dataDirectory, options.sessionId, finalReading).catch(
          () => undefined,
        );
        // Consumed, so the end it reported is not read again as the end of a resumed session.
        if (signalled) {
          await clearFinaliseSignal(options.dataDirectory, options.sessionId).catch(
            () => undefined,
          );
        }
        await mark(options, state);
      }
    }

    if (finalisedAt !== undefined) {
      // A signalled finalise exits at once: the session is gone, so nothing is left to watch until
      // a `--resume` brings it back — and that raises a hook event, which re-arms.
      if (finalisedBySignal || Date.now() - finalisedAt >= AFTER_FINALISE_MS) {
        return outcomeOf(written, inherited);
      }
    }

    await sleep(TICK_MS);
  }
}

/* ─────────────────────────────────── one reading of the run ─────────────────────────────── */

async function read(
  options: ObserveOptions,
  judge: Judge,
  how: {
    readonly finalise: boolean;
    readonly force?: boolean;
    readonly probe?: boolean;
    readonly readAgain?: boolean;
  },
): Promise<DebriefOutcome> {
  return debriefRun({
    recordPath: options.recordPath,
    dataDirectory: options.dataDirectory,
    // The live writer: one debrief per run, kept current and staged-and-renamed every time. A
    // replay of this same run afterwards still writes BESIDE it (D19).
    //
    // **Every reading rewrites the pair and not one half of it**
    // (the-observation-reports-the-whole-run ticket 04; D9): `./debrief.ts` stages this reading's
    // trace and renames it into place once this writer has returned, so the trace beside the debrief
    // is always the trace that debrief was written from — including on the reading that runs the one
    // synthesis, which is the minutes-long window the ticket exists for. The `writeWhen` gate below
    // is what keeps an unnamed epic's reading off disk entirely, staged trace and all.
    write: refreshDebrief,
    observationLosses: options.startupLosses,
    status: how.finalise
      ? { state: "finalised" }
      : {
          state: "live",
          note:
            "It is being written by the observer the plugin started beside the run, which is " +
            "still reading the host's own records for it.",
        },
    // Held back until the run has named its epic. Where an observation lives is keyed by the
    // **slug**, and a run that has not yet created a task carries the stand-in — measured at 1m20s
    // into the delivery this was walked against — so without this gate every early reading would
    // leave a whole observation under `unknown-slug/` that nothing ever comes back to. At the
    // finalise, and once the caller has waited long enough, it is written under whatever the slug
    // is by then: a run that created no task at all has no better answer.
    //
    // **Held back is off disk and not thrown away** (ticket 03; D5). `./debrief.ts` answers `held`
    // with the facts that reading built, because the loop's waiting-versus-dead decision is taken on
    // them — and a refinement that has not named its epic yet gets no other kind of reading at all.
    //
    // **A probe is never written** (idp-scaffold-defects ticket 02): it is a fresh observer asking
    // whether the run moved past a debrief already finalised, and `held` answers before anything
    // judges — so asking costs a reading of the records and never a model call.
    writeWhen: (trace) =>
      how.probe !== true && (trace.slugRead || how.finalise || how.force === true),
    judging: (input) =>
      judgeQuietly(judge, {
        ...input,
        finalising: how.finalise,
        readAgain: how.readAgain === true,
      }),
  });
}

/**
 * The judge, with its failures turned into an answer rather than an exception.
 *
 * D29 in one function: judging that fell over degrades the debrief to D17's facts-only shape and
 * says so in the file, and it never costs the debrief itself. `./judge.ts` turns its own failures
 * into that answer already, so what is left for this wrapper is the one it cannot — a judge that
 * throws where none was expected to, which the loop above must never see.
 */
async function judgeQuietly(judge: Judge, input: JudgeInput): Promise<Judging> {
  try {
    return await judge(input);
  } catch (error) {
    return {
      kind: "none",
      reason:
        `The judging half of the observer failed, so this debrief carries its header and its ` +
        `facts alone: ${errorText(error)}`,
      cost: NOTHING_JUDGES_YET.cost,
    };
  }
}

/**
 * When the question the freshest reading found this run **waiting** on was asked, as a clock this
 * loop can measure a ceiling against — and `undefined` where the run is not waiting
 * (the-observation-reports-the-whole-run ticket 03; D5).
 *
 * **Read off the reading the loop already holds, and never by looking at the record again.**
 * `RunFacts` carries it out of the same pass `./run-facts.ts` already matches answers to questions
 * in, so the whole of what a tick costs here is a field access — including on a reading the
 * `writeWhen` gate kept off disk, which is a reading like any other to everything but the disk.
 *
 * Defensive, and the direction matters twice over: facts this loop does not have, and a timestamp it
 * cannot turn into a number, both suspend nothing. The bound they would suspend is the only thing
 * that ever stops a watcher whose terminal is really gone, so either gap leaves the lifecycle as it
 * shipped.
 */
function waitingSince(facts: RunFacts | undefined): number | undefined {
  const at = facts?.human.waitingSince;
  if (at === undefined) return undefined;
  const asked = Date.parse(at);
  return Number.isFinite(asked) ? asked : undefined;
}

/** What a finalised observation ends on: this process's own debrief, or the one it inherited. */
function outcomeOf(
  written: Extract<DebriefOutcome, { kind: "written" }> | undefined,
  inherited: FinalReading | undefined,
): ObserveOutcome {
  if (written !== undefined) return { kind: "debriefed", debriefPath: written.written.debriefPath };
  if (inherited !== undefined) return { kind: "debriefed", debriefPath: inherited.debriefPath };
  return { kind: "no-run", reason: "the run was finalised with no debrief written" };
}

/**
 * Whether a reading has moved past the one recorded — the run's own extent ending later, or more of
 * its own dispatches — which is the whole of the un-finalise's test, for this process's own last
 * reading and for the one a dead observer finalised on alike (ticket 02).
 */
function advancedPast(facts: RunFacts, extentEnd: string, dispatches: number): boolean {
  return (facts.extent.endedAt ?? "") > extentEnd || facts.dispatches.length > dispatches;
}

/* ────────────────────────────────── what the human is told ────────────────────────────── */

/**
 * One line naming the run and how it went, printed above the path in both of D25's lines.
 *
 * **It carries what the run cost in dollars** (the-observation-reports-the-whole-run ticket 06; D16).
 * That is the question that made anybody open a debrief at all, and this line is what a human meets
 * first — so it is answered before they do. An estimate, and the debrief's spend line is where its
 * basis is; unknown where nothing could be priced, which is never a zero.
 */
function headlineOf(outcome: Extract<DebriefOutcome, { kind: "written" }>): string {
  const { facts, trace } = outcome;
  const spend = facts.spend.usd;
  return (
    // Both names of a renamed epic, as its debrief's own title gives them (ticket 05).
    `${runSkills(facts, trace) || "a deliverer run"} · epic ${epicName(facts, trace)} · ` +
    `${formatDuration(facts.extent.durationMs)} · ` +
    `${spend === undefined ? "spend unknown" : `about $${spend.toFixed(2)}`} · ` +
    `${facts.dispatches.length} dispatches · ` +
    `${facts.rounds.length} rounds · ${facts.ending.kind} · ` +
    `${facts.human.questionRounds} question rounds put to you and ` +
    `${formatDuration(facts.human.totalWaitMs)} of the run spent waiting on you.`
  );
}

/**
 * Whether nothing in the debrief just written was judged for want of a credential
 * (one-environment-file ticket 04; D11 and D13).
 *
 * Read off the judging the reading already carries rather than out of the file, which is why
 * `DebriefOutcome` carries it at all: the line is written in the same breath as the debrief, and
 * re-reading a document to learn what the code that wrote it already knew is how the two come apart.
 * `./announce.ts` owns the wording; this is the whole of what it needs.
 */
function nothingJudgedFor(outcome: Extract<DebriefOutcome, { kind: "written" }>): boolean {
  const { judging } = outcome;
  return judging.kind === "none" && judging.noCredential === true;
}

async function announce(options: ObserveOptions, announcement: Announcement): Promise<void> {
  // Deliberately swallowed: a line that could not be written is not worth taking the observer down
  // for, and there is nowhere else to report it that a human would ever look.
  await writeAnnouncement(options.dataDirectory, options.sessionId, announcement).catch(
    () => undefined,
  );
}

/**
 * Rewrites the debrief on disk as an observation that stopped early (ticket 06), from the reading
 * that wrote it: the same trace, facts and judging, so nothing in it moves but its state.
 *
 * Swallowed like the announcement: a debrief that could not be rewritten still stands as it was,
 * and the marker the caller leaves next is what lets the hook start an observer again.
 */
async function stopEarly(
  options: ObserveOptions,
  written: Extract<DebriefOutcome, { kind: "written" }>,
  reason: string,
): Promise<void> {
  await refreshDebrief(options.dataDirectory, {
    ...written.input,
    status: stoppedEarlyAt(written.lastRead, reason),
  }).catch(() => undefined);
}

async function mark(options: ObserveOptions, state: string): Promise<void> {
  await writeMarker(options.dataDirectory, {
    pid: process.pid,
    sessionId: options.sessionId,
    recordPath: options.recordPath,
    startedAt: new Date().toISOString(),
    state,
  }).catch(() => undefined);
}

/**
 * Which of the four finalisers this one was, as the marker's state. The session's end is
 * `SESSION_ENDED_STATE` itself; every other one is a `finalised — ` state of its own. The hook
 * re-arms on all four, `--resume` being what brings an ended session back (PR #18 review).
 *
 * **The ceiling is named apart from the idle bound** (ticket 03; D6). Both are the same guess — that
 * the terminal is gone — but they are reached by different evidence, and a marker saying "nothing
 * was written anywhere" of a run whose last act was a question would claim silence where the answer
 * is that a wait ran out. Nothing else the human meets claims either: the announcement names the
 * debrief and the run, and while a run is waiting there is no announcement at all.
 *
 * **So is the settled finish, and only `SessionEnd` reads as the session ending**
 * (idp-scaffold-defects, § The finished-and-settled finaliser): a settled finish is a guess like the
 * other two, and a human reading the data directory must be able to tell it from the signal.
 */
function finalisedState(signalled: boolean, waitedOut: boolean, settled: boolean): string {
  if (signalled) return SESSION_ENDED_STATE;
  if (waitedOut) {
    return (
      "finalised — the run was waiting on a question nobody answered, for longer than a wait's " +
      "own ceiling — which is what a terminal killed with a question on screen looks like"
    );
  }
  if (settled) {
    return "finalised — the run read finished and nothing was written anywhere for the settle bound";
  }
  return "finalised — nothing was written anywhere for the idle bound";
}

/* ──────────────────────────────── what the records look like ──────────────────────────── */

/**
 * A cheap footprint of everything this run is writing: the main record and every per-dispatch
 * record beside it, by size and modification time.
 *
 * It opens nothing. A delivery's records reach 6.7 MB and this runs every couple of seconds for as
 * long as the run does, so a tick has to cost a handful of `stat`s and never a read.
 */
async function footprintOf(recordPath: string): Promise<Footprint> {
  const sessionId = basename(recordPath).replace(/\.jsonl$/, "");
  const directory = join(dirname(recordPath), sessionId, "subagents");
  let names: readonly string[];
  try {
    names = (await readdir(directory)).filter((it) => it.endsWith(".jsonl")).sort();
  } catch {
    // A run that has dispatched nothing yet has no such directory, which is not a loss.
    names = [];
  }
  const parts = [await footprintOfFile(recordPath)];
  for (const name of names) parts.push(`${name}:${await footprintOfFile(join(directory, name))}`);
  return { key: parts.join(","), dispatchRecords: names.length };
}

async function footprintOfFile(path: string): Promise<string> {
  try {
    const stats = await stat(path);
    return `${stats.size}@${stats.mtimeMs}`;
  } catch {
    return "absent";
  }
}

async function signalArrived(options: ObserveOptions): Promise<boolean> {
  try {
    await stat(finaliseSignalPath(options.dataDirectory, options.sessionId));
    return true;
  } catch {
    return false;
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
