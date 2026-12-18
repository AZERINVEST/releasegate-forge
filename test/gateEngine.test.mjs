import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReleaseReadiness, extractPlainText, isValidIssueKey, RULE_VERSION } from '../src/gateEngine.js';

test('extractPlainText handles ADF nested objects, inlineCards, and XHTML storage', () => {
  assert.equal(extractPlainText('<p>Rollback via <strong>feature flag</strong></p>'), 'Rollback via feature flag');
  const adf = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Acceptance criteria: verify 200 OK.' }] },
      { type: 'inlineCard', attrs: { url: 'https://example.atlassian.net/wiki/pages/123' } },
    ],
  };
  assert.match(extractPlainText(adf), /Acceptance criteria.*pages\/123/);
});

test('isValidIssueKey accepts 1-letter project keys and rejects malformed/oversized keys', () => {
  assert.equal(isValidIssueKey('X-1'), true);
  assert.equal(isValidIssueKey('KAN-101'), true);
  assert.equal(isValidIssueKey('!!!'), false);
  assert.equal(isValidIssueKey('A'.repeat(40) + '-1'), false);
  assert.equal(isValidIssueKey(null), false);
});

test('fail-closed on missing or invalid issue payload', () => {
  const res = evaluateReleaseReadiness({ issue: null });
  assert.equal(res.ok, false);
  assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
  assert.equal(res.hardBlocked, true);
  assert.equal(res.score, 0);
});

