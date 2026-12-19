# Codegeist 2026 — Devpost Submission Sheet (`ReleaseGate`)

## Project Name
**ReleaseGate**

## Tagline (max 200 chars)
Fail-closed release safety gate for Jira, Confluence, Rovo & Atlassian MCP — deterministic 5-gate auditing, live Confluence runbook checks, and SHA-256 content-bound human sign-off.

## Tracks to Select on Devpost
- **Primary Category:** `Apps for Software Teams`
- **Bonus Prizes:**
  - `Best App with Atlassian MCP`
  - `Best Rovo Agent`

## Links
- **GitHub Repository:** `https://github.com/AZERINVEST/releasegate-forge`
- **Forge Installation Link:** `https://developer.atlassian.com/console/install/21bd68f9-8338-4c9c-89a2-5ee029b7ad20?signature=AYABeNk7OWRtaSuI6SswyBpsbrIAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB3bNq%2FZ4uOSjgnBT7nraMxAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJKpCtnOWuu49Zr1ogIBEIA7ZHuPwjLm%2BqP9V8R7fev0ilYiZLtxKIjtzskC5UCaDQN6znEbzLsxejL53qwaGI4AaziYXfXYky7E6AcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEsKzkrOGk6DvUKLjzDjR4YAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMxPPDUULm%2BSw9AsdxAgEQgDu5FtDbW%2BSnSLcpsIWk0B%2BACms4RgFSwPN9vtvnt7%2FbZF4kklAFpJOdB2g%2F%2BQYDZEs%2BdHxueVBhmHsz%2BAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAYL7PqnGKuArS8iIcuS%2FuycAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw6BcCl1557ji7xnbECARCAOzowPlf5eX9FsgJkRFYbhAmxSK87aGkKzJCrUL%2FL%2F3s0WE2Q%2FaZFM3lhCm7YlblR8dUo5lwlPq9i5rvFAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIa5drelKS%2BUmM326Outr7P%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKThDEo3czSdgxk5XN4lxKCD8LAX6dJCcoGlL6M1C7ewMhSyms%2F4T9CstHHUuSY%2FTqvWxKNEVkLgmpYqETtWPKLMOA%3D&product=jira&product=confluence`
- **Demo Video (YouTube, < 5 min):** `https://youtu.be/sRCsKeui3pI`

---

## Story / Description (Paste into Devpost)

### Inspiration
Production incidents rarely happen because teams forgot to write code — they happen because release readiness checks fail open. A Jira ticket gets merged with *"Acceptance criteria will be added later"*, a linked Confluence runbook is empty or missing concrete rollback steps, an upstream blocker is still open, or someone edits the release scope *after* a tech lead already signed off. Worse, as teams adopt AI coding agents over MCP, those agents have no deterministic, user-permission-scoped safety gate inside Atlassian to verify whether a release is actually safe to ship.

### What it does
**ReleaseGate** is a native **Runs on Atlassian** Forge app that enforces **5 deterministic, fail-closed release safety gates** directly inside Jira (`jira:issuePanel`), inside **Atlassian Rovo** (`rovo:agent`), and over **Atlassian MCP** (`rovo:mcp` + `SKILL.md`):

1. **Acceptance Criteria & Test Scope (`20 pts`, Hard Blocker)** — verifies concrete acceptance criteria / verification steps and rejects placeholders (`TBD`, `TODO`, *"will be added later"*).
2. **Rollback & Recovery Plan (`25 pts`, Hard Blocker)** — inspects both the Jira description and live-fetched Confluence v2 runbook bodies, requiring actionable rollback instructions and rejecting negated or mention-only phrases (*"Rollback is not required."*, *"We will deploy behind a feature flag."*).
3. **Linked Confluence Runbook / Spec (`20 pts`, Hard Blocker on High/Critical/Unset & on any fetch error)** — validates genuine `https://<tenant>.atlassian.net/wiki/` links, enforces `pageId` consistency, fetches actual v2 storage bodies, and fails closed on empty pages or API errors.
4. **Zero Open Blockers & Subtasks (`25 pts`, Hard Blocker)** — inspects Jira `statusCategory` across subtasks and `blocked by` / `depends on` issue links, surfacing exact `openBlockerKeys` and `openSubtaskKeys`.
5. **Ownership & Content-Bound Sign-Off (`10 pts`, Hard Blocker on High/Critical/Unset)** — requires an assigned release owner and an `EDIT_ISSUES`-verified human sign-off (`confirmed: true` enforced server-side on Rovo/MCP) stored in immutable per-event Forge KVS records (`signoff-event:<issueKey>:<timestamp>:<rand>`) bound to a **SHA-256 `contentHash`**. If anyone edits the summary, assignee, status, description, blockers, or Confluence runbook after sign-off, ReleaseGate immediately flags the approval **`STALE`** and re-blocks the release.

### How we built it
- **Platform:** Atlassian Forge (`nodejs22.x`, UI Kit, Forge KVS, `rovo:agent`, `rovo:mcp`, `action`), 100% **Runs on Atlassian** eligible.
- **Security Architecture:** Zero `api.asApp()` calls anywhere — every Jira and Confluence request runs strictly under `api.asUser()` so neither users nor external MCP clients can escalate permissions.
- **Deterministic Engine & Testing:** Pure rule engine (`src/gateEngine.js`) covered by **13/13** automated regression tests (`npm test`), `0` `forge lint` warnings, and hardened through **2 rounds of independent cold-eyes security audits** (closing fail-open verdicts, placeholder bypasses, spoofed Confluence links, and server-side `confirmed: true` enforcement).

### What's next
- Native Jira workflow transition validator integration and organization-wide policy templates for SOC2/ISO release compliance.

---

## 🎬 2.5-Minute Silent Screen Recording Checklist (Zero Speaking Needed!)

Just record your Chrome window (QuickTime → **File → New Screen Recording**) doing these 6 calm steps (~20–25 seconds each), then send me the `.mov` file and I will add studio English voiceover + clean captions + export ready for YouTube:

1. **0:00–0:25 — Blocked Release (`KAN-1`):** Open `https://testedbyaura-dev.atlassian.net/jira/browse/KAN-1` (empty description, High priority). Slowly scroll over the red **`BLOCKED_MISSING_GATES`** banner, the 5 gates, the Remediation Checklist, and the disabled **Record Release Sign-Off** button.
2. **0:25–0:55 — Link Real Confluence Runbook:** Open the Confluence page (`65681`), show its concrete Rollback steps (make sure it's **Published**, not Draft!), then link it to `KAN-1` and paste concrete Acceptance Criteria + Rollback Plan into `KAN-1` description + assign `Rahman Huseynov`.
3. **0:55–1:25 — Re-Evaluate → Unlock Sign-Off → `SAFE_TO_SHIP (100/100)`:** Click **Re-Evaluate** (show score jump to `90/100` still blocked awaiting human sign-off!). Click **Record Release Sign-Off** → show green **`SAFE_TO_SHIP — 100/100`** with `Proof Hash` and KVS audit log.
4. **1:25–1:55 — Tamper Test (`STALE` Sign-Off!):** Edit `KAN-1` summary or add 1 line to the description → click **Re-Evaluate** → show the red **`STALE`** warning & instant re-block (`BLOCKED_MISSING_GATES`)!
5. **1:55–2:20 — Rovo Agent / MCP & Tests:** Briefly switch to GitHub repo (`https://github.com/AZERINVEST/releasegate-forge`) showing `manifest.yml` (`rovo:mcp` + `rovo:agent` + `confirmed: true`) and `SKILL.md` (or terminal showing `13/13` tests PASS).
