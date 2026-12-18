import crypto from 'node:crypto';

export const RULE_VERSION = 'releasegate-v1.0.0';

const DONE_STATUS_CATEGORIES = new Set(['done', 'closed', 'resolved', 'complete', 'completed']);

/**
 * Extracts plain text from Atlassian Document Format (ADF) or plain string.
 */
export function extractPlainText(input) {
  if (!input) return '';
  if (typeof input === 'string') return input;
  if (Array.isArray(input)) return input.map(extractPlainText).filter(Boolean).join(' ');
  if (typeof input === 'object') {
    const parts = [];
    if (typeof input.text === 'string') parts.push(input.text);
    if (Array.isArray(input.content)) parts.push(extractPlainText(input.content));
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

function isDoneStatus(statusObj) {
  if (!statusObj) return false;
  const cat = String(statusObj.statusCategory?.key || statusObj.statusCategory?.name || '').toLowerCase();
  const name = String(statusObj.name || statusObj || '').toLowerCase();
  return DONE_STATUS_CATEGORIES.has(cat) || DONE_STATUS_CATEGORIES.has(name);
}

/**
 * Deterministic, fail-closed Release Readiness Evaluator.
 * Evaluates 5 release gates across Jira issue metadata, subtasks/links, and linked Confluence runbooks.
 *
 * @param {object} payload
 * @param {object} payload.issue - Normalized Jira issue payload
 * @param {Array<object>} [payload.confluencePages] - Linked Confluence runbooks/specs
 * @param {object|null} [payload.signOff] - Persisted human sign-off record from Forge KVS
 * @returns {object} Deterministic audit report with score, verdict, gates, ruleHash, and remediationChecklist
 */
export function evaluateReleaseReadiness({ issue, confluencePages = [], signOff = null } = {}) {
  if (!issue || typeof issue !== 'object' || !issue.key) {
    return {
      ok: false,
      ruleVersion: RULE_VERSION,
      score: 0,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      summary: 'Invalid or missing Jira issue payload (fail-closed).',
      gates: [],
      missingItems: ['Provide a valid Jira issue key and fields payload.'],
      remediationChecklist: ['- [ ] Supply a valid Jira issue key before running ReleaseGate.'],
      ruleHash: crypto.createHash('sha256').update(`${RULE_VERSION}:invalid`).digest('hex').slice(0, 16),
    };
  }

  const fields = issue.fields || {};
  const summaryText = String(fields.summary || '').trim();
  const descText = extractPlainText(fields.description);
  const combinedConfluenceText = (confluencePages || [])
    .map((p) => `${p.title || ''} ${extractPlainText(p.body || p.excerpt || '')}`)
    .join(' ');
  const fullCorpus = `${summaryText}\n${descText}\n${combinedConfluenceText}`.toLowerCase();

  const priorityName = String(fields.priority?.name || 'Medium');
  const isHighRiskPriority = /^(highest|high|critical|blocker|p0|p1)$/i.test(priorityName);

  // 1. Gate 1: Acceptance Criteria & Verification Scope (20 pts)
  const hasAcceptanceCriteria =
    /(acceptance criteria|given\s+.+\s+when\s+|test plan|verification|definition of done|expected behavior|\[[ x]\])/i.test(
      descText
    ) && descText.length >= 60;
  const gate1 = {
    id: 'G1_ACCEPTANCE_CRITERIA',
    name: 'Acceptance Criteria & Test Scope',
    weight: 20,
    passed: hasAcceptanceCriteria,
    severity: hasAcceptanceCriteria ? 'PASS' : 'WARN',
    detail: hasAcceptanceCriteria
      ? `Found structured acceptance/test criteria (${descText.length} chars).`
      : 'Description lacks clear acceptance criteria or verification steps (min 60 chars + criteria keywords).',
  };

  // 2. Gate 2: Explicit Rollback & Recovery Plan (25 pts — hard blocker for High/Critical)
  const hasRollbackPlan =
    /(rollback|roll back|revert|feature flag|kill switch|fallback plan|recovery plan|hotfix procedure)/i.test(
      fullCorpus
    );
  const gate2 = {
    id: 'G2_ROLLBACK_PLAN',
    name: 'Rollback & Recovery Plan',
    weight: 25,
    passed: hasRollbackPlan,
    severity: hasRollbackPlan ? 'PASS' : 'BLOCKER',
    detail: hasRollbackPlan
      ? 'Rollback / revert / feature-flag recovery path detected.'
      : 'No rollback, revert, or feature-flag recovery plan found in Jira description or linked Confluence runbook.',
  };

  // 3. Gate 3: Confluence Runbook / Spec Coverage (20 pts)
  const validPages = (confluencePages || []).filter((p) => p && (p.id || p.url || p.title));
  const hasRunbook = validPages.length > 0;
  const gate3 = {
    id: 'G3_CONFLUENCE_RUNBOOK',
    name: 'Linked Confluence Runbook / Spec',
    weight: 20,
    passed: hasRunbook,
    severity: hasRunbook ? 'PASS' : isHighRiskPriority ? 'BLOCKER' : 'WARN',
    detail: hasRunbook
      ? `${validPages.length} linked Confluence page(s) verified (${validPages.map((p) => p.title || p.id).slice(0, 2).join(', ')}).`
      : 'No linked Confluence runbook or release spec found on this issue.',
  };

  // 4. Gate 4: Zero Open Blockers & Unfinished Subtasks (25 pts — ALWAYS hard blocker)
  const subtasks = Array.isArray(fields.subtasks) ? fields.subtasks : [];
  const openSubtasks = subtasks.filter((st) => !isDoneStatus(st?.fields?.status || st?.status));

  const issueLinks = Array.isArray(fields.issuelinks) ? fields.issuelinks : [];
  const openBlockers = issueLinks.filter((lnk) => {
    const inwardType = String(lnk?.type?.inward || '').toLowerCase();
    const isBlockedBy = inwardType.includes('blocked by') || inwardType.includes('blocks');
    if (lnk?.inwardIssue && inwardType.includes('blocked by')) {
      return !isDoneStatus(lnk.inwardIssue?.fields?.status);
    }
    if (lnk?.outwardIssue && isBlockedBy && String(lnk?.type?.outward || '').toLowerCase().includes('is blocked by')) {
      return !isDoneStatus(lnk.outwardIssue?.fields?.status);
    }
    return false;
  });

  const blockerCount = openSubtasks.length + openBlockers.length;
  const gate4Passed = blockerCount === 0;
  const gate4 = {
    id: 'G4_BLOCKER_CHAIN',
    name: 'Open Blockers & Subtasks',
    weight: 25,
    passed: gate4Passed,
    severity: gate4Passed ? 'PASS' : 'BLOCKER',
    detail: gate4Passed
      ? `All ${subtasks.length} subtask(s) and blocker links are resolved.`
      : `Found ${openBlockers.length} unresolved blocker link(s) and ${openSubtasks.length} open subtask(s).`,
  };

  // 5. Gate 5: Ownership & Sign-Off Hygiene (10 pts)
  const hasAssignee = Boolean(fields.assignee && (fields.assignee.displayName || fields.assignee.accountId));
  const hasSignOff = Boolean(signOff && signOff.approvedBy && signOff.approvedAt);
  const gate5Passed = hasAssignee && (!isHighRiskPriority || hasSignOff);
  const gate5 = {
    id: 'G5_OWNER_SIGNOFF',
    name: 'Ownership & Release Sign-Off',
    weight: 10,
    passed: gate5Passed,
    severity: gate5Passed ? 'PASS' : 'WARN',
    detail: gate5Passed
      ? hasSignOff
        ? `Assigned to ${fields.assignee.displayName || fields.assignee.accountId}; signed off by ${signOff.approvedBy}.`
        : `Assigned to ${fields.assignee.displayName || fields.assignee.accountId}.`
      : !hasAssignee
      ? 'Issue has no assigned release owner.'
      : `High-risk (${priorityName}) issue requires recorded ReleaseGate sign-off before deploy.`,
  };

  const gates = [gate1, gate2, gate3, gate4, gate5];
  const score = gates.reduce((acc, g) => acc + (g.passed ? g.weight : 0), 0);

  // Fail-closed verdict rules:
  // Any BLOCKER failure OR score < 60 => BLOCKED_MISSING_GATES
  // Score 60-79 => CAUTION_NEEDS_REVIEW
  // Score >= 80 with 0 BLOCKER failures => SAFE_TO_SHIP
  const hardBlocked = gates.some((g) => !g.passed && g.severity === 'BLOCKER');
  let verdict = 'SAFE_TO_SHIP';
  if (hardBlocked || score < 60) {
    verdict = 'BLOCKED_MISSING_GATES';
  } else if (score < 80) {
    verdict = 'CAUTION_NEEDS_REVIEW';
  }

  const missingItems = gates.filter((g) => !g.passed).map((g) => `[${g.severity}] ${g.name}: ${g.detail}`);
  const remediationChecklist = gates
    .filter((g) => !g.passed)
    .map((g) => `- [ ] **${g.name}** (${g.severity}): ${g.detail}`);

  const canonicalInput = JSON.stringify({
    ruleVersion: RULE_VERSION,
    key: issue.key,
    priorityName,
    gates: gates.map((g) => [g.id, g.passed]),
    signOff: signOff ? { approvedBy: signOff.approvedBy, approvedAt: signOff.approvedAt } : null,
  });
  const ruleHash = crypto.createHash('sha256').update(canonicalInput).digest('hex').slice(0, 16);

  return {
    ok: true,
    ruleVersion: RULE_VERSION,
    issueKey: issue.key,
    issueSummary: summaryText || '(Untitled issue)',
    priority: priorityName,
    score,
    verdict,
    hardBlocked,
    passedCount: gates.filter((g) => g.passed).length,
    totalGates: gates.length,
    gates,
    missingItems,
    remediationChecklist:
      remediationChecklist.length > 0
        ? remediationChecklist
        : ['- [x] All 5 ReleaseGate safety checks passed. Ready to ship.'],
    signOff: signOff || null,
    ruleHash,
    evaluatedAt: new Date().toISOString(),
  };
}
