import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Code,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

function verdictAppearance(verdict) {
  if (verdict === 'SAFE_TO_SHIP') return 'success';
  if (verdict === 'CAUTION_NEEDS_REVIEW') return 'warning';
  return 'error';
}

function gateLozengeAppearance(gate) {
  if (gate.passed) return 'success';
  return gate.severity === 'BLOCKER' ? 'removed' : 'moved';
}

function formatUtc(iso) {
  if (!iso) return '';
  return String(iso).replace('T', ' ').slice(0, 19) + ' UTC';
}

const App = () => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const loadReport = useCallback(async (forcePersist = false) => {
    setError(null);
    if (!report) setLoading(true);
    else setBusy(true);
    try {
      const res = await invoke(forcePersist ? 'reEvaluateGate' : 'getGateReport');
      setReport(res);
      if (res?.actionError) setError(res.actionError);
    } catch (err) {
      setError(err?.message || 'Failed to evaluate ReleaseGate.');
    } finally {
      setLoading(false);
      setBusy(false);
    }
  }, [report]);

  useEffect(() => {
    invoke('getGateReport')
      .then((res) => setReport(res))
      .catch((err) => setError(err?.message || 'Failed to evaluate ReleaseGate.'))
      .finally(() => setLoading(false));
  }, []);

  const handleSignOff = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke('recordSignOff', {
        note: 'Verified release gates in Jira Issue Panel',
      });
      setReport(res);
      if (res?.actionError) setError(res.actionError);
    } catch (err) {
      setError(err?.message || 'Sign-off failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearSignOff = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke('clearSignOff');
      setReport(res);
    } catch (err) {
      setError(err?.message || 'Failed to revoke sign-off.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Evaluating 5 ReleaseGate safety invariants...</Text>
      </Inline>
    );
  }

  if (!report) {
    return (
      <SectionMessage appearance="error" title="ReleaseGate Evaluation Error">
        <Stack space="space.100">
          <Text>{error || 'Unable to load ReleaseGate report.'}</Text>
          <Button appearance="primary" onClick={() => loadReport(false)}>
            Retry
          </Button>
        </Stack>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.200">
      <SectionMessage
        appearance={verdictAppearance(report.verdict)}
        title={`${report.verdict} — ${report.score}/100 (${report.passedCount}/${report.totalGates} gates passed)`}
      >
        <Stack space="space.050">
          <Text>
            Issue <Strong>{report.issueKey}</Strong> · Priority: <Strong>{report.priority}</Strong> · Proof Hash:{' '}
            <Code>{report.ruleHash}</Code>
          </Text>
          {report.hardBlocked && (
            <Text>
              <Strong>Fail-Closed Enforcement Active:</Strong> Resolve all BLOCKER gates before recording sign-off or
              deploying.
            </Text>
          )}
        </Stack>
      </SectionMessage>

      {error && (
        <SectionMessage appearance="error" title="Action Notice">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      <Inline spread="space-between" alignBlock="center">
        <Heading as="h4">Release Safety Gates ({report.ruleVersion})</Heading>
        <ButtonGroup>
          <Button appearance="subtle" onClick={() => loadReport(true)} isDisabled={busy}>
            Re-Evaluate
          </Button>
          {!report.signOff || report.signOff.stale ? (
            <Button
              appearance="primary"
              onClick={handleSignOff}
              isDisabled={busy || report.preSignOffBlocked}
            >
              {report.signOff?.stale ? 'Re-Sign Release' : 'Record Release Sign-Off'}
            </Button>
          ) : (
            <Button appearance="warning" onClick={handleClearSignOff} isDisabled={busy}>
              Revoke Sign-Off
            </Button>
          )}
        </ButtonGroup>
      </Inline>

      <Stack space="space.100">
        {(report.gates || []).map((g) => (
          <Box key={g.id} padding="space.150" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.050">
              <Inline spread="space-between" alignBlock="center">
                <Text>
                  <Strong>
                    {g.name} ({g.weight} pts)
                  </Strong>
                </Text>
                <Lozenge appearance={gateLozengeAppearance(g)}>
                  {g.passed ? 'PASS' : g.severity}
                </Lozenge>
              </Inline>
              <Text>{g.detail}</Text>
            </Stack>
          </Box>
        ))}
      </Stack>

      {report.signOff && (
        <SectionMessage
          appearance={report.signOff.stale ? 'warning' : 'information'}
          title={report.signOff.stale ? 'Stale Release Sign-Off (Content Changed)' : 'Verified Release Sign-Off (Forge KVS)'}
        >
          <Text>
            Approved by <Strong>{report.signOff.approvedByName || report.signOff.approvedByAccountId}</Strong> at{' '}
            <Code>{formatUtc(report.signOff.approvedAt)}</Code> — {report.signOff.note}
          </Text>
        </SectionMessage>
      )}

      {Array.isArray(report.recentRuns) && report.recentRuns.length > 0 && (
        <Stack space="space.050">
          <Heading as="h5">Recent Audit Proof Runs (Forge KVS)</Heading>
          {report.recentRuns.slice(0, 3).map((r) => (
            <Text key={`${r.ruleHash}-${r.evaluatedAt}`}>
              <Code>{r.ruleHash}</Code> · <Strong>{r.verdict}</Strong> ({r.score}/100) · {formatUtc(r.evaluatedAt)}
            </Text>
          ))}
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
