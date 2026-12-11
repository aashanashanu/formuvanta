import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import type {
  ImpactAssessment,
  ImpactFinding,
  ImpactPath,
  ImpactSeverity,
} from '../../../src/shared/impact';
import { buildImpactGraph } from '../../../src/domain/impact-graph';
import type { Ingredient, IngredientVersion, Supplier } from '../../../src/db/repositories/registry';
import Management from './Management';

type DashboardData = {
  totalIngredients: number; activeSuppliers: number; openChanges: number;
  affectedProducts: number; affectedLots: number; pendingReviews: number;
  highSeverityFindings: number;
};
type ProductLabelRow = {
  productId: string; productName: string; sku: string; labelId: string;
  labelVersion: number | null; effectiveDate: string | null;
  labelText: string; declarations: string[];
};
type ProductionRow = {
  lotId: string; lotCode: string; producedOn: string; status: string;
  productName: string; consumedVersions: number; shipmentReferences: string[];
};
type AuditRow = {
  id: string; assessmentId: string | null; action: string; entityType: string;
  entityId: string; entityLabel: string; details: string; createdAt: string;
};
type QualityTask = {
  id: string; findingId: string; findingLabel?: string; status: string; reviewerAccountId: string | null;
  idempotencyKey: string; issueKey: string | null; issueStatus: string | null;
};
type PendingDecision = {
  qualityTaskId: string;
  decision: 'NEEDS_REVIEW' | 'CONFIRMED_FINDING' | 'DISMISSED_FINDING';
  rationale: string;
  idempotencyKey: string;
};

async function call<T>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import('@forge/bridge');
  const result = await invoke<T>(name, payload);
  if (typeof result === 'object' && result !== null && 'body' in result) {
    return (result as { body: T }).body;
  }
  return result as Awaited<T>;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The request failed.';
}

