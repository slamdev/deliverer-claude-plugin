# A round is an in-session review unless the owner chooses the delegated one

A **round** is performed by the platform's own code review, invoked as a skill from inside the **dispatch** that owns
the round: an **in-session review**. It runs as the identity the **run** already holds, on the model that dispatch was
given, and it is bounded by nothing but the host. The **delegated review** is kept, unchanged in what it is, as a
route the owner selects by option. Neither route ever stands in for the other: a round that fails on one is a failed
round, never a silent retry on the other.

## Grounds

The delegated review existed because the platform's review could not be reached from inside the run that needed it.
That stopped being true: the review is now a skill a dispatch may invoke, and it forks its own reviewer beneath that
dispatch even where the dispatch may not dispatch agents itself. Measured on throwaway change requests on two forges,
an in-session round found every planted defect and posted one resolvable comment per **review finding**, anchored to
its line, at well under a dollar on a small diff.

What it buys is the removal of a whole machine from the default path: no second process, no credential handed to one,
no start-poll-cancel contract, and a round whose tokens are written into the run's own **session record**s, so the
run's own accounting and its **debrief** see the review rather than only the agent that waited on it.

What it costs is everything the server owned. No bound of the server's ends a wedged in-session review, so a wedged
review wedges its dispatch. The identity is the run's, not one the owner named for reviews alone. The model is only
reachable by alias at dispatch, so the long-context form the delegated route defaulted to is not available to it. And
a review that could not read the change request reports that in prose beside a call that succeeded, so whether a round
completed is read from what the review said rather than from a status a server set.

The delegated review is kept because each of those costs is a reason an owner might refuse them: a separate identity
for reviews, server-owned bounds, a model the dispatch cannot name. Keeping it costs the code it already is.

## Consequences

ADR-0004, ADR-0007 and ADR-0009 now govern the delegated review only, and the **environment file** stops being
required: only the delegated review refuses without it, and the **observer** degrades without it as it always has.

The review's own invocation is one string on both routes — the effort tier, nits included, no cap on findings, and
posting requested — followed by an instruction to post through the forge's own CLI. That instruction carries worked
examples, because without them one forge was measured to accept the comments and silently drop their anchoring. The
examples illustrate; they decide nothing (ADR-0012).

A round whose review says it reviewed nothing is retried once inside its dispatch and is otherwise a failed round,
which is ADR-0010's rule — nothing verdict-shaped survives a review that did not complete — read off prose instead of
off a status.
