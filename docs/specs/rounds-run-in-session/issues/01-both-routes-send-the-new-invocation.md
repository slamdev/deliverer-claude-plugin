# 01 — Both routes send the new invocation

Status: ready-for-agent

**Blocked by:** None — can start immediately.

**What to build:** a **delegated review** sends the platform's review the invocation the spec settles for both routes —
the effort tier, nits included, no findings cap, posting requested, the **change request**'s URL — followed by the
measured posting instruction with its two worked examples ("text C" in `../spec.md`, § The invocation, on both routes).
Without those examples GitLab was measured to accept every comment and silently drop its anchoring. The text lives in
one place the **in-session review** (ticket 02) will send character for character.

- [ ] A delegated round's prompt is `<effort> --include-nits --max-findings all --comment <url> <posting instruction>`,
      with the effort omitted when empty, exactly as today's omission works.
- [ ] The posting instruction is text C, one line, character for character as `../spec.md` gives it.
- [ ] No `--fix`, `--include-pre-existing`, `--stack` or `ultra` is ever sent.
- [ ] The comment that records why the posting text is measured is updated to cite the new measurement (anchored,
      resolvable threads on GitLab and inline comments on GitHub) and keeps its rule that an edit needs a fresh one.
- [ ] Nothing in the text conditions behaviour on a forge; the examples are illustrations under ADR-0012.
- [ ] `npm run typecheck && npm run lint` pass in both packages.
