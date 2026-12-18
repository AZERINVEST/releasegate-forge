import crypto from 'node:crypto';

export const RULE_VERSION = 'releasegate-v2.0.0';

const DONE_STATUS_CATEGORIES = new Set(['done']);
const DONE_STATUS_NAMES = new Set(['done', 'closed', 'resolved']);

/**
 * Extracts plain text from Atlassian Document Format (ADF), XHTML storage, or plain string.
 */
export function extractPlainText(input) {
  if (!input) return '';
  if (typeof input === 'string') {
    return input
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (Array.isArray(input)) return input.map(extractPlainText).filter(Boolean).join(' ');
  if (typeof input === 'object') {
    const parts = [];
    if (typeof input.text === 'string') parts.push(input.text);
    if (input.type === 'inlineCard' && typeof input.attrs?.url === 'string') {
      parts.push(input.attrs.url);
    }
    if (Array.isArray(input.content)) parts.push(extractPlainText(input.content));
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

export function isValidIssueKey(key) {
  return typeof key === 'string' && key.length <= 32 && /^[A-Z][A-Z0-9_]*-\d+$/.test(key.trim().toUpperCase());
}

function isDoneStatus(statusObj) {
  if (!statusObj) return false;
  const cat = String(statusObj.statusCategory?.key || '').toLowerCase();
  if (cat) return DONE_STATUS_CATEGORIES.has(cat);
  const name = String(statusObj.name || statusObj || '').toLowerCase().trim();
  return DONE_STATUS_NAMES.has(name);
}

/**
 * Detects genuine rollback / recovery instructions while rejecting negated or TODO placeholders
 * (e.g., "no rollback plan", "missing rollback", "TODO: rollback", "without rollback").
 */
function hasValidRollbackPlan(text) {
  if (!text || text.length < 15) return false;
  const sentences = text.split(/[\n.!?;]+/).map((s) => s.trim()).filter(Boolean);
  const directActionRe = /\b(rollback plan|roll\s*back|revert\s+(to|commit|pr|release|env|deployment|tag|migration|secret)|kill\s*switch|fallback\s*plan|recovery\s*plan|hotfix\s*procedure|redeploy\s+previous|restore\s+(snapshot|backup|previous))\b/i;
  const flagDisableRe = /\b(disable|turn\s+off|flip\s+off|toggle\s+off|switch\s+off)\b.{0,30}\b(feature\s*flag|flag)\b|\b(feature\s*flag|flag)\b.{0,30}\b(disable|turn\s+off|flip\s+off|toggle\s+off|off)\b/i;
  const negativeRe = /\b(no|not|none|missing|without|lacks?|tbd|todo|pending|needs?|cannot|can't|won't|will\s+not|no\s+need)\b.{0,32}\b(rollback|roll\s*back|revert|feature\s*flag|kill\s*switch|fallback|recovery)\b|\b(rollback|roll\s*back|revert|feature\s*flag|kill\s*switch|fallback|recovery)\b.{0,32}\b(is\s+not|isn't|not\s+required|not\s+needed|not\s+applicable|unnecessary|tbd|todo|missing|none|not\s+yet|n\/a|pending|later)\b/i;

  return sentences.some((s) => (directActionRe.test(s) || flagDisableRe.test(s)) && !negativeRe.test(s));
}

/**
 * Detects real acceptance criteria / test plan while rejecting trivial placeholders ("TBD", "TODO", "will be added later").
 */
function hasValidAcceptanceCriteria(descText) {
  if (!descText || descText.length < 60) return false;
  const sentences = descText.split(/[\n.!?;]+/).map((s) => s.trim()).filter(Boolean);
  const criteriaRe = /\b(acceptance criteria|given\s+.+\s+when\s+|test plan|verification|definition of done|expected behavior|verified by|integration tests?)\b/i;
  const placeholderRe = /\b(acceptance criteria|test plan|verification|definition of done)\b.{0,32}\b(tbd|todo|none|n\/a|pending|later|will\s+be\s+added|coming\s+soon|to\s+be\s+determined)\b/i;
  return sentences.some((s) => criteriaRe.test(s) && !placeholderRe.test(s));
}

/**
 * Deterministic, fail-closed Release Readiness Evaluator (v2.0.0).
 */
export function evaluateReleaseReadiness({
  issue,
  confluencePages = [],
  confluenceFetchError = null,
  signOff = null,
  signOffEvents = [],
} = {}) {
  if (!issue || typeof issue !== 'object' || !isValidIssueKey(issue.key)) {
    const hash = crypto.createHash('sha256').update(`${RULE_VERSION}:invalid`).digest('hex');
    return {
      ok: false,
      ruleVersion: RULE_VERSION,
      score: 0,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      summary: 'Invalid or missing Jira issue payload (fail-closed).',
      passedCount: 0,
      totalGates: 5,
      gates: [],
      openBlockerKeys: [],
      openSubtaskKeys: [],
      linkedConfluencePages: [],
      missingItems: ['Provide a valid Jira issue key and fields payload.'],
      remediationChecklist: ['Supply a valid Jira issue key before running ReleaseGate.'],
      contentHash: hash,
      ruleHash: hash.slice(0, 16),
      evaluatedAt: new Date().toISOString(),
    };
  }

  const fields = issue.fields || {};
  const summaryText = String(fields.summary || '').trim();
  const descText = extractPlainText(fields.description);

  // Only inspect genuine verified Confluence page bodies (never title-only or issue summary for rollback!)
  const validPages = (confluencePages || []).filter((p) => p && p.verifiedConfluence && (p.id || p.url));
  const confluenceBodyText = validPages
    .map((p) => extractPlainText(p.body || ''))
    .filter(Boolean)
    .join('\n');
  const rollbackCorpus = `${descText}\n${confluenceBodyText}`;

  const rawPriority = fields.priority?.name ? String(fields.priority.name).trim() : null;
  const priorityName = rawPriority || 'Unset (Fail-Closed)';
  const isHighRiskPriority = !rawPriority || /(highest|high|critical|blocker|urgent|p0|p1|sev0|sev1)/i.test(rawPriority);

  // Gate 1: Acceptance Criteria & Verification Scope (20 pts — ALWAYS BLOCKER)
  const g1Pass = hasValidAcceptanceCriteria(descText);
  const gate1 = {
    id: 'G1_ACCEPTANCE_CRITERIA',
    name: 'Acceptance Criteria & Test Scope',
    weight: 20,
    passed: g1Pass,
    severity: g1Pass ? 'PASS' : 'BLOCKER',
    detail: g1Pass
      ? `Structured acceptance criteria / verification plan found (${descText.length} chars).`
      : 'Add concrete acceptance criteria or a test plan in the Jira description (min 60 chars, no TBD/TODO placeholders).',
  };

  // Gate 2: Explicit Rollback & Recovery Plan (25 pts — ALWAYS BLOCKER)
  const g2Pass = hasValidRollbackPlan(rollbackCorpus);
  const gate2 = {
    id: 'G2_ROLLBACK_PLAN',
    name: 'Rollback & Recovery Plan',
    weight: 25,
    passed: g2Pass,
    severity: g2Pass ? 'PASS' : 'BLOCKER',
    detail: g2Pass
      ? 'Concrete rollback / revert / feature-flag recovery instructions found in Jira description or Confluence runbook body.'
      : 'No concrete rollback, revert, or feature-flag recovery instructions found in Jira description or linked Confluence runbook body.',
  };

  // Gate 3: Linked Confluence Runbook / Spec Coverage (20 pts — BLOCKER on High/Critical/Unset)
  const verifiedBodies = validPages.map((p) => extractPlainText(p.body || '')).filter(Boolean);
  const hasNonEmptyRunbook = verifiedBodies.length > 0 && !confluenceFetchError;
  const hasRunbookRollback = verifiedBodies.some(hasValidRollbackPlan);
  const gate3 = {
    id: 'G3_CONFLUENCE_RUNBOOK',
    name: 'Linked Confluence Runbook / Spec',
    weight: 20,
    passed: hasNonEmptyRunbook,
    severity: hasNonEmptyRunbook ? 'PASS' : (confluenceFetchError || isHighRiskPriority) ? 'BLOCKER' : 'WARN',
    detail: confluenceFetchError
      ? `Confluence lookup failed (${confluenceFetchError}) — fail-closed.`
      : hasNonEmptyRunbook
      ? `${validPages.length} verified non-empty Confluence page(s) linked (${validPages.map((p) => p.title || p.id).slice(0, 2).join(', ')}).`
      : validPages.length > 0
      ? 'Linked Confluence page has an empty body — add release/rollback instructions.'
      : 'No verified Atlassian Confluence runbook/spec page is linked to this Jira issue.',
  };

  // Gate 4: Zero Open Blockers & Unfinished Subtasks (25 pts — ALWAYS BLOCKER)
  const subtasks = Array.isArray(fields.subtasks) ? fields.subtasks : [];
  const openSubtaskKeys = subtasks
    .filter((st) => !isDoneStatus(st?.fields?.status || st?.status))
    .map((st) => st?.key)
    .filter(Boolean);

  const issueLinks = Array.isArray(fields.issuelinks) ? fields.issuelinks : [];
  const openBlockerKeys = [];
  for (const lnk of issueLinks) {
    const inward = String(lnk?.type?.inward || '').toLowerCase();
    const outward = String(lnk?.type?.outward || '').toLowerCase();
    if (lnk?.inwardIssue && (inward.includes('blocked by') || inward.includes('depends on'))) {
      if (!isDoneStatus(lnk.inwardIssue?.fields?.status)) {
        openBlockerKeys.push(lnk.inwardIssue.key || 'UNKNOWN');
      }
    }
    if (lnk?.outwardIssue && (outward.includes('is blocked by') || outward.includes('depends on'))) {
      if (!isDoneStatus(lnk.outwardIssue?.fields?.status)) {
        openBlockerKeys.push(lnk.outwardIssue.key || 'UNKNOWN');
      }
    }
  }

  const gate4Passed = openSubtaskKeys.length === 0 && openBlockerKeys.length === 0;
  const gate4 = {
    id: 'G4_BLOCKER_CHAIN',
    name: 'Open Blockers & Subtasks',
    weight: 25,
    passed: gate4Passed,
    severity: gate4Passed ? 'PASS' : 'BLOCKER',
    detail: gate4Passed
      ? `All ${subtasks.length} subtask(s) and blocker links are resolved.`
      : `Unresolved dependencies — blockers: [${openBlockerKeys.join(', ') || 'none'}], open subtasks: [${openSubtaskKeys.join(', ') || 'none'}].`,
  };

  // Compute full SHA-256 contentHash BEFORE evaluating sign-off staleness (binds summary, assignee, status, description, Confluence titles/versions/bodies, blockers)
  const contentPayload = JSON.stringify({
    ruleVersion: RULE_VERSION,
    key: issue.key,
    summary: summaryText,
    assignee: fields.assignee?.accountId || fields.assignee?.displayName || null,
    status: fields.status?.name || null,
    priority: priorityName,
    descHash: crypto.createHash('sha256').update(descText).digest('hex'),
    confluence: validPages
      .map((p) => ({
        id: p.id,
        title: p.title || '',
        version: p.version || null,
        bodyHash: crypto.createHash('sha256').update(extractPlainText(p.body || '')).digest('hex'),
      }))
      .sort((a, b) => String(a.id).localeCompare(String(b.id))),
    openBlockerKeys: [...openBlockerKeys].sort(),
    openSubtaskKeys: [...openSubtaskKeys].sort(),
  });
  const contentHash = crypto.createHash('sha256').update(contentPayload).digest('hex');

  // Gate 5: Ownership & Fresh Verified Release Sign-Off (10 pts — BLOCKER when High/Critical/Unset lacks fresh sign-off!)
  const hasAssignee = Boolean(fields.assignee && (fields.assignee.displayName || fields.assignee.accountId));
  const signOffStale = Boolean(signOff && (!signOff.contentHash || signOff.contentHash !== contentHash));
  const hasFreshSignOff = Boolean(signOff && signOff.approvedByAccountId && signOff.approvedAt && !signOffStale);
  const gate5Passed = hasAssignee && (!isHighRiskPriority || hasFreshSignOff);
  const gate5HardBlocked = isHighRiskPriority && !hasFreshSignOff;
  const gate5 = {
    id: 'G5_OWNER_SIGNOFF',
    name: 'Ownership & Release Sign-Off',
    weight: 10,
    passed: gate5Passed,
    severity: gate5Passed ? 'PASS' : gate5HardBlocked ? 'BLOCKER' : 'WARN',
    detail: gate5Passed
      ? hasFreshSignOff
        ? `Assigned to ${fields.assignee.displayName || fields.assignee.accountId}; verified sign-off by ${signOff.approvedByName || signOff.approvedByAccountId}.`
        : `Assigned to ${fields.assignee.displayName || fields.assignee.accountId}.`
      : !hasAssignee
      ? 'Issue has no assigned release owner.'
      : signOffStale
      ? 'Previous sign-off is STALE because issue content, blockers, or runbook changed — re-sign required.'
      : `High-risk or unset priority (${priorityName}) requires a recorded ReleaseGate sign-off before shipping.`,
  };

  const gates = [gate1, gate2, gate3, gate4, gate5];
  const score = gates.reduce((acc, g) => acc + (g.passed ? g.weight : 0), 0);

  // preSignOffBlocked tracks Gates 1-4 blockers so humans CAN record sign-off once Gates 1-4 clear!
  const preSignOffBlocked = gates
    .filter((g) => g.id !== 'G5_OWNER_SIGNOFF')
    .some((g) => !g.passed && g.severity === 'BLOCKER');
  const hardBlocked = gates.some((g) => !g.passed && g.severity === 'BLOCKER');
  let verdict = 'SAFE_TO_SHIP';
  if (hardBlocked || score < 60) {
    verdict = 'BLOCKED_MISSING_GATES';
  } else if (score < 80) {
    verdict = 'CAUTION_NEEDS_REVIEW';
  }

  const missingItems = gates.filter((g) => !g.passed).map((g) => `[${g.severity}] ${g.name}: ${g.detail}`);
  const remediationChecklist = gates.filter((g) => !g.passed).map((g) => `${g.name} (${g.severity}): ${g.detail}`);

  const ruleHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ contentHash, verdict, score, signOffFresh: hasFreshSignOff }))
    .digest('hex')
    .slice(0, 16);

  return {
    ok: true,
    ruleVersion: RULE_VERSION,
    issueKey: issue.key,
    issueSummary: summaryText || '(Untitled issue)',
    priority: priorityName,
    score,
    verdict,
    hardBlocked,
    preSignOffBlocked,
    runbookRollbackPass: hasRunbookRollback,
    passedCount: gates.filter((g) => g.passed).length,
    totalGates: gates.length,
    gates,
    openBlockerKeys,
    openSubtaskKeys,
    linkedConfluencePages: validPages.map((p) => ({ id: p.id, title: p.title, url: p.url, version: p.version || null })),
    missingItems,
    remediationChecklist,
    signOff: signOff ? { ...signOff, stale: signOffStale } : null,
    signOffEvents: Array.isArray(signOffEvents) ? signOffEvents.slice(0, 10) : [],
    contentHash,
    ruleHash,
    evaluatedAt: new Date().toISOString(),
  };
}
