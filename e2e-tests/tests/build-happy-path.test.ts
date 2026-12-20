/**
 * The build happy path (end-to-end-tests ticket 03).
 *
 * An **epic** goes in on the default branch of a **throwaway repo**, all ten stages run — two
 * real **rounds** on the default route and both **fix waves** among them — and out comes a
 * **change request** **flipped ready** with its **checks** green. Both bars have to pass: the
 * mechanical assertions, because a fact should never rest on a model's opinion, and the
 * **verifier**, because a delivery of correctly shaped rubbish is exactly the failure a shape-only
 * assertion waves through.
 *
 * Nothing here is scripted. The rounds are real **in-session review**s — the route a run takes when
 * nothing chose another — at the model and effort tier the plugin's own options select, the
 * findings are posted as comments by the reviewer itself, and the fix waves work real unresolved
 * comments.
 *
 * Everything this file touches is the builder and the named matchers. That is the point: a second
 * test for this skill — a different **fixture**, a resumed run — costs a few lines here and no
 * change to the **harness**.
 */
import { test } from "node:test";
import { buildRun, verify } from "../harness/build-run.ts";
import { DEFAULT_CEILINGS, minutes, testTimeout, totalSpend } from "../harness/ceilings.ts";
import {
  assertAgentDispatched,
  assertAssumptionsAdjudicated,
  assertChangeRequestOpened,
  assertChecksGreen,
  assertDebriefWritten,
  assertEveryTicketCommitted,
  assertFlippedReady,
  assertImprovementsAnswered,
  assertNoScriptedBackend,
  assertRoundsCompleted,
  assertRoundsRanInSession,
  assertRefinementCarriedOn,
  assertRunFinished,
  assertSessionRecordsKept,
  assertVerdictPassed,
} from "../harness/matchers.ts";

/**
 * This test runs at the epic's own ceilings, and names them once.
 *
 * A test wanting others changes this line and nothing else: the same ceilings reach the runner's
 * timeout and the run itself, which is what stops a raised ceiling being killed by a timeout that
 * did not hear about it.
 */
const CEILINGS = DEFAULT_CEILINGS;

/** The bar stage 10 waits on, and what this test holds the delivery to. */
const ROUNDS = 2;

/**
 * The fewest agents a delivery of this epic dispatches: one implementer per ticket, then one agent
 * per stage from 2 to 8, with the second round and the second fix wave repeating stages 5 and 6.
 * Stage 9's refresh is not counted: it continues the stage-2 change request creator while that
 * one is still addressable, and a continue keeps no session record of its own.
 */
const DISPATCH_FLOOR = 10;
const WHAT_IT_DISPATCHES =
  "a delivery dispatches an implementer per ticket, a change request creator, an assumption " +
  "reviewer, a spec reviewer, a reviewer per round and a comments addresser per fix wave";

/**
 * One run per **fixture**, the same assertions for each (refine-commits-its-vocabulary ticket 05).
 * One fixture keeps its tracker as files in the repository, and its epic is on the default branch
 * from the moment the repository exists. The other keeps it on the forge's issues, and its
 * throwaway repo is seeded with what a refinement would have left: the issues, the **epic branch**
 * carrying the vocabulary the grilling landed, and the **draft** opened from it. The ceilings are
 * the in-repository fixture's evidence, shared until ticket 06's run gives the other its own.
 *
 * One of them on its own, from `e2e-tests/`:
 * `node --test --test-name-pattern=<fixture> tests/build-happy-path.test.ts`.
 */
const FIXTURES = ["typescript-library", "typescript-library-forge-issues"];

for (const fixture of FIXTURES) {
  test(`a delivery implements an epic and flips its change request ready (${fixture})`, {
    timeout: testTimeout(CEILINGS),
  }, async (t) => {
    const outcome = await buildRun(fixture).withCeilings(CEILINGS).start(t);

    assertNoScriptedBackend(outcome);
    assertRunFinished(outcome);
    assertChangeRequestOpened(outcome);
    // Straight after it, because it is the same question asked of a seeded epic: the one change
    // request is the draft the refinement left, and the branch it delivered on carries the
    // refinement's commit. An in-repository fixture is seeded with neither and is owed nothing.
    assertRefinementCarriedOn(outcome);
    assertEveryTicketCommitted(outcome);
    assertAssumptionsAdjudicated(outcome);
    // Immediately after it, off the same comments and one bar further on: an assumption the
    // adjudication said a better road beat has to carry the wave's answer to that directive.
    assertImprovementsAnswered(outcome);
    assertFlippedReady(outcome);
    assertChecksGreen(outcome);
    // Last of the delivery's own bars, because it is the one read out of prose: a run that failed
    // something the forge could answer for should say so before the harness's own reading is in
    // question (`../harness/report.ts`).
    assertRoundsCompleted(outcome, ROUNDS);
    assertSessionRecordsKept(outcome, DISPATCH_FLOOR, WHAT_IT_DISPATCHES);
    // By name, because the floor above counts records the observer and each review's fork leave
    // beside the run's own, and a delivery that skipped its spec review still clears it.
    assertAgentDispatched(
      outcome,
      "spec-reviewer",
      "every delivery reads its change request against the spec once, before the first round",
    );
    // After the records are known to be there, because this is read out of them rather than out of
    // what the delivery produced: every round ran in-session, each review's fork finished beneath
    // the run, and nothing was polled through the tools server. A run whose rounds took the
    // delegated route would be held to `assertRoundsReportedSpend` instead, off its polls
    // (`../harness/polls.ts`); this one has none, and its review spend is inside the run's own.
    assertRoundsRanInSession(outcome, ROUNDS);
    // The run was observed because the plugin observes runs by default and nothing here switched
    // that off. Shallow on purpose: a debrief exists for this epic and its header names this run.
    assertDebriefWritten(outcome);

    const verdict = await verify(outcome);
    t.diagnostic(`the verifier: ${verdict.summary}`);

    // Reported before the verdict is judged, because ticket 04 publishes measurements where the
    // spec carried estimates and a run that failed its last assertion still cost what it cost.
    t.diagnostic(
      `measured: ${minutes(outcome.run.durationMs)} and ` +
        `$${totalSpend(outcome.spend).toFixed(2)} for the run against a ceiling of ` +
        `$${outcome.spend.ceilingUsd}, plus $${verdict.costUsd.toFixed(2)} for the verdict, for ` +
        `${outcome.epic.tickets.length} tickets, ` +
        `${outcome.changeRequest?.commits.length ?? 0} commits, ` +
        `${outcome.changeRequest?.assumptionComments.length ?? 0} assumptions and ` +
        `${outcome.roundsCompleted ?? "unknown"} rounds`,
    );

    assertVerdictPassed(verdict);

    // Only here, with every assertion passed. A failing run keeps its repository, its branch and
    // its change request, because the change request is the evidence — and a cleanup that fails is
    // reported rather than thrown, because it must never turn a passing test red.
    const uncleaned = await outcome.cleanUp();
    if (uncleaned !== null) t.diagnostic(uncleaned);
  });
}
