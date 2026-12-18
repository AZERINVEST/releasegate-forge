# 🛡️ ReleaseGate — Fail-Closed Jira + Confluence Release Safety Gate (`Codegeist 2026`)

**Built for Atlassian Codegeist 2026:**
- **Primary Track:** Apps for Software Teams
- **Bonus Tracks:** Best App with Atlassian MCP (`rovo:mcp` + [`SKILL.md`](SKILL.md)) · Best Rovo Agent (`rovo:agent` + `action`)

---

## 🎯 Why ReleaseGate Exists
Production regressions happen when release checks live in disconnected tools and fail open:
- A Jira issue ships without concrete rollback instructions or a linked Confluence runbook.
- Unresolved blocker links or open subtasks slip past manual review.
- External AI coding agents have no deterministic, user-permission-scoped Atlassian MCP gate to verify whether a Jira issue is safe to deploy.

**ReleaseGate** enforces **5 deterministic, fail-closed release safety gates** inside Jira (`jira:issuePanel`), inside **Atlassian Rovo** (`rovo:agent`), and over **Atlassian MCP** (`rovo:mcp`), using user-delegated permissions (`api.asUser()`) so no caller can escalate privileges:

1. **Acceptance Criteria & Test Scope (`20 pts`)** — checks concrete acceptance/test criteria (rejects `TBD`/`TODO` placeholders).
2. **Rollback & Recovery Plan (`25 pts`, Hard Blocker)** — inspects Jira description AND live-fetched Confluence runbook bodies (`requestConfluence` v2 storage format), rejecting negated placeholders like *"no rollback plan yet"*.
3. **Linked Confluence Runbook / Spec (`20 pts`, Hard Blocker on High/Critical/Unset priority)** — verifies genuine Atlassian Confluence links (rejects spoofed `/wiki/` URLs).
4. **Zero Open Blockers & Subtasks (`25 pts`, Hard Blocker)** — surfaces exact `openBlockerKeys` (`blocked by`, `depends on`) and `openSubtaskKeys` using Jira `statusCategory`.
5. **Ownership & Content-Bound Sign-Off (`10 pts`, Hard Blocker on High/Critical/Unset priority)** — checks assignee and requires a verified `EDIT_ISSUES` user sign-off (`confirmed: true` on MCP/Rovo) stored in immutable per-event Forge KVS records (`signoff-event:*`) bound to SHA-256 `contentHash` (automatically flagged `STALE` and re-blocked if summary, assignee, status, description, or Confluence runbook changes!).

---

## 🚀 Quickstart

```bash
npm install
npm test          # 13/13 deterministic security & invariant tests
forge login
forge register
forge deploy
forge install --site <your-site>.atlassian.net --product jira
forge install --site <your-site>.atlassian.net --product confluence
```

## 🤖 Using with Atlassian Rovo & External AI Coding Agents (MCP)
1. **In Jira / Confluence:** Open **Rovo** → select **ReleaseGate Auditor** → ask *"Audit this Jira issue for release readiness"*.
2. **External MCP Clients:** Connect your MCP client to your Atlassian MCP endpoint and drop [`SKILL.md`](SKILL.md) into your coding agent so it enforces `evaluate-release-readiness`, `audit-runbook-coverage`, and `record-release-signoff` before every merge or deploy.
