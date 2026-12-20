# 03 — The environment file becomes optional

Status: ready-for-agent

**Blocked by:** 02 — A round runs in-session by default.

**What to build:** a fresh install reviews change requests without naming an **environment file**. Only the
**delegated review** needs one: with none named it refuses every round with a reason naming the option and the route,
and the **observer** falls back to the environment it inherited, as it already does for an unusable file. Settled in
`../spec.md` § Options and § The tools server.

- [ ] `code_review_claude_env_file` is no longer `required`; its description says it authenticates the delegated
      review and observation, that the in-session route never reads it, and what happens without it.
- [ ] Verified by hand before anything else: with the option unset, the host still starts the tools server from the
      plugin's MCP configuration. If it does not, that configuration is changed until it does.
- [ ] A server given no file refuses every `code_review_start` with a reason that says the delegated route needs one
      and names the option — never that the option is required.
- [ ] Observation with no file named runs on the inherited environment and says the file was not named.
- [ ] The README's setup no longer asks for the file, and its troubleshooting describes the delegated route's refusal.
- [ ] ADR-0009 gains an amendment: the file authenticates the delegated review and observation, and is optional.
- [ ] Exercised against the scripted backend: a server with no file refuses a start as above, and the lifecycle
      checks pass unchanged.
