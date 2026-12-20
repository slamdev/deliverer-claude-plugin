# 02 — A round runs in-session by default

Status: resolved

**Blocked by:** 01 — Both routes send the new invocation.

**What to build:** with nothing configured, every **round** of `/deliverer:build` is an **in-session review**:
`code-reviewer` invokes the platform's `code-review` skill with the invocation ticket 01 settled, waits for it, and
reports what it said. The review runs as the session's identity, on the model the build skill dispatched
`code-reviewer` with, and its comments land on the **change request** as before. An owner who sets the new route option
to `delegated` gets today's behaviour unchanged. Settled in `../spec.md` § The route, § `code-reviewer`, § The build
skill and § Options; recorded in ADR-0020.

- [x] A `code_review_route` option exists, takes `in-session` or `delegated`, defaults to `in-session`, and its
      description says what each route runs as, what bounds it, and that a failure on one is never retried on the
      other.
- [x] The build skill passes the route to `code-reviewer` in its dispatch prompt, and on the in-session route
      dispatches it with the Agent tool's `model` set to `${user_config.code_review_model}`.
- [x] An unrecognised route value, or a model value the dispatch refuses, is a round `not started` whose reason names
      the option to fix.
- [x] `code_review_model` defaults to `opus`; its description says the in-session route takes an alias only and that
      `opus[1m]` remains available on the delegated route. `code_review_effort`'s description says it governs both.
- [x] `code-reviewer` on the in-session route invokes the skill once and waits for its completion notification — no
      polling, no clock, no sleep — and keeps `Agent` denied.
- [x] When the review's text says it read nothing, `code-reviewer` invokes it once more; a second such answer is a
      `failed` round whose reason is the review's own words.
- [x] The report gains a `route:` line, loses the `spend:` line on both routes, and reads `none` for `review_id:` and
      `refused ids:` in-session. `completed` carries the review's text verbatim; any other status carries no prose.
- [x] The build skill's **Rounds** section scopes `review_id` and continuing a `code-reviewer` to the delegated route;
      an interrupted in-session round is followed by a cold dispatch. Every other stage is unchanged.
- [x] ADR-0004 and ADR-0007 gain amendments saying they govern the delegated review only; ADR-0010 gains one saying
      the in-session route reads a failure off the review's words.
- [x] The README states Claude Code 2.1.339 as the minimum and describes the route option.
- [x] The build happy-path end-to-end test passes on the default route: two in-session rounds complete, their
      comments land on the change request, and it is **flipped ready**. Its assertions that read review spend or
      poll records are adjusted to the route. Passed on both fixtures on 2026-12-20, Claude Code 2.1.348; every
      review there found nothing, so no run has yet shown a round's comment landing.
