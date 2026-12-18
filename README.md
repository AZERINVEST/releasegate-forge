# 🛡️ ReleaseGate — Fail-Closed Jira + Confluence Release Safety Gate (`Codegeist 2026`)

**Built for Atlassian Codegeist 2026:**
- **Primary Track:** Apps for Software Teams
- **Bonus Tracks:** Best App with Atlassian MCP (`rovo:mcp` + [`SKILL.md`](SKILL.md)) · Best Rovo Agent (`rovo:agent` + `rovo:action`)

---

## 🎯 Why ReleaseGate Exists
Production regressions rarely happen because teams lack Jira tickets or Confluence runbooks — they happen because **release readiness checks live in disconnected tools and fail open**:
- A Jira issue gets shipped without a rollback plan or linked Confluence runbook.
- Open blocker links or unfinished subtasks slip past manual review.
- External AI coding agents have no deterministic, verifiable Atlassian MCP gate to verify whether a Jira issue is safe to merge or deploy.

**ReleaseGate** enforces **5 deterministic, fail-closed release safety gates** directly inside Jira, inside **Atlassian Rovo**, and over **Atlassian MCP (`rovo:mcp`)**:
1. **Acceptance Criteria & Test Scope (`20 pts`)**
2. **Explicit Rollback & Recovery Plan (`25 pts`, Hard Blocker)**
3. **Linked Confluence Runbook / Spec (`20 pts`, Hard Blocker on High/Critical)**
4. **Zero Unresolved Blockers & Open Subtasks (`25 pts`, Hard Blocker)**
5. **Ownership & Recorded Release Sign-Off (`10 pts`, persisted in Forge KVS)**

Every evaluation produces a deterministic `0–100` score, a strict verdict (`SAFE_TO_SHIP` / `CAUTION_NEEDS_REVIEW` / `BLOCKED_MISSING_GATES`), a SHA-256 `ruleHash` proof, and an actionable remediation checklist.

---

## 🚀 Quickstart

```bash
npm install
npm test          # 7/7 deterministic gate engine tests
forge login
forge register
forge deploy
forge install --site testedbyaura-dev.atlassian.net --product jira
```

## 🤖 Using with External AI Coding Agents (Atlassian MCP)
Install [`SKILL.md`](SKILL.md) in your coding agent to call `relgate.evaluate-release-readiness`, `relgate.audit-runbook-coverage`, and `relgate.record-release-signoff` before every merge or deploy.
