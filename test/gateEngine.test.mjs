import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReleaseReadiness, extractPlainText, RULE_VERSION } from '../src/gateEngine.js';

test('extractPlainText handles ADF nested objects and strings', () => {
  assert.equal(extractPlainText('Rollback via feature flag'), 'Rollback via feature flag');
  const adf = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Acceptance criteria: verify 200 OK.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Rollback plan: disable flag.' }] },
    ],
  };
  assert.match(extractPlainText(adf), /Acceptance criteria.*Rollback plan/);
});

test('fail-closed on missing or invalid issue payload', () => {
  const res = evaluateReleaseReadiness({ issue: null });
  assert.equal(res.ok, false);
  assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
  assert.equal(res.hardBlocked, true);
  assert.equal(res.score, 0);
});

test('returns SAFE_TO_SHIP (100/100) when all 5 gates pass', () => {
  const issue = {
    key: 'RG-101',
    fields: {
      summary: 'Deploy Stripe webhook signature rotation',
      priority: { name: 'High' },
      assignee: { displayName: 'Rahman Huseynov', accountId: 'acc-1' },
      description:
        'Acceptance criteria: All webhook payloads verified with HMAC-SHA256. Test plan: 14 integration tests pass. Rollback plan: revert env secret and disable feature flag within 60s.',
      subtasks: [{ key: 'RG-102', fields: { status: { name: 'Done', statusCategory: { key: 'done' } } } }],
      issuelinks: [],
    },
  };
  const res = evaluateReleaseReadiness({
    issue,
    confluencePages: [{ id: '65681', title: 'Webhook Rotation Runbook', url: 'https://testedbyaura-dev.atlassian.net/wiki/pages/65681' }],
    signOff: { approvedBy: 'Rahman Huseynov', approvedAt: '2026-12-18T16:00:00Z' },
  });

  assert.equal(res.ok, true);
  assert.equal(res.score, 100);
  assert.equal(res.verdict, 'SAFE_TO_SHIP');
  assert.equal(res.hardBlocked, false);
  assert.equal(res.passedCount, 5);
  assert.equal(res.ruleVersion, RULE_VERSION);
  assert.equal(res.ruleHash.length, 16);
});

test('hard-blocks when rollback plan is missing even if other gates pass', () => {
  const issue = {
    key: 'RG-202',
    fields: {
      summary: 'Upgrade Postgres connection pool',
      priority: { name: 'Medium' },
      assignee: { displayName: 'Rahman Huseynov' },
      description:
        'Acceptance criteria: Connection pool handles 500 concurrent requests with <20ms p95 latency and zero dropped queries.',
      subtasks: [],
      issuelinks: [],
    },
  };
  const res = evaluateReleaseReadiness({
    issue,
    confluencePages: [{ id: '991', title: 'DB Pool Spec' }],
  });

  assert.equal(res.score, 75);
  assert.equal(res.hardBlocked, true);
  assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
  assert.ok(res.missingItems.some((m) => m.includes('Rollback')));
});

test('hard-blocks when an unresolved blocker link or open subtask exists', () => {
  const issue = {
    key: 'RG-303',
    fields: {
      summary: 'Ship auth middleware v2',
      priority: { name: 'Medium' },
      assignee: { displayName: 'Rahman' },
      description:
        'Acceptance criteria: JWT rotation verified. Rollback plan: flip AUTH_V2 feature flag off immediately.',
      subtasks: [{ key: 'RG-304', fields: { status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } } }],
      issuelinks: [
        {
          type: { inward: 'is blocked by', outward: 'blocks' },
          inwardIssue: { key: 'SEC-99', fields: { status: { name: 'Open', statusCategory: { key: 'new' } } } },
        },
      ],
    },
  };
  const res = evaluateReleaseReadiness({
    issue,
    confluencePages: [{ id: '12', title: 'Auth Runbook' }],
  });

  assert.equal(res.hardBlocked, true);
  assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
  assert.ok(res.gates.find((g) => g.id === 'G4_BLOCKER_CHAIN').detail.includes('1 unresolved blocker'));
  assert.ok(res.gates.find((g) => g.id === 'G4_BLOCKER_CHAIN').detail.includes('1 open subtask'));
});

test('returns CAUTION_NEEDS_REVIEW (70/100) when only non-blocker warnings fail on Medium priority', () => {
  const issue = {
    key: 'RG-404',
    fields: {
      summary: 'Update landing page copy',
      priority: { name: 'Medium' },
      assignee: null,
      description: 'Short note with rollback via git revert.',
      subtasks: [],
      issuelinks: [],
    },
  };
  const res = evaluateReleaseReadiness({
    issue,
    confluencePages: [{ id: '55', title: 'Release Notes' }],
  });

  // G1 fails (-20 WARN), G5 fails (-10 WARN), G2/G3/G4 pass = 70
  assert.equal(res.score, 70);
  assert.equal(res.hardBlocked, false);
  assert.equal(res.verdict, 'CAUTION_NEEDS_REVIEW');
});

test('ruleHash is deterministic for identical inputs', () => {
  const payload = {
    issue: {
      key: 'RG-505',
      fields: {
        summary: 'Test determinism',
        priority: { name: 'Low' },
        assignee: { displayName: 'Aura' },
        description: 'Acceptance criteria: deterministic hash check passes. Rollback: revert PR.',
      },
    },
    confluencePages: [{ id: '1', title: 'Spec' }],
  };
  const a = evaluateReleaseReadiness(payload);
  const b = evaluateReleaseReadiness(payload);
  assert.equal(a.ruleHash, b.ruleHash);
});
