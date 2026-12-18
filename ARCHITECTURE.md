# ReleaseGate — Architecture (`Codegeist 2026`, v3.4.0)

> **Hackathon:** Atlassian Codegeist 2026 (`$120,000` cash, 33 prizes, Devpost)  
> **Deadline:** **Tue Dec 22, 2026, 12:00 PM PT = Wed Dec 23, 00:00 Baku (UTC+4)**  
> **Primary Track:** **Apps for Software Teams** (`$15K / $8K / $5K`)  
> **Bonus Tracks:** **Best App with Atlassian MCP** (`rovo:mcp` + `SKILL.md`) · **Best Agents — Rovo** (`rovo:agent` + `action`)

---

## Shipped Forge Modules (`manifest.yml`)
1. **Jira Issue Panel (`jira:issuePanel`, UI Kit 2 `@forge/react`):**
   - Evaluates 5 deterministic fail-closed release gates (`src/gateEngine.js`) using user-delegated `api.asUser()` calls.
   - Displays `SAFE_TO_SHIP` (`success`), `CAUTION_NEEDS_REVIEW` (`warning`), or `BLOCKED_MISSING_GATES` (`error`) banner, score (`0–100`), `ruleHash`, `Re-Evaluate` button, fail-closed `Record Release Sign-Off` (requires `EDIT_ISSUES`, disabled when `preSignOffBlocked === true`), and `Recent Audit Proof Runs (Forge KVS)`.
2. **Rovo Agent (`rovo:agent` — `ReleaseGate Auditor`):**
   - Enforces calling `evaluate-release-readiness` and `audit-runbook-coverage` before approving any release, and requires explicit human confirmation plus zero hard blockers before `record-release-signoff`.
3. **Atlassian MCP (`rovo:mcp` — `ReleaseGate MCP`, `app.rovo.tag: relgate`):**
   - Exposes `evaluate-release-readiness`, `audit-runbook-coverage`, and `record-release-signoff` over Atlassian MCP, paired with [`SKILL.md`](SKILL.md) for external coding agents.

## Security & Verification Invariants
- **User-Delegated Authorization (`api.asUser()`):** Zero `api.asApp()` calls; Jira panel `issueKey` comes strictly from Forge `context.extension.issue.key` (never client payload); sign-offs enforce `EDIT_ISSUES` and bind verified Atlassian `accountId` + SHA-256 `contentHash` in an append-only Forge KVS log.
- **Verified Confluence Body Inspection:** Fetches real Confluence v2 page storage bodies (`read:page:confluence`) and fails closed on HTTP/fetch errors or spoofed `/wiki/` URLs.
- **Automated Tests:** `13/13` deterministic engine & security regression tests in `test/gateEngine.test.mjs` (`npm test`).
