import crypto from 'node:crypto';
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { evaluateReleaseReadiness, isValidIssueKey } from './gateEngine.js';

const resolver = new Resolver();

function safeStorageSuffix(issueKey) {
  const clean = String(issueKey || '').trim().toUpperCase();
  if (!isValidIssueKey(clean)) {
    throw new Error(`Invalid Jira issue key: ${clean.slice(0, 32)}`);
  }
  return clean;
}

function signOffStorageKey(issueKey) {
  return `signoff:${safeStorageSuffix(issueKey)}`;
}

function signOffLogStorageKey(issueKey) {
  return `signoff-log:${safeStorageSuffix(issueKey)}`;
}

function historyStorageKey(issueKey) {
  return `history:${safeStorageSuffix(issueKey)}`;
}

function isSafeHttpUrl(u) {
  return typeof u === 'string' && /^https?:\/\//i.test(u);
}

/**
 * Extracts a Confluence pageId ONLY from genuine Atlassian Confluence remote links.
 * Rejects arbitrary /wiki/ URLs (e.g., GitHub wikis) to prevent Gate 3 spoofing.
 */
function extractVerifiedConfluencePageId(linkObj) {
  const appType = String(linkObj?.application?.type || '').toLowerCase();
  const globalId = String(linkObj?.globalId || '');
  const url = String(linkObj?.object?.url || '');

  const isAtlassianCloudWiki = /^https:\/\/[a-z0-9-]+\.atlassian\.net\/wiki\//i.test(url);
  if (!isAtlassianCloudWiki) {
    return null;
  }

  const fromUrl = url.match(/\/pages\/(\d+)/i) || url.match(/pageId=(\d+)/i);
  const fromGlobal = appType === 'com.atlassian.confluence' ? globalId.match(/pageId=(\d+)/i) : null;

  if (fromUrl && fromGlobal && fromUrl[1] !== fromGlobal[1]) {
    // Reject mismatched metadata vs URL pageId
    return null;
  }
  return fromUrl ? fromUrl[1] : fromGlobal ? fromGlobal[1] : null;
}

async function getActingUser(context) {
  const accountId = context?.accountId || context?.principal?.accountId || null;
  try {
    const resp = await api.asUser().requestJira(route`/rest/api/3/myself`, {
      headers: { Accept: 'application/json' },
    });
    if (resp.ok) {
      const me = await resp.json();
      return {
        accountId: me.accountId || accountId,
        displayName: me.displayName || me.emailAddress || accountId || 'Verified User',
      };
    }
  } catch (err) {
    console.warn('[ReleaseGate] /myself lookup failed:', err?.message || err);
  }
  return { accountId, displayName: accountId || 'Verified User' };
}

