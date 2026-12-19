# 🛡️ ReleaseGate — Fail-Closed Jira + Confluence Release Safety Gate (`Codegeist 2026`)

**Built for Atlassian Codegeist 2026 (`v3.5.0`, Runs on Atlassian eligible):**
- **Demo Video (1:56):** https://youtu.be/sRCsKeui3pI
- **Primary Track:** Apps for Software Teams
- **Bonus Tracks:** Best App with Atlassian MCP (`rovo:mcp` + [`SKILL.md`](SKILL.md)) · Best Rovo Agent (`rovo:agent` + `action`)

---

## 🎯 Why ReleaseGate Exists
Production regressions happen when release checks live in disconnected tools and fail open:
- A Jira issue ships with placeholder acceptance criteria (*"will be added later"*) or without concrete rollback instructions.
- Unresolved blocker links or open subtasks slip past manual review.
- A release gets edited *after* someone already approved it, silently invalidating the sign-off.
- External AI coding agents have no deterministic, user-permission-scoped Atlassian MCP gate to verify whether a Jira issue is safe to deploy.

**ReleaseGate** enforces **5 deterministic, fail-closed release safety gates** inside Jira (`jira:issuePanel`), inside **Atlassian Rovo** (`rovo:agent`), and over **Atlassian MCP** (`rovo:mcp`), using **100% user-delegated permissions (`api.asUser()`)** — zero `api.asApp()` calls anywhere:

1. **Acceptance Criteria & Test Scope (`20 pts`, Hard Blocker)** — requires concrete acceptance/test criteria (`≥ 60 chars`); rejects placeholders like `TBD`, `TODO`, or *"will be added later"*.
2. **Rollback & Recovery Plan (`25 pts`, Hard Blocker)** — inspects Jira description AND live-fetched Confluence runbook bodies (`requestConfluence` v2 storage format), requiring concrete remediation actions and rejecting negated/mention-only phrases (*"Rollback is not required."*, *"We will deploy behind a feature flag."*).
3. **Linked Confluence Runbook / Spec (`20 pts`, Hard Blocker on High/Critical/Unset priority & on any Confluence fetch error)** — validates genuine `https://<tenant>.atlassian.net/wiki/` links, enforces `pageId` consistency, fetches actual v2 storage bodies, and rejects empty pages or spoofed URLs.
4. **Zero Open Blockers & Subtasks (`25 pts`, Hard Blocker)** — surfaces exact `openBlockerKeys` (`blocked by`, `depends on`) and `openSubtaskKeys` using Jira `statusCategory`.
5. **Ownership & Content-Bound Sign-Off (`10 pts`, Hard Blocker on High/Critical/Unset priority)** — requires an assigned release owner plus an `EDIT_ISSUES`-verified human sign-off (`confirmed: true` enforced server-side on MCP/Rovo). Every sign-off is stored as an immutable per-event Forge KVS record (`signoff-event:<issueKey>:<timestamp>:<rand>`) bound to a SHA-256 `contentHash` covering summary, assignee, status, priority, description, open blockers/subtasks, and Confluence title/version/body — **automatically flagged `STALE` and re-blocked if any reviewed field changes!**

---

## 🧪 Judge Testing & Installation Guide (2-Minute Walkthrough)

