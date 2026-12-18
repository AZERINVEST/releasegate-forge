---
name: releasegate-mcp
description: Run a fail-closed Jira + Confluence Release Safety Gate via ReleaseGate Atlassian MCP before merging or deploying any production change.
---

# ReleaseGate MCP Skill (`relgate`)

Use this skill whenever an AI coding agent is about to merge a release PR, tag a release, or trigger a production deployment tracked in Jira.

## Mandatory Fail-Closed Workflow

1. **Audit the Jira issue before shipping:**
   Call `relgate.evaluate-release-readiness` with `{ "issueKey": "<JIRA-KEY>" }`.
2. **Enforce the verdict strictly (never bypass):**
   - `BLOCKED_MISSING_GATES` (`hardBlocked: true` or `score < 60`): **HALT deployment immediately.** Print every item in `missingItems` and `remediationChecklist` for the engineer.
   - `CAUTION_NEEDS_REVIEW` (`score 60–79`, no hard blockers): Pause and ask a human release owner to resolve warnings or record an explicit sign-off.
   - `SAFE_TO_SHIP` (`score >= 80` and `hardBlocked: false`): Proceed with deployment and log `ruleHash` in the deployment summary.
3. **Verify Confluence runbook coverage:**
   Call `relgate.audit-runbook-coverage` with `{ "issueKey": "<JIRA-KEY>" }` to confirm at least one linked Confluence runbook exists and includes rollback steps.
4. **Record verifiable sign-off (only after explicit human confirmation):**
   Call `relgate.record-release-signoff` with `{ "issueKey": "<JIRA-KEY>", "approver": "<NAME>", "note": "<REASON>" }` to store an immutable audit trail in Forge KVS.