async function assertUserCanEditIssue(safeKey) {
  const permResp = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?issueKey=${safeKey}&permissions=EDIT_ISSUES`, {
      headers: { Accept: 'application/json' },
    });
  if (!permResp.ok) {
    throw new Error(`Permission check failed (HTTP ${permResp.status}).`);
  }
  const permData = await permResp.json();
  if (!permData?.permissions?.EDIT_ISSUES?.havePermission) {
    throw new Error(`Authorization denied: EDIT_ISSUES permission required on ${safeKey}.`);
  }
}

/**
 * Loads live Jira issue + verified Confluence runbook bodies using user-delegated api.asUser().
 */
async function loadIssueBundle(issueKey) {
  const safeKey = safeStorageSuffix(issueKey);

  const issueResp = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/issue/${safeKey}?fields=summary,description,priority,assignee,status,subtasks,issuelinks`,
      { headers: { Accept: 'application/json' } }
    );

  if (!issueResp.ok) {
    throw new Error(`Jira API returned HTTP ${issueResp.status} for ${safeKey}`);
  }
  const issue = await issueResp.json();

  const confluencePages = [];
  let confluenceFetchError = null;
  try {
    const rlResp = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${safeKey}/remotelink`, {
        headers: { Accept: 'application/json' },
      });
    if (!rlResp.ok) {
      confluenceFetchError = `Jira remote links HTTP ${rlResp.status}`;
    } else {
      const links = await rlResp.json();
      for (const lnk of Array.isArray(links) ? links : []) {
        const pageId = extractVerifiedConfluencePageId(lnk);
        if (!pageId) continue;

        const rawUrl = lnk?.object?.url || '';
        const pageEntry = {
          id: pageId,
          title: lnk?.object?.title || `Confluence Page ${pageId}`,
          url: isSafeHttpUrl(rawUrl) ? rawUrl : '',
          body: '',
          version: null,
          verifiedConfluence: false,
        };

        // Fetch actual Confluence page body (storage format) via user-delegated Confluence v2 API
        try {
          const cfResp = await api
            .asUser()
            .requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, {
              headers: { Accept: 'application/json' },
            });
          if (cfResp.ok) {
            const pageJson = await cfResp.json();
            pageEntry.title = pageJson?.title || pageEntry.title;
            pageEntry.version = pageJson?.version?.number || null;
            pageEntry.body = pageJson?.body?.storage?.value || '';
            pageEntry.verifiedConfluence = true;
          } else {
            confluenceFetchError = `Confluence page ${pageId} HTTP ${cfResp.status}`;
          }
        } catch (cfErr) {
          confluenceFetchError = cfErr?.message || `Confluence page ${pageId} fetch failed`;
        }

        confluencePages.push(pageEntry);
      }
    }
  } catch (err) {
    confluenceFetchError = err?.message || 'Remote link fetch error';
  }

  const [signOff, signOffEvents] = await Promise.all([
    kvs.get(signOffStorageKey(safeKey)),
    kvs.get(signOffLogStorageKey(safeKey)),
  ]);

  return {
    issue,
    confluencePages,
    confluenceFetchError,
    signOff: signOff || null,
    signOffEvents: Array.isArray(signOffEvents) ? signOffEvents : [],
  };
}

async function runAudit(issueKey, { persistHistory = false } = {}) {
  const bundle = await loadIssueBundle(issueKey);
  const report = evaluateReleaseReadiness(bundle);
  if (report.ok) {
    try {
      const histKey = historyStorageKey(report.issueKey);
      const prev = (await kvs.get(histKey)) || [];
      const latestPrev = Array.isArray(prev) && prev.length > 0 ? prev[0] : null;
      // Only write KVS history when explicitly requested OR when ruleHash changed (prevents write amplification)
      if (persistHistory || !latestPrev || latestPrev.ruleHash !== report.ruleHash) {
        const next = [
          {
            evaluatedAt: report.evaluatedAt,
            score: report.score,
            verdict: report.verdict,
            ruleHash: report.ruleHash,
          },
          ...(Array.isArray(prev) ? prev : []),
        ].slice(0, 10);
        await kvs.set(histKey, next);
        report.recentRuns = next;
      } else {
        report.recentRuns = prev;
      }
    } catch (err) {
      console.warn('[ReleaseGate] Failed to read/write audit history:', err?.message || err);
    }
  }
  return report;
}

async function performVerifiedSignOff(issueKey, noteText, context) {
  const safeKey = safeStorageSuffix(issueKey);
  await assertUserCanEditIssue(safeKey);

  // Fail-closed server-side check BEFORE writing sign-off (block if any Gate 1-4 blocker fails!)
  const preCheck = await runAudit(safeKey, { persistHistory: false });
  if (!preCheck.ok || preCheck.preSignOffBlocked) {
    return {
      ...preCheck,
      actionError: 'Sign-off refused (fail-closed): resolve all prerequisite BLOCKER gates (rollback, runbook, open blockers) before recording sign-off.',
    };
  }

  const actor = await getActingUser(context);
  if (!actor.accountId) {
    throw new Error('Cannot record sign-off without a verified Atlassian user accountId.');
  }

  const nowIso = new Date().toISOString();
  const record = {
    issueKey: safeKey,
    approvedByAccountId: actor.accountId,
    approvedByName: actor.displayName,
    note: String(noteText || 'Verified release gates').slice(0, 240),
    contentHash: preCheck.contentHash,
    approvedAt: nowIso,
  };

  // Write immutable per-event KVS key + bounded display log
  const eventKey = `signoff-event:${safeKey}:${Date.now()}:${crypto.randomBytes(4).toString('hex')}`;
  const logKey = signOffLogStorageKey(safeKey);
  const prevLog = (await kvs.get(logKey)) || [];
  const nextLog = [{ action: 'SIGNED_OFF', eventKey, ...record }, ...(Array.isArray(prevLog) ? prevLog : [])].slice(0, 25);

  await Promise.all([
    kvs.set(signOffStorageKey(safeKey), record),
    kvs.set(eventKey, { action: 'SIGNED_OFF', ...record }),
    kvs.set(logKey, nextLog),
  ]);
  return runAudit(safeKey, { persistHistory: true });
}

// --- Jira Issue Panel UI Kit Resolvers (issueKey strictly from Forge context, NEVER payload) ---

resolver.define('getGateReport', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    return evaluateReleaseReadiness({ issue: null });
  }
  return runAudit(issueKey, { persistHistory: false });
});

resolver.define('reEvaluateGate', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    return evaluateReleaseReadiness({ issue: null });
  }
  return runAudit(issueKey, { persistHistory: true });
});

resolver.define('recordSignOff', async ({ payload, context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Missing Jira issue context.');
  }
  return performVerifiedSignOff(issueKey, payload?.note || 'Verified via ReleaseGate Jira Panel', context);
});

resolver.define('clearSignOff', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Missing Jira issue context.');
  }
  const safeKey = safeStorageSuffix(issueKey);
  await assertUserCanEditIssue(safeKey);
  const actor = await getActingUser(context);

  const logKey = signOffLogStorageKey(safeKey);
  const prevLog = (await kvs.get(logKey)) || [];
  const nextLog = [
    {
      action: 'REVOKED',
      issueKey: safeKey,
      approvedByAccountId: actor.accountId || 'unknown',
      approvedByName: actor.displayName,
      approvedAt: new Date().toISOString(),
    },
    ...(Array.isArray(prevLog) ? prevLog : []),
  ].slice(0, 25);

  await Promise.all([kvs.delete(signOffStorageKey(safeKey)), kvs.set(logKey, nextLog)]);
  return runAudit(safeKey, { persistHistory: true });
});

export const handler = resolver.getDefinitions();

// --- Rovo Agent & Atlassian MCP Action Handlers (structured fail-closed responses + user-delegated) ---

export async function evaluateReleaseHandler(payload, context) {
  const issueKey = payload?.issueKey || context?.jira?.issueKey || payload?.context?.jira?.issueKey;
  if (!isValidIssueKey(issueKey)) {
    return {
      ok: false,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      error: 'Please provide a valid Jira issueKey (e.g. KAN-1).',
    };
  }
  try {
    return await runAudit(issueKey, { persistHistory: false });
  } catch (err) {
    return {
      ok: false,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      error: err?.message || 'ReleaseGate evaluation failed.',
    };
  }
}

export async function auditRunbookHandler(payload, context) {
  const issueKey = payload?.issueKey || context?.jira?.issueKey || payload?.context?.jira?.issueKey;
  if (!isValidIssueKey(issueKey)) {
    return {
      ok: false,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      error: 'Please provide a valid Jira issueKey (e.g. KAN-1).',
    };
  }
  try {
    const bundle = await loadIssueBundle(issueKey);
    const report = evaluateReleaseReadiness(bundle);
    const runbookGate = report.gates.find((g) => g.id === 'G3_CONFLUENCE_RUNBOOK');
    const runbookCoveragePass = Boolean(runbookGate?.passed && report.runbookRollbackPass);
    return {
      ok: report.ok && runbookCoveragePass,
      issueKey: report.issueKey,
      linkedConfluenceCount: report.linkedConfluencePages.length,
      linkedConfluencePages: report.linkedConfluencePages,
      runbookRollbackPass: report.runbookRollbackPass,
      rollbackGate: report.gates.find((g) => g.id === 'G2_ROLLBACK_PLAN'),
      runbookGate,
      verdict: runbookCoveragePass ? report.verdict : 'BLOCKED_MISSING_GATES',
      hardBlocked: report.hardBlocked || !runbookCoveragePass,
      ruleHash: report.ruleHash,
    };
  } catch (err) {
    return {
      ok: false,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      error: err?.message || 'Runbook coverage audit failed.',
    };
  }
}

export async function recordSignOffHandler(payload, context) {
  const issueKey = payload?.issueKey || context?.jira?.issueKey || payload?.context?.jira?.issueKey;
  if (!isValidIssueKey(issueKey)) {
    return {
      ok: false,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      error: 'Please provide a valid Jira issueKey (e.g. KAN-1).',
    };
  }
  if (payload?.confirmed !== true) {
    return {
      ok: false,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      error: 'Explicit human confirmation (confirmed: true) is required before recording release sign-off.',
    };
  }
  try {
    const res = await performVerifiedSignOff(issueKey, payload?.note || 'Approved via Rovo / MCP action', context);
    return { ...res, ok: !res.actionError };
  } catch (err) {
    return {
      ok: false,
      verdict: 'BLOCKED_MISSING_GATES',
      hardBlocked: true,
      error: err?.message || 'Sign-off failed.',
    };
  }
}
