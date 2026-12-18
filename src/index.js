import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { evaluateReleaseReadiness } from './gateEngine.js';

const resolver = new Resolver();

function signOffStorageKey(issueKey) {
  return `signoff:${String(issueKey || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '')}`;
}

function historyStorageKey(issueKey) {
  return `history:${String(issueKey || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '')}`;
}

/**
 * Fetches live Jira issue details + linked Confluence pages (via Jira remote links) + stored KVS sign-off.
 */
async function loadIssueBundle(issueKey) {
  const safeKey = String(issueKey || '').trim().toUpperCase();
  if (!safeKey || !/^[A-Z][A-Z0-9_]+-\d+$/.test(safeKey)) {
    return { issue: null, confluencePages: [], signOff: null };
  }

  const issueResp = await api
    .asApp()
    .requestJira(
      route`/rest/api/3/issue/${safeKey}?fields=summary,description,priority,assignee,status,subtasks,issuelinks`,
      { headers: { Accept: 'application/json' } }
    );

  if (!issueResp.ok) {
    throw new Error(`Jira API returned HTTP ${issueResp.status} for ${safeKey}`);
  }
  const issue = await issueResp.json();

  // Fetch remote links to detect linked Confluence pages/runbooks
  const confluencePages = [];
  try {
    const rlResp = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${safeKey}/remotelink`, {
        headers: { Accept: 'application/json' },
      });
    if (rlResp.ok) {
      const links = await rlResp.json();
      for (const lnk of Array.isArray(links) ? links : []) {
        const url = lnk?.object?.url || '';
        const title = lnk?.object?.title || '';
        const appType = lnk?.application?.type || '';
        if (url.includes('/wiki/') || appType.includes('confluence')) {
          confluencePages.push({
            id: lnk?.globalId || lnk?.id || url,
            title: title || 'Linked Confluence Page',
            url,
            excerpt: lnk?.object?.summary || '',
          });
        }
      }
    }
  } catch (err) {
    console.warn(`[ReleaseGate] Could not fetch remote links for ${safeKey}:`, err?.message || err);
  }

  const signOff = (await kvs.get(signOffStorageKey(safeKey))) || null;
  return { issue, confluencePages, signOff };
}

async function runAuditAndPersist(issueKey) {
  const bundle = await loadIssueBundle(issueKey);
  const report = evaluateReleaseReadiness(bundle);
  if (report.ok) {
    try {
      const prev = (await kvs.get(historyStorageKey(report.issueKey))) || [];
      const next = [
        {
          evaluatedAt: report.evaluatedAt,
          score: report.score,
          verdict: report.verdict,
          ruleHash: report.ruleHash,
        },
        ...(Array.isArray(prev) ? prev : []),
      ].slice(0, 10);
      await kvs.set(historyStorageKey(report.issueKey), next);
      report.recentRuns = next;
    } catch (err) {
      console.warn('[ReleaseGate] Failed to save audit history:', err?.message || err);
    }
  }
  return report;
}

// --- Jira Issue Panel UI Kit Resolvers ---

resolver.define('getGateReport', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    return evaluateReleaseReadiness({ issue: null });
  }
  return runAuditAndPersist(issueKey);
});

resolver.define('recordSignOff', async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Missing issueKey for ReleaseGate sign-off.');
  }
  const approver = String(payload?.approver || context?.accountId || 'Release Owner').slice(0, 80);
  const note = String(payload?.note || 'Verified via ReleaseGate Jira Panel').slice(0, 240);
  const record = {
    issueKey: issueKey.toUpperCase(),
    approvedBy: approver,
    note,
    approvedAt: new Date().toISOString(),
  };
  await kvs.set(signOffStorageKey(issueKey), record);
  return runAuditAndPersist(issueKey);
});

resolver.define('clearSignOff', async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Missing issueKey.');
  }
  await kvs.delete(signOffStorageKey(issueKey));
  return runAuditAndPersist(issueKey);
});

export const handler = resolver.getDefinitions();

// --- Rovo Agent & Atlassian MCP Action Handlers ---

export async function evaluateReleaseHandler(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) {
    return {
      ok: false,
      verdict: 'BLOCKED_MISSING_GATES',
      error: 'Please specify a Jira issueKey (e.g. RG-101).',
    };
  }
  return runAuditAndPersist(issueKey);
}

export async function auditRunbookHandler(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) {
    return { ok: false, error: 'Missing issueKey.' };
  }
  const bundle = await loadIssueBundle(issueKey);
  const report = evaluateReleaseReadiness(bundle);
  return {
    ok: report.ok,
    issueKey: report.issueKey,
    linkedConfluenceCount: bundle.confluencePages.length,
    linkedConfluencePages: bundle.confluencePages.map((p) => ({ title: p.title, url: p.url })),
    rollbackGate: report.gates.find((g) => g.id === 'G2_ROLLBACK_PLAN'),
    runbookGate: report.gates.find((g) => g.id === 'G3_CONFLUENCE_RUNBOOK'),
    verdict: report.verdict,
    ruleHash: report.ruleHash,
  };
}

export async function recordSignOffHandler(payload) {
  const issueKey = payload?.issueKey || payload?.context?.jira?.issueKey;
  if (!issueKey) {
    return { ok: false, error: 'Missing issueKey.' };
  }
  const record = {
    issueKey: String(issueKey).toUpperCase(),
    approvedBy: String(payload?.approver || 'Rovo / MCP Operator').slice(0, 80),
    note: String(payload?.note || 'Approved via ReleaseGate MCP action').slice(0, 240),
    approvedAt: new Date().toISOString(),
  };
  await kvs.set(signOffStorageKey(issueKey), record);
  return runAuditAndPersist(issueKey);
}