### Option A — 1-Click Forge Installation (Recommended for Judges)
1. Click the official **[1-Click Production Installation Link (Jira + Confluence)](https://developer.atlassian.com/console/install/21bd68f9-8338-4c9c-89a2-5ee029b7ad20?signature=AYABeNk7OWRtaSuI6SswyBpsbrIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB3bNq%2FZ4uOSjgnBT7nraMxAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJKpCtnOWuu49Zr1ogIBEIA7ZHuPwjLm%2BqP9V8R7fev0ilYiZLtxKIjtzskC5UCaDQN6znEbzLsxejL53qwaGI4AaziYXfXYky7E6AcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEsKzkrOGk6DvUKLjzDjR4YAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMxPPDUULm%2BSw9AsdxAgEQgDu5FtDbW%2BSnSLcpsIWk0B%2BACms4RgFSwPN9vtvnt7%2FbZF4kklAFpJOdB2g%2F%2BQYDZEs%2BdHxueVBhmHsz%2BAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAYL7PqnGKuArS8iIcuS%2FuycAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw6BcCl1557ji7xnbECARCAOzowPlf5eX9FsgJkRFYbhAmxSK87aGkKzJCrUL%2FL%2F3s0WE2Q%2FaZFM3lhCm7YlblR8dUo5lwlPq9i5rvFAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIa5drelKS%2BUmM326Outr7P%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKThDEo3czSdgxk5XN4lxKCD8LAX6dJCcoGlL6M1C7ewMhSyms%2F4T9CstHHUuSY%2FTqvWxKNEVkLgmpYqETtWPKLMOA%3D&product=jira&product=confluence)** (Production `v2.0.0`, Runs on Atlassian eligible).
2. Install **ReleaseGate Safety Gate** into your test **Jira** and **Confluence** site.
3. **Test Scenario 1 (Fail-Closed Block):** Create a High-priority Jira issue with an empty description → open the **ReleaseGate Safety Gate** panel → observe **`BLOCKED_MISSING_GATES`** with the exact remediation checklist and disabled Sign-Off button.
4. **Test Scenario 2 (Full Green + Human Sign-Off):**
   - Add concrete acceptance criteria & rollback instructions to the Jira description (e.g. *"Acceptance criteria: All webhook signature tests pass in staging. Rollback plan: revert release tag and disable STRIPE_ROTATION feature flag."*).
   - Link a non-empty Confluence page containing rollback instructions.
   - Assign yourself → click **Re-Evaluate** → score reaches `90/100` (`BLOCKED_MISSING_GATES` pending human sign-off) and **Record Release Sign-Off** unlocks.
   - Click **Record Release Sign-Off** → verdict turns **`SAFE_TO_SHIP (100/100)`** with SHA-256 `Proof Hash` and immutable KVS audit entry.
5. **Test Scenario 3 (Stale Sign-Off Invalidation):** Edit the Jira issue summary or description → click **Re-Evaluate** → previous sign-off is immediately flagged **`STALE`** and the issue re-blocks (`BLOCKED_MISSING_GATES`) until re-signed.

### Option B — Deploy From Source
```bash
npm install
npm test          # 13/13 deterministic security & invariant tests
forge login
forge register
forge deploy --environment production
forge install --site <your-site>.atlassian.net --product jira --environment production
forge install --site <your-site>.atlassian.net --product confluence --environment production
```

---

## 🤖 Using with Atlassian Rovo & External AI Coding Agents (Atlassian MCP)
1. **In Jira / Confluence (Rovo Agent):** Open **Rovo** → select **ReleaseGate Auditor** → ask *"Audit this Jira issue for release readiness"*.
2. **External MCP Clients (Claude Code, Cursor, Antigravity, etc.):**
   - Enable external MCP access in Atlassian Admin under **Apps → Sites → `<your-site>` → Connected apps → ReleaseGate Safety Gate**.
   - Connect your MCP client to your Atlassian Forge MCP endpoint (`https://mcp.atlassian.com/forge/21bd68f9-8338-4c9c-89a2-5ee029b7ad20`) with OAuth consent.
   - Drop [`SKILL.md`](SKILL.md) into your coding agent so it enforces `evaluate-release-readiness`, `audit-runbook-coverage`, and `record-release-signoff` (which requires explicit server-verified `confirmed: true`) before every merge or deploy.

---

## ✅ Security & Quality Verification
- **13/13** deterministic unit & regression tests passing (`npm test`)
- **0** `forge lint` issues · **Runs on Atlassian** eligible
- **0** `api.asApp()` calls (100% user-scoped `api.asUser()`)
- **2 rounds × 2 independent external cold-eyes security audits:** `0` P0/P1 findings remaining
