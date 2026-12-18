---
name: releasegate-mcp
description: Run a fail-closed Jira + Confluence Release Safety Gate via ReleaseGate Atlassian MCP before merging or deploying any production change.
---

# ReleaseGate MCP Skill (`relgate`)

Use this skill whenever an AI coding agent is about to merge a release PR, tag a release, or trigger a production deployment tracked in Jira.

## Exposed Forge `rovo:mcp` Actions (`app.rovo.tag: relgate`)
- `evaluate-release-readiness` (`{ "issueKey": "<JIRA-KEY>" }`)
- `audit-runbook-coverage` (`{ "issueKey": "<JIRA-KEY>" }`)
- `record-release-signoff` (`{ "issueKey": "<JIRA-KEY>", "confirmed": true, "note": "<REASON>" }`)

*(Tool names are discovered dynamically from your Atlassian MCP server with the `relgate` app tag.)*

## Mandatory Fail-Closed Workflow

1. **Audit the Jira issue before shipping:**
   Call `evaluate-release-readiness` with `{ "issueKey": "<JIRA-KEY>" }`.
2. **Enforce the verdict strictly (never bypass):**
   - `BLOCKED_MISSING_GATES` (`hardBlocked: true` or `score < 60`): **HALT deployment immediately.** Print every item in `missingItems`, `openBlockerKeys`, and `openSubtaskKeys` for the engineer.
   - `CAUTION_NEEDS_REVIEW` (`score 60–79`, no hard blockers): Pause and ask a human release owner to resolve warnings or record a verified sign-off.
   - `SAFE_TO_SHIP` (`score >= 80` and `hardBlocked: false`): Proceed with deployment and log `ruleHash` + `contentHash` in the release summary.
3. **Verify Confluence runbook coverage:**
   Call `audit-runbook-coverage` with `{ "issueKey": "<JIRA-KEY>" }` to confirm at least one genuine Confluence page is linked and its fetched body contains concrete rollback instructions.
4. **Record verified sign-off (only after explicit human confirmation & cleared blockers):**
   Call `record-release-signoff` with `{ "issueKey": "<JIRA-KEY>", "confirmed": true, "note": "<REASON>" }` **ONLY** after the human user explicitly confirms they want to record release sign-off. The server rejects any call where `confirmed !== true` or where Gates 1–4 have blockers (`preSignOffBlocked`). Approver identity is derived server-side from the authenticated Atlassian user (`api.asUser()`) and bound to `contentHash` in immutable `signoff-event:` Forge KVS records; any subsequent ticket or runbook edit automatically marks the sign-off stale.
