# 04 — The debrief sees in-session rounds

Status: ready-for-agent

**Blocked by:** 02 — A round runs in-session by default.

**What to build:** a **debrief** of a run whose rounds were **in-session review**s lists each of them, with its route,
how it ended and an estimated **spend**, as it already lists delegated rounds — and the run's own spend now includes
them. Settled in `../spec.md` § The observer. The record shape below was measured in the prototype:

```
<agent>.forked-skill.marker.json   {"forkedSkill": true, "skillName": "code-review"}
<agent>.meta.json                  {"agentType": "general-purpose", "name": "code-review",
                                    "parentAgentId": "<the code-reviewer dispatch>", "spawnDepth": 2,
                                    "model": "claude-opus-5-5", "finished": true}
```

- [ ] A `code-review` forked skill beneath a `code-reviewer` **dispatch** is recognised as one in-session round.
- [ ] Its status is the `status:` word of `code-reviewer`'s report, verbatim; its spend is the fork's tokens priced
      from the existing rates table and labelled an estimate; its model is the fork's.
- [ ] A run's round list holds both kinds, each naming its route; delegated rounds read exactly as before.
- [ ] Nothing of the review's text or findings reaches the **trace** or the debrief (ADR-0018).
- [ ] Replaying the records of an in-session build run (CONTRIBUTING § Replaying a run's records) — ticket 02's
      end-to-end run will do — produces a debrief listing its rounds as above; replaying a delegated run's records
      produces the same debrief as before.
- [ ] `npm run typecheck && npm run lint` pass.