function titleCase(value: string): string {
  return value.toLowerCase().split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

function entityTypeLabel(type: string): string {
  return titleCase(type);
}

function entityDisplayName(finding: ImpactFinding): string {
  return finding.entityName ?? finding.entityId;
}

function formatAuditDetails(details: string): string {
  try {
    const parsed: unknown = JSON.parse(details);
    if (typeof parsed !== 'object' || parsed === null) return details;
    const visible = Object.entries(parsed as Record<string, unknown>)
      .filter(([key, value]) => !/id$|key$/i.test(key) && typeof value !== 'object')
      .map(([key, value]) => `${titleCase(key.replace(/([A-Z])/g, '_$1'))}: ${String(value)}`);
    return visible.length ? visible.join(' · ') : '';
  } catch {
    return details;
  }
}

function severityLabel(severity: ImpactSeverity): string {
  return severity.charAt(0) + severity.slice(1).toLowerCase();
}

function pathsForFinding(paths: ImpactPath[], finding: ImpactFinding): ImpactPath[] {
  return paths.filter((path) => {
    switch (finding.entityType) {
      case 'INGREDIENT': return path.ingredientIds.includes(finding.entityId);
      case 'RECIPE': return path.recipeId === finding.entityId;
      case 'PRODUCT': return path.productId === finding.entityId;
      case 'LABEL': return path.labelId === finding.entityId;
      case 'PRODUCTION_LOT': return path.productionLotId === finding.entityId;
      case 'SHIPMENT': return path.shipmentId === finding.entityId;
    }
  });
}

function relationshipPath(path: ImpactPath): string {
  return path.edges.map((edge) => `${titleCase(edge.sourceType)} → ${titleCase(edge.relationship)} → ${titleCase(edge.targetType)}`).join(' · ');
}

export default function ImpactWorkspace() {
  const [view, setView] = useState<'overview' | 'simulator' | 'graph' | 'products' | 'production' | 'quality' | 'evidence' | 'management'>('overview');
  const [managementVisited, setManagementVisited] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [assessments, setAssessments] = useState<{ id: string; change_event_id: string; status: string; label?: string }[]>([]);
  const [assessment, setAssessment] = useState<ImpactAssessment | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [versions, setVersions] = useState<IngredientVersion[]>([]);
  const [products, setProducts] = useState<ProductLabelRow[]>([]);
  const [production, setProduction] = useState<ProductionRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [qualityTasks, setQualityTasks] = useState<QualityTask[]>([]);
  const [pendingDecision, setPendingDecision] = useState<PendingDecision | null>(null);
  const [projectKey, setProjectKey] = useState('');
  const [configuredProject, setConfiguredProject] = useState<string | null>(null);
  const [reviewerAccountId, setReviewerAccountId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [ingredientId, setIngredientId] = useState('');
  const [beforeId, setBeforeId] = useState('');
  const [afterId, setAfterId] = useState('');
  const [search, setSearch] = useState('');
  const [severity, setSeverity] = useState<'ALL' | ImpactSeverity>('ALL');
  const [selectedFinding, setSelectedFinding] = useState<ImpactFinding | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      call<DashboardData>('getDashboard'),
      call<{ id: string; change_event_id: string; status: string; label?: string }[]>('listImpactAssessments', { limit: 100 }),
      call<Supplier[]>('listSuppliers', { limit: 100 }),
      call<ProductLabelRow[]>('listProductsAndLabels'),
      call<ProductionRow[]>('listProductionAndShipments'),
      call<AuditRow[]>('listAudit', { limit: 100 }),
      call<QualityTask[]>('listQualityTasks'),
      call<{ projectKey: string | null }>('getQualityProjectSetting'),
    ]).then(([nextDashboard, nextAssessments, nextSuppliers, nextProducts, nextProduction, nextAudit, nextTasks, nextProject]) => {
      if (!active) return;
      setDashboard(nextDashboard);
      setAssessments(nextAssessments);
      setSuppliers(nextSuppliers);
      setSupplierId((current) => nextSuppliers.some((item) => item.id === current) ? current : nextSuppliers[0]?.id ?? '');
      setProducts(nextProducts);
      setProduction(nextProduction);
      setAudit(nextAudit);
      setQualityTasks(nextTasks);
      setConfiguredProject(nextProject.projectKey);
      setProjectKey(nextProject.projectKey ?? '');
    }).catch((cause) => { if (active) setError(message(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!supplierId) {
      setIngredients([]);
      setIngredientId('');
      return;
    }
    call<Ingredient[]>('listIngredients', { supplierId, limit: 100 })
      .then((items) => {
        if (!active) return;
        setIngredients(items);
        setIngredientId((current) => items.some((item) => item.id === current) ? current : items[0]?.id ?? '');
      })
      .catch((cause) => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [supplierId]);

  useEffect(() => {
    let active = true;
    if (!ingredientId) {
      setVersions([]);
      setBeforeId('');
      setAfterId('');
      return;
    }
    call<IngredientVersion[]>('listIngredientVersions', { ingredientId, limit: 100 })
      .then((items) => {
        if (!active) return;
        setVersions(items);
        setBeforeId(items[0]?.id ?? '');
        setAfterId(items[1]?.id ?? '');
      })
      .catch((cause) => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [ingredientId]);

  async function openAssessment(id: string) {
    setBusy(true);
    setError('');
    try {
      const result = await call<ImpactAssessment | null>('getImpactAssessment', { assessmentId: id });
      if (!result) throw new Error('Assessment not found.');
      setAssessment(result);
      setSelectedFinding(result.findings[0] ?? null);
      setView('graph');
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function simulate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ingredientId || !beforeId || !afterId || beforeId === afterId) {
      setError('Choose two different published versions for this ingredient.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const key = crypto.randomUUID();
      const result = await call<ImpactAssessment>('createImpactAssessment', {
        ingredientId, previousVersionId: beforeId, proposedVersionId: afterId, idempotencyKey: key,
      });
      setAssessment(result);
      setSelectedFinding(result.findings[0] ?? null);
      setNotice(`Assessment for ${result.label ?? 'the selected change'} created. This simulation did not change production or label status.`);
      setAssessments((current) => [{ id: result.id, change_event_id: result.changeEventId, status: result.status, label: result.label }, ...current]);
      setView('graph');
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function configureProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.confirm(`Configure Jira project ${projectKey}?`)) return;
    setBusy(true);
    setError('');
    try {
      const result = await call<{ projectKey: string }>('configureQualityProject', { projectKey, confirm: true });
      setConfiguredProject(result.projectKey);
      setNotice(`Jira project ${result.projectKey} configured.`);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function createReview() {
    if (!selectedFinding || !assessment) {
      setError('Select an impact finding before creating a review.');
      return;
    }
    if (!reviewerAccountId.trim()) {
      setError('Enter the Jira reviewer account ID.');
      return;
    }
    if (!window.confirm('Create a Jira quality-review issue for the selected finding?')) return;
    setBusy(true);
    setError('');
    try {
      const result = await call<QualityTask>('createQualityReviewTask', {
        findingId: selectedFinding.id,
        idempotencyKey: crypto.randomUUID(),
        reviewerAccountId: reviewerAccountId.trim(),
        confirm: true,
      });
      setQualityTasks((current) => [result, ...current.filter((item) => item.id !== result.id)]);
      setNotice(`Quality review created${result.issueKey ? ` as Jira issue ${result.issueKey}` : ''}.`);
    } catch (cause) {
      setError(message(cause));
      try {
        setQualityTasks(await call<QualityTask[]>('listQualityTasks'));
      } catch (reloadCause) {
        setError(`${message(cause)} Task reconciliation also failed: ${message(reloadCause)}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitDecision(task: QualityTask, request: PendingDecision) {
    setBusy(true);
    setError('');
    try {
      await call<{ id: string; decision: string }>('recordQualityDecision', {
        qualityTaskId: request.qualityTaskId,
        decision: request.decision,
        rationale: request.rationale,
        idempotencyKey: request.idempotencyKey,
        confirm: true,
      });
      setPendingDecision(null);
      setNotice(`Quality decision "${titleCase(request.decision)}" recorded${task.issueKey ? ` for ${task.issueKey}` : ''}.`);
      setQualityTasks((current) => current.map((item) => item.id === task.id
        ? { ...item, status: request.decision === 'NEEDS_REVIEW' ? 'OPEN' : 'COMPLETE' } : item));
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function recordDecision(task: QualityTask, decision: PendingDecision['decision']) {
    const rationale = window.prompt('Enter the reviewer rationale (5–4000 characters):');
    if (!rationale) return;
    if (!window.confirm(`Record the quality decision "${decision}"? This does not release or dispose product.`)) return;
    const request: PendingDecision = {
      qualityTaskId: task.id,
      decision,
      rationale,
      idempotencyKey: pendingDecision?.qualityTaskId === task.id
        && pendingDecision.decision === decision
        && pendingDecision.rationale === rationale
        ? pendingDecision.idempotencyKey
        : crypto.randomUUID(),
    };
    setPendingDecision(request);
    await submitDecision(task, request);
  }

  async function retryDecision(task: QualityTask) {
    if (!pendingDecision || pendingDecision.qualityTaskId !== task.id) return;
    if (!window.confirm('Retry this decision using the same idempotency key and complete any missing task or audit writes?')) return;
    await submitDecision(task, pendingDecision);
  }

  async function retryReview(task: QualityTask) {
    if (!task.reviewerAccountId) {
      setError('The pending review task has no reviewer assigned.');
      return;
    }
    if (!window.confirm('Retry Jira issue creation? FormuVanta will first search Jira for the existing request marker.')) return;
    setBusy(true);
    setError('');
    try {
      const result = await call<QualityTask>('createQualityReviewTask', {
        findingId: task.findingId,
        idempotencyKey: task.idempotencyKey,
        reviewerAccountId: task.reviewerAccountId,
        confirm: true,
      });
      setQualityTasks((current) => [result, ...current.filter((item) => item.id !== result.id)]);
      setNotice(`Jira issue linked${result.issueKey ? ` as ${result.issueKey}` : ''}.`);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function refreshIssueStatus(task: QualityTask) {
    setBusy(true);
    setError('');
    try {
      const result = await call<{ issueKey: string; issueStatus: string }>('refreshQualityTaskStatus', {
        qualityTaskId: task.id,
      });
      setQualityTasks((current) => current.map((item) => item.id === task.id
        ? { ...item, issueStatus: result.issueStatus } : item));
      setNotice(`Jira status refreshed: ${result.issueKey} is ${result.issueStatus}.`);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  const graphModel = useMemo(
    () => assessment ? buildImpactGraph(assessment, search, severity) : null,
    [assessment, search, severity],
  );
  const graph = useMemo(() => ({
    findingCount: graphModel?.findingCount ?? 0,
    nodes: graphModel?.nodes.map((node) => ({
      id: node.id,
      type: 'default' as const,
      position: node.position,
      data: { label: node.label },
      style: node.finding ? {
        border: `2px solid ${node.finding.severity === 'CRITICAL' ? '#ae2a19' : node.finding.severity === 'HIGH' ? '#c9372c' : node.finding.severity === 'MEDIUM' ? '#b65c02' : '#216e4e'}`,
        borderRadius: 8,
        background: '#fff',
        width: 180,
        fontSize: 11,
      } : undefined,
    })) ?? [],
    edges: graphModel?.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.label,
      markerEnd: { type: MarkerType.ArrowClosed },
    })) ?? [],
  }), [graphModel]);

  return (
    <section className="impact-workspace">
      <nav className="workspace-tabs" aria-label="FormuVanta workspace">
        {[
          ['overview', 'Overview'], ['simulator', 'Change Simulator'], ['graph', 'Impact Explorer'],
          ['products', 'Products & Labels'], ['production', 'Production & Shipments'], ['evidence', 'Evidence & Audit'],
          ['quality', 'Quality Workflows'], ['management', 'Manage Records'],
        ].map(([id, label]) => (
          <button type="button" key={id} className={view === id ? 'active' : ''} onClick={() => {
            const nextView = id as typeof view;
            setView(nextView);
            if (nextView === 'management') setManagementVisited(true);
          }}>{label}</button>
        ))}
      </nav>

      {error && <p className="registry-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {loading ? <div className="impact-loading">Loading FormuVanta data…</div> : (
        <>
          {view === 'overview' && (
            <div>
              <p className="eyebrow">QUALITY INTELLIGENCE</p>
              <h2>Overview</h2>
              {dashboard ? (
                <div className="metric-grid">
                  {[
                    ['Total ingredients', dashboard.totalIngredients],
                    ['Active suppliers', dashboard.activeSuppliers],
                    ['Open specification changes', dashboard.openChanges],
                    ['Affected products', dashboard.affectedProducts],
                    ['Lots requiring investigation', dashboard.affectedLots],
                    ['Pending quality reviews', dashboard.pendingReviews],
                    ['High-severity findings', dashboard.highSeverityFindings],
                  ].map(([label, value]) => <article className="metric-card" key={String(label)}><span>{label}</span><strong>{value}</strong></article>)}
                </div>
              ) : <p>Dashboard data is unavailable.</p>}
              <h3>Recent assessments</h3>
              {assessments.length === 0 ? (
                <div className="empty-state"><span className="empty-state-icon">01</span><div><h3>No impact assessments yet</h3><p>Use the Change Simulator to create the first deterministic assessment.</p></div></div>
              ) : (
                <div className="assessment-list">
                  {assessments.map((item) => <button type="button" key={item.id} disabled={busy} onClick={() => void openAssessment(item.id)}>
                    <strong>{item.label ?? 'Impact assessment'}</strong><span>{titleCase(item.status)}</span>
                  </button>)}
                </div>
              )}
            </div>
          )}

          {view === 'simulator' && (
            <div>
              <p className="eyebrow">CHANGE SIMULATOR</p>
              <h2>Simulate a specification change</h2>
              <p>Choose a previous and proposed published version. The result is a persisted, immutable assessment and does not mutate lots or labels.</p>
              <form onSubmit={simulate} className="simulator-form">
                <label>Supplier<select value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
                  <option value="">Select supplier</option>{suppliers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>
                <label>Ingredient<select value={ingredientId} onChange={(event) => setIngredientId(event.target.value)}>
                  <option value="">Select ingredient</option>{ingredients.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>
                <label>Previous version<select value={beforeId} onChange={(event) => setBeforeId(event.target.value)}>
                  <option value="">Select previous</option>{versions.map((item) => <option key={item.id} value={item.id}>Version {item.version_number}</option>)}
                </select></label>
                <label>Proposed version<select value={afterId} onChange={(event) => setAfterId(event.target.value)}>
                  <option value="">Select proposed</option>{versions.map((item) => <option key={item.id} value={item.id}>Version {item.version_number}</option>)}
                </select></label>
                <button type="submit" disabled={busy || !beforeId || !afterId || beforeId === afterId}>{busy ? 'Assessing…' : 'Run impact assessment'}</button>
              </form>
              {versions.length === 0 && <p className="impact-empty">No published ingredient versions are available.</p>}
            </div>
          )}

          {view === 'graph' && (
            <div>
              <p className="eyebrow">ASSESSMENT-SCOPED GRAPH</p>
              <h2>Impact Explorer</h2>
              {!assessment ? (
                <div className="empty-state"><span className="empty-state-icon">02</span><div><h3>No assessment selected</h3><p>Select a recent assessment or run a change simulation.</p></div></div>
              ) : (
                <div className="explorer-layout">
                  <div className="graph-toolbar">
                    <label>Search<input value={search} onChange={(event) => { setSearch(event.target.value); setSelectedFinding(null); }} placeholder="Name, type or description" /></label>
                    <label>Severity<select value={severity} onChange={(event) => { setSeverity(event.target.value as 'ALL' | ImpactSeverity); setSelectedFinding(null); }}>
                      <option>ALL</option><option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option>
                    </select></label>
                    <span className={`severity-pill severity-${assessment.severity.toLowerCase()}`}>{severityLabel(assessment.severity)}</span>
                    <span>{assessment.requiresReview ? 'Human review required' : 'No recorded review trigger'}</span>
                  </div>
                    <p className="registry-hint">Each arrow is a persisted direct relationship. An indirect path means the changed ingredient is nested inside another ingredient.</p>
                    {graph.findingCount === 0 ? <p className="impact-empty">No findings match the current search and severity filters.</p> : (
                    <div className="graph-panel">
                      <ReactFlow
                        nodes={graph.nodes}
                        edges={graph.edges}
                        fitView
                        nodesDraggable
                        nodesConnectable={false}
                        onNodeClick={(_event: MouseEvent, node: Node) => {
                          const finding = graphModel?.nodes.find((item) => item.id === node.id)?.finding;
                          setSelectedFinding(finding ?? null);
                        }}
                      >
                        <Background />
                        <Controls />
                        <MiniMap />
                      </ReactFlow>
                    </div>
                  )}
                  <aside className="finding-detail">
                    <p className="eyebrow">SELECTED FINDING</p>
                    {selectedFinding ? (
                      <>
                        <h3>{entityDisplayName(selectedFinding)}</h3>
                        <p>{entityTypeLabel(selectedFinding.entityType)}</p>
                        <p>{selectedFinding.description}</p>
                        <p>Severity: <strong>{severityLabel(selectedFinding.severity)}</strong></p>
                        <p>Evidence status: <strong>{titleCase(selectedFinding.evidenceStatus)}</strong></p>
                        <h4>Evidence</h4>
                        {selectedFinding.evidenceReferences.length ? <ul>{selectedFinding.evidenceReferences.map((item) => <li key={item}>{item}</li>)}</ul> : <p>None recorded.</p>}
                        <details className="registry-hint">
                          <summary>Persisted relationship paths</summary>
                          {pathsForFinding(assessment.paths, selectedFinding).length === 0
                            ? <p>No relationship path was recorded for this finding.</p>
                            : <ul>{pathsForFinding(assessment.paths, selectedFinding).slice(0, 20).map((path, index) => (
                              <li key={`${path.recipeId}:${path.productId}:${path.labelId}:${path.productionLotId}:${path.shipmentId}:${index}`}>
                                {path.indirect ? 'Indirect path' : 'Direct path'}{path.edges.length ? `: ${relationshipPath(path)}` : ': changed ingredient'}
                              </li>
                            ))}</ul>}
                          {pathsForFinding(assessment.paths, selectedFinding).length > 20 && <p>Showing the first 20 recorded paths.</p>}
                        </details>
                        <details className="registry-hint"><summary>Technical IDs (for Rovo and MCP tools)</summary>
                          <p>Finding ID: <code>{selectedFinding.id}</code></p>
                          <p>Entity ID: <code>{selectedFinding.entityId}</code></p>
                          <p>Assessment ID: <code>{assessment.id}</code></p>
                        </details>
                      </>
                    ) : <p>Select a graph node to inspect evidence.</p>}
                  </aside>
                  <div className="comparison-summary">
                    <h3>Previous → Proposed</h3>
                    <p>Supplier: {assessment.comparison.supplierComparison}. Formulation: {assessment.comparison.formulationChanged ? 'changed' : 'unchanged'}.</p>
                    {assessment.comparison.addedDeclarations.map((item) => <p key={`${item.allergenId}:added`}>Added: {item.allergenName} — {item.declarationType}</p>)}
                    {assessment.comparison.removedDeclarations.map((item) => <p key={`${item.allergenId}:removed`}>Removed declaration: {item.allergenName} — {item.declarationType}; absence is not proof of safety.</p>)}
                    {assessment.unresolved.length > 0 && <div><h4>Unresolved</h4><ul>{assessment.unresolved.map((item, index) => <li key={`${item}:${index}`}>{item}</li>)}</ul></div>}
                    <h4>Current formulation vs historical production</h4>
                    <p>Current formulation findings: ingredients, recipes, products, and labels.</p>
                    <p>Historical impact: production lots and shipments based only on actual consumed ingredient versions.</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {view === 'products' && (
            <div>
              <p className="eyebrow">PRODUCT &amp; LABEL REGISTRY</p><h2>Products and Labels</h2>
              {products.length === 0 ? <p className="impact-empty">No product or label records are available.</p> : (
                <div className="data-table"><table><thead><tr><th>Product</th><th>SKU</th><th>Label version</th><th>Effective</th><th>Label</th><th>Declarations</th></tr></thead><tbody>
                  {products.map((item) => <tr key={`${item.productId}:${item.labelId}`}><td>{item.productName}</td><td>{item.sku}</td><td>{item.labelVersion ?? 'No label'}</td><td>{item.effectiveDate ?? '—'}</td><td>{item.labelText || 'No label text'}</td><td>{item.declarations.length ? item.declarations.join(', ') : 'None recorded'}</td></tr>)}
                </tbody></table></div>
              )}
            </div>
          )}

          {view === 'production' && (
            <div>
              <p className="eyebrow">PRODUCTION &amp; SHIPMENTS</p><h2>Historical lot impact</h2>
              {production.length === 0 ? <p className="impact-empty">No production or shipment records are available.</p> : (
                <div className="data-table"><table><thead><tr><th>Lot</th><th>Product</th><th>Produced</th><th>Status</th><th>Consumed versions</th><th>Shipments</th></tr></thead><tbody>
                  {production.map((item) => <tr key={item.lotId}><td><code>{item.lotCode}</code></td><td>{item.productName}</td><td>{item.producedOn}</td><td>{item.status}</td><td>{item.consumedVersions}</td><td>{item.shipmentReferences.join(', ') || 'No shipment recorded'}</td></tr>)}
                </tbody></table></div>
              )}
            </div>
          )}

          {view === 'quality' && (
            <div>
              <p className="eyebrow">QUALITY WORKFLOWS</p>
              <h2>Jira review coordination</h2>
              <form className="simulator-form" onSubmit={configureProject}>
                <label>Jira project key
                  <input value={projectKey} onChange={(event) => setProjectKey(event.target.value.toUpperCase())} pattern="[A-Z][A-Z0-9]+" required maxLength={20} />
                </label>
                <button type="submit" disabled={busy}>Configure project</button>
              </form>
              <p>Configured project: <strong>{configuredProject ?? 'Not configured'}</strong></p>
              <h3>Create review from selected finding</h3>
              {selectedFinding ? (
                <div className="evidence-summary">
                  <p><strong>{entityTypeLabel(selectedFinding.entityType)}</strong>: {entityDisplayName(selectedFinding)}</p>
                  <p>{selectedFinding.description}</p>
                  <label>Jira reviewer account ID
                    <input value={reviewerAccountId} onChange={(event) => setReviewerAccountId(event.target.value)} maxLength={128} />
                  </label>
                  <p className="registry-hint">Find it in the reviewer's Jira profile URL: /jira/people/&lt;account ID&gt;.</p>
                  <button type="button" disabled={busy || !configuredProject} onClick={() => void createReview()}>
                    Create Jira quality review
                  </button>
                </div>
              ) : <p className="impact-empty">Select a finding in the Impact Explorer first.</p>}
              <h3>Tasks</h3>
              {qualityTasks.length === 0 ? <p className="impact-empty">No quality tasks have been created.</p> : (
                <div className="audit-list">
                  {qualityTasks.map((task) => (
                    <article key={task.id}>
                      <strong>{task.issueKey ?? 'Jira issue pending'}</strong>
                      <code>{titleCase(task.status)} / {task.issueKey
                        ? titleCase(task.issueStatus ?? 'Status unavailable')
                        : 'Awaiting Jira reconciliation'}</code>
                      <div>
                        <p>{task.findingLabel ?? 'Impact finding'}</p>
                        <p>Reviewer: {task.reviewerAccountId ?? 'Not assigned'}</p>
                        {task.issueKey
                          ? <button type="button" disabled={busy} onClick={() => void refreshIssueStatus(task)}>Refresh Jira status</button>
                          : <button type="button" disabled={busy} onClick={() => void retryReview(task)}>Retry Jira issue creation</button>}
                        <button type="button" disabled={busy || task.status === 'COMPLETE'} onClick={() => void recordDecision(task, 'NEEDS_REVIEW')}>Needs review</button>
                        <button type="button" disabled={busy || task.status === 'COMPLETE'} onClick={() => void recordDecision(task, 'CONFIRMED_FINDING')}>Confirm finding</button>
                        <button type="button" disabled={busy || task.status === 'COMPLETE'} onClick={() => void recordDecision(task, 'DISMISSED_FINDING')}>Dismiss finding</button>
                        {pendingDecision?.qualityTaskId === task.id && (
                          <button type="button" disabled={busy} onClick={() => void retryDecision(task)}>Retry decision and audit completion</button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {view === 'evidence' && (
            <div>
              <p className="eyebrow">EVIDENCE &amp; AUDIT</p><h2>Preserved history</h2>
              {assessment && <div className="evidence-summary"><h3>Selected assessment evidence</h3>{assessment.findings.flatMap((finding) => finding.evidenceReferences).filter((item, index, items) => items.indexOf(item) === index).map((item) => <p key={item}><code>{item}</code></p>)}</div>}
              {audit.length === 0 ? <p className="impact-empty">No audit events are available.</p> : (
                <div className="audit-list">{audit.map((item) => <article key={item.id}><strong>{titleCase(item.action)}</strong><code>{titleCase(item.entityType)}{/^[0-9a-f-]{36}$/i.test(item.entityLabel) ? '' : `: ${item.entityLabel}`}</code><p>{formatAuditDetails(item.details)}</p><time>{item.createdAt}</time></article>)}</div>
              )}
            </div>
          )}

          <div hidden={view !== 'management'}>{managementVisited && <Management />}</div>
        </>
      )}
    </section>
  );
}
