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
  if (verdict === 'SAFE_TO_SHIP') return 'confirmation';
  if (verdict === 'CAUTION_NEEDS_REVIEW') return 'warning';
  return 'error';
}

function gateLozengeAppearance(gate) {
  if (gate.passed) return 'success';
  return gate.severity === 'BLOCKER' ? 'removed' : 'moved';
}

const App = () => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke('getGateReport');
      setReport(res);
    } catch (err) {
      setError(err?.message || 'Failed to evaluate ReleaseGate.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleSignOff = async () => {
    setBusy(true);
    try {
      const res = await invoke('recordSignOff', {
        issueKey: report?.issueKey,
        approver: 'Release Owner (Jira Panel)',
        note: 'Verified release gates in Jira Issue Panel',
      });
      setReport(res);
    } catch (err) {
      setError(err?.message || 'Sign-off failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearSignOff = async () => {
    setBusy(true);
    try {
      const res = await invoke('clearSignOff', { issueKey: report?.issueKey });
      setReport(res);
    } catch (err) {
      setError(err?.message || 'Failed to clear sign-off.');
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

  if (error) {
    return (
      <SectionMessage appearance="error" title="ReleaseGate Evaluation Error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  if (!report) return null;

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
              <Strong>Fail-Closed Enforcement Active:</Strong> Resolve all BLOCKER gates before merging or deploying.
            </Text>
          )}
        </Stack>
      </SectionMessage>

      <Inline spread="space-between" alignBlock="center">
        <Heading as="h4">Release Safety Gates ({report.ruleVersion})</Heading>
        <ButtonGroup>
          <Button appearance="subtle" onClick={loadReport} isDisabled={busy}>
            Re-Evaluate
          </Button>
          {!report.signOff ? (
            <Button appearance="primary" onClick={handleSignOff} isDisabled={busy}>
              Record Release Sign-Off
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
                <Strong>
                  {g.name} ({g.weight} pts)
                </Strong>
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
        <SectionMessage appearance="information" title="Recorded Release Sign-Off (Forge KVS)">
          <Text>
            Approved by <Strong>{report.signOff.approvedBy}</Strong> at <Code>{report.signOff.approvedAt}</Code> —{' '}
            {report.signOff.note}
          </Text>
        </SectionMessage>
      )}

      {Array.isArray(report.gates) && report.gates.some((g) => !g.passed) && (
        <Stack space="space.050">
          <Heading as="h5">Remediation Checklist</Heading>
          {report.gates
            .filter((g) => !g.passed)
            .map((g) => (
              <Text key={`rem-${g.id}`}>
                • <Strong>{g.name}</Strong> ({g.severity}): {g.detail}
              </Text>
            ))}
        </Stack>
      )}

      {Array.isArray(report.recentRuns) && report.recentRuns.length > 0 && (
        <Stack space="space.050">
          <Heading as="h5">Recent Audit Proof Runs (Forge KVS)</Heading>
          {report.recentRuns.slice(0, 3).map((r, idx) => (
            <Text key={`run-${idx}`}>
              <Code>{r.ruleHash}</Code> · <Strong>{r.verdict}</Strong> ({r.score}/100) · {r.evaluatedAt}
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
