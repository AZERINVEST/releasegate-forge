# ReleaseGate — Fail-Closed Jira + Confluence Release Safety Gate (`Codegeist 2026`)

> **Hackathon:** Atlassian Codegeist 2026 (`$120,000` cash, 33 prizes, Devpost)  
> **Deadline:** **Tue Dec 22, 2026, 12:00 PM PT = Wed Dec 23, 00:00 Baku (UTC+4)**  
> **Primary Track:** **Apps for Software Teams** (`$15K / $8K / $5K`)  
> **Bonus Tracks Stacked (2 × `$1,500` pools, 6 winners each):**
> 1. **Best App with Atlassian MCP** (`rovo:mcp` module + open-source `SKILL.md`)
> 2. **Best Agents — Rovo / Assignable Agents** (`rovo:agent` + `rovo:action` + `rovo:skill`)

---

## 1. The Real Problem Software Teams Face
Engineering teams ship regressions to production not because they lack Jira tickets or Confluence runbooks, but because **release readiness checks are scattered across Jira issues, unlinked Confluence runbooks, and external AI coding agents**:
- A Jira issue moves to *Ready for Release* while still missing a rollback plan, security sign-off, or linked Confluence runbook.
- AI coding agents (Claude Code, Cursor, Antigravity, Codex) connected via MCP have no deterministic, auditable **Release Gate** to verify whether a Jira issue is actually safe to merge/deploy.

---

## 2. What ReleaseGate Does (Clean, Deterministic, Judge-Winning)
1. **Jira Issue Panel (`jira:issuePanel` — UI Kit):**
   - Renders an instant **Release Readiness Score (`0–100`)** and fail-closed verdict (`SAFE_TO_SHIP` / `CAUTION_NEEDS_REVIEW` / `BLOCKED_MISSING_GATES`) directly inside every Jira issue.
   - Evaluates 5 deterministic release gates (Acceptance Criteria, Rollback Plan, Linked Confluence Runbook/Spec, Unresolved Blocker Subtasks, Priority/Owner Hygiene) with 1-click **"Generate Missing Checklist"** and **"Record Gate Sign-Off"** persisted in Forge Storage (`@forge/kvs`).
   - Includes a dedicated **Audit Proof & Telemetry** tab showing every gate check timestamp, rule hash, and pass/fail reason.
2. **Rovo Agent (`rovo:agent` + `rovo:action`):**
   - **ReleaseGate Auditor** Rovo Agent users can invoke in Jira & Confluence (`@ReleaseGate`) to audit any issue key, inspect linked Confluence runbooks, and post a structured Release Readiness Report or block a risky release.
3. **Atlassian MCP Server (`rovo:mcp`) + Open-Source `SKILL.md`:**
   - Exposes 3 crisp MCP tools (`audit_release_readiness`, `verify_runbook_coverage`, `record_release_decision`) via Forge's `rovo:mcp` module so external AI coding agents can run a fail-closed release check before deploying!
   - Ships with an open-source `SKILL.md` in the GitHub repo teaching any AI agent how to call ReleaseGate MCP before every deploy.

---

## 3. 3-Day Execution Plan (Dec 18–21)
- **Day 1 (Dec 18–19):** Create free Atlassian Cloud Developer Site (`go.atlassian.com/cloud-dev`), `forge login`, scaffold & build `ReleaseGate` (`manifest.yml`, deterministic gate engine + 100% unit test coverage, Jira Issue Panel UI, Rovo Agent + Actions, `rovo:mcp` tools + `SKILL.md`).
- **Day 2 (Dec 20):** `forge deploy` + `forge install` onto live Jira & Confluence dev site, verify every flow live + Cold-Eyes Audit! (Also submit `ReplayGuard` on Fireworks!)
- **Day 3 (Dec 21):** Record crisp <4-min voiced YouTube demo showing Jira Panel + Rovo Agent + external MCP call, polish README & screenshots, submit on `codegeist2026.devpost.com` 24h BEFORE the Dec 22 12:00 PT cutoff!