test('returns SAFE_TO_SHIP (100/100) when all 5 gates pass with verified Confluence body & fresh sign-off', () => {
  const issue = {
    key: 'RG-101',
    fields: {
      summary: 'Deploy Stripe webhook signature rotation',
      priority: { name: 'High' },
      assignee: { displayName: 'Rahman Huseynov', accountId: 'acc-1' },
      description:
        'Acceptance criteria: All webhook payloads verified with HMAC-SHA256. Integration tests pass in staging.',
      subtasks: [{ key: 'RG-102', fields: { status: { name: 'Done', statusCategory: { key: 'done' } } } }],
      issuelinks: [],
    },
  };
  const confluencePages = [
    {
      id: '65681',
      title: 'Webhook Rotation Runbook',
      url: 'https://testedbyaura-dev.atlassian.net/wiki/pages/65681',
      body: '<p>Rollback plan: revert env secret and disable feature flag within 60 seconds.</p>',
      version: 2,
      verifiedConfluence: true,
    },
  ];

  // First pass to compute exact contentHash — P0-1 regression: High-priority WITHOUT sign-off MUST be BLOCKED_MISSING_GATES!
  const pre = evaluateReleaseReadiness({ issue, confluencePages });
  assert.equal(pre.hardBlocked, true);
  assert.equal(pre.preSignOffBlocked, false);
  assert.equal(pre.verdict, 'BLOCKED_MISSING_GATES');
  assert.equal(pre.score, 90);
  assert.equal(pre.runbookRollbackPass, true);

  const res = evaluateReleaseReadiness({
    issue,
    confluencePages,
    signOff: {
      approvedByAccountId: 'acc-1',
      approvedByName: 'Rahman Huseynov',
      approvedAt: '2026-12-18T16:00:00Z',
      contentHash: pre.contentHash,
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.score, 100);
  assert.equal(res.verdict, 'SAFE_TO_SHIP');
  assert.equal(res.hardBlocked, false);
  assert.equal(res.passedCount, 5);
  assert.equal(res.ruleVersion, RULE_VERSION);
  assert.equal(res.signOff.stale, false);
});

test('P1-1 regression: rejects negated or TODO rollback placeholders and summary-only rollback mentions', () => {
  const issue = {
    key: 'RG-202',
    fields: {
      summary: 'Investigate missing rollback procedure',
      priority: { name: 'Medium' },
      assignee: { displayName: 'Rahman' },
      description:
        'Acceptance criteria: Connection pool handles 500 concurrent requests with <20ms p95 latency. No rollback plan yet; rollback is TBD.',
      subtasks: [],
      issuelinks: [],
    },
  };
  const res = evaluateReleaseReadiness({
    issue,
    confluencePages: [{ id: '991', title: 'Rollback Runbook', body: '', verifiedConfluence: true }],
  });

  assert.equal(res.gates.find((g) => g.id === 'G2_ROLLBACK_PLAN').passed, false);
  assert.equal(res.hardBlocked, true);
  assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
});

test('P0-3 regression: rejects unverified/spoofed wiki pages and surfaces confluenceFetchError', () => {
  const issue = {
    key: 'RG-203',
    fields: {
      summary: 'Ship API v2',
      priority: { name: 'High' },
      assignee: { displayName: 'Rahman' },
      description: 'Acceptance criteria: All 20 endpoints verified by integration tests. Rollback plan: revert release tag.',
    },
  };
  const spoofed = evaluateReleaseReadiness({
    issue,
    confluencePages: [{ id: '1', title: 'GitHub Wiki', url: 'https://github.com/org/repo/wiki', verifiedConfluence: false }],
  });
  assert.equal(spoofed.gates.find((g) => g.id === 'G3_CONFLUENCE_RUNBOOK').passed, false);
  assert.equal(spoofed.hardBlocked, true);

  const errRes = evaluateReleaseReadiness({ issue, confluencePages: [], confluenceFetchError: 'HTTP 403' });
  assert.match(errRes.gates.find((g) => g.id === 'G3_CONFLUENCE_RUNBOOK').detail, /HTTP 403/);
});

test('P1-1 regression: Gate 4 exposes exact openBlockerKeys, openSubtaskKeys, and respects statusCategory over name', () => {
  const issue = {
    key: 'RG-303',
    fields: {
      summary: 'Ship auth middleware v2',
      priority: { name: 'Medium' },
      assignee: { displayName: 'Rahman' },
      description: 'Acceptance criteria: JWT rotation verified by test plan. Rollback plan: flip AUTH_V2 feature flag off.',
      subtasks: [
        // Custom name "Complete" but statusCategory is still indeterminate => MUST be treated as OPEN!
        { key: 'RG-304', fields: { status: { name: 'Complete', statusCategory: { key: 'indeterminate' } } } },
      ],
      issuelinks: [
        {
          type: { inward: 'is blocked by', outward: 'blocks' },
          inwardIssue: { key: 'SEC-99', fields: { status: { name: 'Open', statusCategory: { key: 'new' } } } },
        },
        {
          type: { inward: 'depends on', outward: 'is depended on by' },
          inwardIssue: { key: 'INFRA-42', fields: { status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } } },
        },
      ],
    },
  };
  const res = evaluateReleaseReadiness({
    issue,
    confluencePages: [{ id: '12', title: 'Auth Runbook', verifiedConfluence: true }],
  });

  assert.equal(res.hardBlocked, true);
  assert.deepEqual(res.openSubtaskKeys, ['RG-304']);
  assert.deepEqual(res.openBlockerKeys, ['SEC-99', 'INFRA-42']);
  assert.match(res.gates.find((g) => g.id === 'G4_BLOCKER_CHAIN').detail, /SEC-99/);
});

test('P1-2 regression: editing issue description invalidates previous sign-off (STALE_SIGNOFF)', () => {
  const baseIssue = {
    key: 'RG-401',
    fields: {
      summary: 'Payment gateway cutover',
      priority: { name: 'P0 - Critical' },
      assignee: { displayName: 'Rahman', accountId: 'acc-1' },
      description: 'Acceptance criteria: 100% test plan pass. Rollback plan: revert deployment in 30s.',
    },
  };
  const pages = [{ id: '55', title: 'Runbook', body: 'Verified steps', verifiedConfluence: true }];
  const initial = evaluateReleaseReadiness({ issue: baseIssue, confluencePages: pages });

  // Edit description after sign-off
  const editedIssue = {
    ...baseIssue,
    fields: { ...baseIssue.fields, description: baseIssue.fields.description + ' Extra unreviewed change.' },
  };
  const afterEdit = evaluateReleaseReadiness({
    issue: editedIssue,
    confluencePages: pages,
    signOff: {
      approvedByAccountId: 'acc-1',
      approvedByName: 'Rahman',
      approvedAt: '2026-12-18T16:00:00Z',
      contentHash: initial.contentHash,
    },
  });

  assert.notEqual(afterEdit.contentHash, initial.contentHash);
  assert.equal(afterEdit.signOff.stale, true);
  assert.equal(afterEdit.gates.find((g) => g.id === 'G5_OWNER_SIGNOFF').passed, false);
});

test('P1-1 regression: missing priority fails closed (treats Gate 3 as BLOCKER and requires sign-off)', () => {
  const issue = {
    key: 'RG-405',
    fields: {
      summary: 'No priority set',
      priority: null,
      assignee: { displayName: 'Rahman' },
      description: 'Acceptance criteria: Verified by automated tests. Rollback plan: git revert commit.',
    },
  };
  const res = evaluateReleaseReadiness({ issue, confluencePages: [] });
  assert.equal(res.gates.find((g) => g.id === 'G3_CONFLUENCE_RUNBOOK').severity, 'BLOCKER');
  assert.equal(res.hardBlocked, true);
  assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
});

test('External P1-1 regression: empty Confluence body fails Gate 3 and sets runbookRollbackPass=false', () => {
  const issue = {
    key: 'RG-406',
    fields: {
      summary: 'Empty runbook check',
      priority: { name: 'High' },
      assignee: { displayName: 'Rahman' },
      description: 'Acceptance criteria: Verified by automated tests. Rollback plan: revert release tag.',
    },
  };
  const res = evaluateReleaseReadiness({
    issue,
    confluencePages: [{ id: '99', title: 'Empty Page', body: '', verifiedConfluence: true }],
  });
  assert.equal(res.gates.find((g) => g.id === 'G3_CONFLUENCE_RUNBOOK').passed, false);
  assert.equal(res.runbookRollbackPass, false);
  assert.equal(res.hardBlocked, true);
  assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
});

test('Audit2 P0-2 regression: rejects "Rollback is not required.", bare "feature flag" mention, and "will be added later" AC', () => {
  for (const badDesc of [
    'Acceptance criteria: 20 integration tests pass in CI. Rollback is not required for this release.',
    'Acceptance criteria: 20 integration tests pass in CI. We will deploy behind a feature flag.',
  ]) {
    const res = evaluateReleaseReadiness({
      issue: {
        key: 'RG-407',
        fields: { summary: 'Test', priority: { name: 'Medium' }, assignee: { displayName: 'Rahman' }, description: badDesc },
      },
      confluencePages: [{ id: '1', title: 'Spec', body: 'Deployment overview only', verifiedConfluence: true }],
    });
    assert.equal(res.gates.find((g) => g.id === 'G2_ROLLBACK_PLAN').passed, false);
    assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
  }

  const badAc = evaluateReleaseReadiness({
    issue: {
      key: 'RG-408',
      fields: {
        summary: 'Test AC',
        priority: { name: 'Medium' },
        assignee: { displayName: 'Rahman' },
        description: 'Acceptance criteria will be added later once QA finishes. Rollback plan: revert release commit.',
      },
    },
    confluencePages: [{ id: '1', title: 'Spec', body: 'Rollback plan: revert commit', verifiedConfluence: true }],
  });
  assert.equal(badAc.gates.find((g) => g.id === 'G1_ACCEPTANCE_CRITERIA').passed, false);
  assert.equal(badAc.gates.find((g) => g.id === 'G1_ACCEPTANCE_CRITERIA').severity, 'BLOCKER');
  assert.equal(badAc.hardBlocked, true);
  assert.equal(badAc.preSignOffBlocked, true);
  assert.equal(badAc.verdict, 'BLOCKED_MISSING_GATES');
});

test('Audit2 P0-3 regression: changing summary or assignee invalidates previous sign-off', () => {
  const base = {
    key: 'RG-409',
    fields: {
      summary: 'Original release scope',
      priority: { name: 'High' },
      assignee: { displayName: 'Rahman', accountId: 'acc-1' },
      description: 'Acceptance criteria: 100% test plan pass. Rollback plan: revert deployment in 30s.',
    },
  };
  const pages = [{ id: '55', title: 'Runbook', body: 'Rollback plan: revert tag', verifiedConfluence: true }];
  const init = evaluateReleaseReadiness({ issue: base, confluencePages: pages });
  const signOff = { approvedByAccountId: 'acc-1', approvedByName: 'Rahman', approvedAt: '2026-12-18T16:00:00Z', contentHash: init.contentHash };

  const renamed = evaluateReleaseReadiness({
    issue: { ...base, fields: { ...base.fields, summary: 'Expanded unreviewed scope' } },
    confluencePages: pages,
    signOff,
  });
  assert.equal(renamed.signOff.stale, true);
  assert.equal(renamed.verdict, 'BLOCKED_MISSING_GATES');

  const reassigned = evaluateReleaseReadiness({
    issue: { ...base, fields: { ...base.fields, assignee: { displayName: 'Other Dev', accountId: 'acc-2' } } },
    confluencePages: pages,
    signOff,
  });
  assert.equal(reassigned.signOff.stale, true);
  assert.equal(reassigned.verdict, 'BLOCKED_MISSING_GATES');
});

test('Audit2 P1-1 regression: confluenceFetchError hard-blocks even Medium priority issues', () => {
  const res = evaluateReleaseReadiness({
    issue: {
      key: 'RG-410',
      fields: {
        summary: 'Medium priority with Confluence outage',
        priority: { name: 'Medium' },
        assignee: { displayName: 'Rahman' },
        description: 'Acceptance criteria: Verified by automated tests. Rollback plan: revert commit.',
      },
    },
    confluencePages: [],
    confluenceFetchError: 'Confluence page 99 HTTP 500',
  });
  assert.equal(res.gates.find((g) => g.id === 'G3_CONFLUENCE_RUNBOOK').severity, 'BLOCKER');
  assert.equal(res.hardBlocked, true);
  assert.equal(res.verdict, 'BLOCKED_MISSING_GATES');
});
