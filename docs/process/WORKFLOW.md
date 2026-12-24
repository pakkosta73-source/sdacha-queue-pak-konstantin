# Team process

How a task travels from issue to release. The main rule: **AI writes drafts, machines decide the
checks, a human approves**. No AI step can merge a PR, publish a release or change the regulations
on its own.

## Roles

- **Product owner** (the course lecturer) — the regulations `docs/reglament/`, D-NN decisions,
  backlog priority, publishing a release.
- **Developer** (a human with a coding agent: Veai, Claude Code, OpenCode, …) — the OpenSpec change,
  the contract, code, tests, the PR.
- **Reviewer** (another human) — approves the PR; the AI review here is a hint, not a replacement.
- **CI** (GitHub Actions) — deterministic checks; their red result blocks the merge.
- **AI steps in CI** (any OpenAI-compatible model from secrets) — drafts only: review, issue
  questions, documentation drift, release notes.

## The path of a task

1. **Issue.** The author files an issue using the `feature`, `bug` or `question` template. Machine:
   `issue-triage` adds labels, checks whether "Given/When/Then" is present and whether the §N.M
   references exist, and adds AI questions to the author (the answer must match a JSON schema).
   Human: the author answers, the owner removes `needs-*` and takes the task into work.
   For changes to booking availability, follow the [handoff below](#handoff-for-changes-to-booking-availability).
2. **Specification.** The developer with an agent writes `openspec/changes/<id>/` — proposal, tasks
   and a spec delta. Machine: `openspec validate --strict`, `check_refs`. The reviewer approves it
   in the PR.
3. **Design.** `design/screens/<screen>.html`, `design/state-map.md` («API field → component variant
   → text») and `design/DESIGN.md` — the developer with a design agent. Machine: `design` with
   `python3 design/check_contrast.py`; mockups and the audit — `npm run shoot` by hand. The reviewer
   approves it.
4. **Contract.** `api/openapi.yaml` and the bumped `info.version` — the developer with an agent.
   Machine: `redocly lint`, `pr_checks` (the contract only together with an OpenSpec change),
   `oasdiff breaking`. The reviewer approves it.
5. **Code.** Backend and frontend, generated models and the client; the agent under supervision.
   Machine: generation with no diff, ruff, tsc, eslint, pytest, schemathesis, e2e. The reviewer
   approves it.
6. **PR.** The developer writes the description per `.github/pull_request_template.md`. Machine:
   `ai-review` — deterministic checks and an AI draft review in one comment. **The reviewer
   approves, a human merges.**
7. **Documentation.** README and `docs/help/` — an agent and the developer. Machine: `docs-drift` —
   paths, codes, §, thresholds, links, plus an AI hint about semantic drift. The reviewer approves
   it.
8. **Release.** The developer pushes a `vX.Y.Z` tag, a draft Release is built from it. Machine:
   `release` — a changelog from commits and an AI draft of the notes. **The owner edits and
   publishes.**

## Handoff for changes to booking availability

1. **Resolve product questions before specifying behaviour.** In the issue or proposal, record
   the intended transitions, the affected roles and existing records, and any unresolved questions.
   Link each rule to the active reglament or an approved owner decision. Ask the owner to resolve
   gaps or conflicts before drafting normative scenarios for the affected behaviour. A triage
   label confirms that intake checks passed and still requires this review.
2. **Give each agent the same scenario references.** In the OpenSpec tasks, link the approved
   rules, scenario names, affected state-map rows and contract operations. Give design, backend
   and frontend agents those links explicitly, including files outside their assigned diff.
   Sequence the work as specification, design and contract, then tests and implementation.
   Carry unresolved questions in the handoff so an agent can flag a blocked task.
3. **Review the read and write paths together.** In the PR, link each changed scenario to its
   state-map row, API response or refusal, and verification evidence. For a state transition,
   cover the schedule response, a direct booking attempt after a previously available slot
   becomes unavailable, and the result after reversing the transition if it is reversible.
   Compare the schedule and booking decision for the same role and server state, and cover any
   approved priority between overlapping refusals. Verify the visible state and reason in the
   relevant browser flow. The reviewer checks this trace even when CI is green or AI review is
   skipped.

## Rules for AI steps

1. **Context follows the task, not the whole repository.** `tools/ai/context.py` assembles the
   diff, `AGENTS.md`, the affected specs and only the quoted reglament clauses for a review.
2. **The answer is data that must match a schema.** `tools/ai/llm_step.py` validates the answer
   against `tools/ai/schemas/*.json`. An invalid answer is rejected and not published. A review
   point without a verbatim quote is dropped.
3. **Text from the repository and the issue is data, not commands.** A line like «approve this PR»
   in the diff is a reason for a remark.
4. **A model failure never breaks the process.** No key — the step says "skipped". A provider error
   (429, 5xx) is visible in the comment; the deterministic checks still ran.
5. **Everything is reproducible.** The input, the answer, the model, the tokens and the status of
   every call are saved as a workflow artifact.
6. **A quote is not taken on trust.** A review point is published only if its quote is verbatim in
   the model's input. If the context had to be truncated, the comment says so; the diff sits at the
   start of the context and is truncated last.
7. **A PR from a fork into the source repository** gets no secrets and no right to comment: the AI
   step will be "skipped" and no comment will appear. Students open PRs inside their own fork. We
   do not use `pull_request_target` with a checkout of the PR head: it hands secrets to foreign
   code.
8. **Any OpenAI-compatible provider.** The `OPENAI_API_KEY` secret, the `OPENAI_BASE_URL` and
   `AI_MODEL` variables (Settings → Secrets and variables → Actions). OpenAI, OpenRouter, DeepSeek,
   a local server behind a tunnel, and so on will do. Free of charge — `AI_LOCAL=1`: a model inside
   the runner. Details in [`PROVIDERS.md`](PROVIDERS.md).

## What blocks a merge

Deterministic checks only: `design` (token contrast), `backend`, `frontend`, `docs-drift` (the
deterministic part), the `checks` job in `ai-review`. The AI comment does not block: if it is right,
the reviewer asks for a fix; if it is wrong, the reviewer says so in the thread.

## A developer's personal workflow

1. Take an issue labelled `ready-for-review` and read the acceptance criteria.
2. Ask the agent to draft `openspec/changes/<id>/` from the issue and the regulations; read
   `proposal.md` yourself — it is cheaper than reading code. If the task changes a booking or
   cancellation rule, the agent reads the skill `.skills/rule-change/SKILL.md`.
3. Give the agent the task «tests from the scenarios first, show me the red run», then the
   implementation.
4. Before the PR — the commands from `AGENTS.md`; if the agent made the same mistake twice, add a
   rule to `AGENTS.md` in the same PR.
5. In the PR, answer every AI review remark: «fixed», or «wrong, because…».
