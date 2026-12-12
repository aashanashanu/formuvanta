import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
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
import JiraSearchSelect, { type JiraSearchOption } from './JiraSearchSelect';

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
type JiraProject = { key: string; name: string };
type JiraIssueType = { id: string; name: string };
type JiraReviewer = { accountId: string; displayName: string };

async function call<T>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import('@forge/bridge');
  const result = await invoke<T>(name, payload);
  if (typeof result === 'object' && result !== null && 'body' in result) {
    return (result as { body: T }).body;
  }
  return result as Awaited<T>;
}

async function findJiraProjects(query: string): Promise<JiraSearchOption[]> {
  const projects = await call<JiraProject[]>('searchQualityProjects', { query });
  return projects.map((project) => ({ id: project.key, label: `${project.name} (${project.key})` }));
}

async function findJiraReviewers(query: string): Promise<JiraSearchOption[]> {
  const reviewers = await call<JiraReviewer[]>('searchQualityReviewers', { query });
  return reviewers.map((reviewer) => ({ id: reviewer.accountId, label: reviewer.displayName }));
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
  const [jiraSiteUrl, setJiraSiteUrl] = useState('');
  const [pendingDecision, setPendingDecision] = useState<PendingDecision | null>(null);
  const [project, setProject] = useState<JiraSearchOption | null>(null);
  const [configuredProject, setConfiguredProject] = useState<string | null>(null);
  const [configuredIssueType, setConfiguredIssueType] = useState<string | null>(null);
  const [configuredProjectName, setConfiguredProjectName] = useState<string | null>(null);
  const [configuredIssueTypeName, setConfiguredIssueTypeName] = useState<string | null>(null);
  const [issueTypes, setIssueTypes] = useState<JiraIssueType[]>([]);
  const [issueTypeId, setIssueTypeId] = useState('');
  const [reviewer, setReviewer] = useState<JiraSearchOption | null>(null);
  const [reviewerSearchVersion, setReviewerSearchVersion] = useState(0);
  const [pendingReview, setPendingReview] = useState<{ findingId: string; reviewerAccountId: string; idempotencyKey: string; projectKey: string } | null>(null);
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
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const [tasksLoading, setTasksLoading] = useState(false);

  useEffect(() => {
    let active = true;
    import('@forge/bridge').then(({ view: forgeView }) => forgeView.getContext()).then(({ siteUrl }) => {
      const url = new URL(siteUrl);
      if (url.protocol !== 'https:') throw new Error('Invalid Jira site URL.');
      if (active) setJiraSiteUrl(url.origin);
    }).catch((cause: unknown) => {
      if (active) setError(`Unable to open Jira task links: ${message(cause)}`);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      call<DashboardData>('getDashboard'),
      call<{ id: string; change_event_id: string; status: string; label?: string }[]>('listImpactAssessments', { limit: 100 }),
      call<Supplier[]>('listSuppliers', { limit: 100 }),
      call<ProductLabelRow[]>('listProductsAndLabels'),
      call<ProductionRow[]>('listProductionAndShipments'),
      call<AuditRow[]>('listAudit', { limit: 100 }),
      call<{ projectKey: string | null; issueTypeId: string | null; projectName: string | null; issueTypeName: string | null }>('getQualityProjectSetting'),
    ]).then(([nextDashboard, nextAssessments, nextSuppliers, nextProducts, nextProduction, nextAudit, nextProject]) => {
      if (!active) return;
      setDashboard(nextDashboard);
      setAssessments(nextAssessments);
      setSuppliers(nextSuppliers);
      setSupplierId((current) => nextSuppliers.some((item) => item.id === current) ? current : nextSuppliers[0]?.id ?? '');
      setProducts(nextProducts);
      setProduction(nextProduction);
      setAudit(nextAudit);
      setConfiguredProject(nextProject.projectKey);
      setConfiguredIssueType(nextProject.issueTypeId);
      setConfiguredProjectName(nextProject.projectName);
      setConfiguredIssueTypeName(nextProject.issueTypeName);
      setIssueTypeId(nextProject.issueTypeId ?? '');
    }).catch((cause) => { if (active) setError(message(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!assessment?.id) return;
    call<QualityTask[]>('listQualityTasks', { assessmentId: assessment.id })
      .then((tasks) => { if (active) setQualityTasks(tasks); })
      .catch((cause) => { if (active) setError(`Unable to load assessment tasks: ${message(cause)}`); })
      .finally(() => { if (active) setTasksLoading(false); });
    return () => { active = false; };
  }, [assessment?.id]);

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
      if (result.id !== assessment?.id) {
        setQualityTasks([]);
        setTasksLoading(true);
      }
      setAssessment(result);
      setSelectedFinding(result.findings[0] ?? null);
      setView('graph');
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function openJiraIssue(event: MouseEvent<HTMLAnchorElement>, issueKey: string) {
    event.preventDefault();
    setError('');
    try {
      const { router } = await import('@forge/bridge');
      await router.open(`/browse/${encodeURIComponent(issueKey)}`);
    } catch (cause) {
      setError(`Unable to open Jira issue: ${message(cause)}`);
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
      if (result.id !== assessment?.id) {
        setQualityTasks([]);
        setTasksLoading(true);
      }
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

  async function chooseProject(nextProject: JiraSearchOption | null) {
    setProject(nextProject);
    setIssueTypes([]);
    setIssueTypeId('');
    if (!nextProject) return;
    setBusy(true);
    setError('');
    try {
      const types = await call<JiraIssueType[]>('listQualityIssueTypes', { projectKey: nextProject.id });
      setIssueTypes(types);
      setIssueTypeId(types.find((type) => nextProject.id === configuredProject && type.id === configuredIssueType)?.id
        ?? types.find((type) => type.name === 'Task')?.id ?? (types.length === 1 ? types[0].id : ''));
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function configureProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const issueType = issueTypes.find((item) => item.id === issueTypeId);
    if (!project || !issueType) {
      setError('Select a project and issue type.');
      return;
    }
    if (!window.confirm(`Configure Jira reviews in ${project.label} as ${issueType.name}?`)) return;
    setBusy(true);
    setError('');
    try {
      const result = await call<{ projectKey: string; issueTypeId: string; projectName: string; issueTypeName: string }>('configureQualityProject', { projectKey: project.id, issueTypeId, confirm: true });
      setConfiguredProject(result.projectKey);
      setConfiguredIssueType(result.issueTypeId);
      setConfiguredProjectName(result.projectName);
      setConfiguredIssueTypeName(result.issueTypeName);
      setReviewer(null);
      setReviewerSearchVersion((version) => version + 1);
      setNotice(`Jira reviews configured for ${project.label} (${issueType.name}).`);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function createReview() {
    reviewDialog.current?.close();
    if (!selectedFinding || !assessment) {
      setError('Select an impact finding before creating a review.');
      return;
    }
    if (!reviewer) {
      setError('Choose a Jira reviewer from the search results.');
      return;
    }
    if (!configuredProject) {
      setError('Configure a Jira project first.');
      return;
    }
    if (pendingReview && (pendingReview.findingId !== selectedFinding.id
        || pendingReview.reviewerAccountId !== reviewer.id || pendingReview.projectKey !== configuredProject)) {
      setError('A previous review request is unresolved. Retry it from Tasks, or restore its original finding, reviewer, and project to retry.');
      return;
    }
    setBusy(true);
    setError('');
    const request = pendingReview
      ?? { findingId: selectedFinding.id, reviewerAccountId: reviewer.id, idempotencyKey: crypto.randomUUID(), projectKey: configuredProject };
    setPendingReview(request);
    try {
      const result = await call<QualityTask>('createQualityReviewTask', {
        findingId: request.findingId,
        reviewerAccountId: request.reviewerAccountId,
        idempotencyKey: request.idempotencyKey,
        confirm: true,
      });
      setPendingReview(null);
      setQualityTasks((current) => [result, ...current.filter((item) => item.id !== result.id)]);
      setNotice(`Quality review created${result.issueKey ? ` as Jira issue ${result.issueKey}` : ''}.`);
    } catch (cause) {
      setError(message(cause));
      try {
        setQualityTasks(await call<QualityTask[]>('listQualityTasks', { assessmentId: assessment.id }));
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
      if (pendingReview?.idempotencyKey === task.idempotencyKey) setPendingReview(null);
      setQualityTasks((current) => [result, ...current.filter((item) => item.id !== result.id)]);
      setNotice(`Jira issue linked${result.issueKey ? ` as ${result.issueKey}` : ''}.`);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function removePendingReview(task: QualityTask) {
    if (!window.confirm('Remove this pending review? Only requests known not to have created a Jira issue can be removed. The audit history will be retained.')) return;
    setBusy(true);
    setError('');
    try {
      await call('removePendingQualityTask', { qualityTaskId: task.id, confirm: true });
      if (pendingReview?.idempotencyKey === task.idempotencyKey) setPendingReview(null);
      setQualityTasks((current) => current.filter((item) => item.id !== task.id));
      setNotice('Pending review removed. Its audit history has been retained.');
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
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">YOUR WORKSPACE</p>
          <h2>Follow the full story</h2>
          <p>From a specification change to an evidence-backed review.</p>
        </div>
        <span className="workspace-heading-tag">IMPACT INTELLIGENCE</span>
      </div>
      <nav className="workspace-tabs" aria-label="FormuVanta workspace">
        {[
          ['overview', 'Overview'], ['simulator', 'Change Simulator'], ['graph', 'Impact Explorer'],
          ['products', 'Products & Labels'], ['production', 'Production & Shipments'], ['evidence', 'Evidence & Audit'],
          ['quality', 'Quality Workflows'], ['management', 'Manage Records'],
        ].map(([id, label]) => (
          <button type="button" key={id} aria-pressed={view === id} className={view === id ? 'active' : ''} onClick={() => {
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
              <p className="section-intro">A snapshot of your records and reviews, with a clear path to your next step.</p>
              <div className="journey-grid" aria-label="Explore the impact workflow">
                <button type="button" className="journey-card" onClick={() => setView('simulator')}>
                  <span className="journey-number">01</span>
                  <span><strong>Simulate a change</strong><small>Compare two specification versions</small></span>
                  <span className="journey-arrow" aria-hidden="true">↗</span>
                </button>
                <button type="button" className="journey-card" onClick={() => setView('graph')}>
                  <span className="journey-number">02</span>
                  <span><strong>Explore the impact</strong><small>Follow relationships and evidence</small></span>
                  <span className="journey-arrow" aria-hidden="true">↗</span>
                </button>
                <button type="button" className="journey-card" onClick={() => setView('quality')}>
                  <span className="journey-number">03</span>
                  <span><strong>Coordinate a review</strong><small>Bring a finding into Jira</small></span>
                  <span className="journey-arrow" aria-hidden="true">↗</span>
                </button>
              </div>
              <div className="section-heading">
                <div><p className="eyebrow">AT A GLANCE</p><h3>Workspace snapshot</h3></div>
                <span>Based on recorded data</span>
              </div>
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
              <div className="section-heading">
                <div><p className="eyebrow">PICK UP WHERE YOU LEFT OFF</p><h3>Recent assessments</h3></div>
                <span>Select one to explore</span>
              </div>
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
              <p className="section-intro">Choose a previous and proposed published version. The result is a persisted, immutable assessment and does not mutate lots or labels.</p>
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
              <p className="section-intro">Follow the recorded relationships, then select a finding to inspect its evidence.</p>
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
                        <button type="button" onClick={() => setView('quality')}>Create Jira review</button>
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
              <p className="section-intro">Explore products and their recorded label versions and declarations.</p>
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
              <p className="section-intro">Review recorded production lots, consumed versions, and linked shipments.</p>
              {production.length === 0 ? <p className="impact-empty">No production or shipment records are available.</p> : (
                <div className="data-table"><table><thead><tr><th>Lot</th><th>Product</th><th>Produced</th><th>Status</th><th>Consumed versions</th><th>Shipments</th></tr></thead><tbody>
                  {production.map((item) => <tr key={item.lotId}><td><code>{item.lotCode}</code></td><td>{item.productName}</td><td>{item.producedOn}</td><td>{item.status}</td><td>{item.consumedVersions}</td><td>{item.shipmentReferences.join(', ') || 'No shipment recorded'}</td></tr>)}
                </tbody></table></div>
              )}
            </div>
          )}

          {view === 'quality' && (
            <div className="quality-workspace">
              <p className="eyebrow">QUALITY WORKFLOWS</p>
              <h2>Jira review coordination</h2>
              <p className="section-intro">Turn an impact finding into a Jira review, then keep the decision and its history together.</p>
              <div className="quality-context" aria-label="Review context">
                <div><span>JIRA PROJECT</span><strong>{configuredProjectName ?? configuredProject ?? 'Not configured'}</strong><small>{configuredIssueTypeName ?? (configuredProject ? 'Issue type not recorded' : 'Administrator setup needed')}</small></div>
                <div><span>SELECTED FINDING</span><strong>{selectedFinding ? entityDisplayName(selectedFinding) : 'None selected'}</strong><small>{selectedFinding ? entityTypeLabel(selectedFinding.entityType) : 'Choose one in Impact Explorer'}</small></div>
                <div><span>QUALITY TASKS</span><strong>{tasksLoading ? '…' : qualityTasks.length}</strong><small>{assessment ? 'For the opened assessment' : 'Open an assessment to see tasks'}</small></div>
              </div>

              <section className="quality-step" aria-labelledby="quality-project-title">
                <div className="quality-step-header">
                  <span className="step-number">01</span>
                  <div><p className="eyebrow">SET THE DESTINATION</p><h3 id="quality-project-title">Connect a Jira project</h3><p>Choose the Jira space (formerly called a project) where review issues will be created. Only a Jira administrator can change this setting.</p></div>
                </div>
                <details className="quality-setup" open={!configuredProject}>
                  <summary>Set up or change Jira project (administrator)</summary>
                  <form className="simulator-form quality-project-form" onSubmit={configureProject}>
                    <JiraSearchSelect label="Jira space / project" placeholder="Space name or key" disabled={busy}
                      value={project} onChange={(value) => void chooseProject(value)} search={findJiraProjects} />
                    <label>Issue type<select value={issueTypeId} onChange={(event) => setIssueTypeId(event.target.value)} required disabled={busy || !issueTypes.length}>
                      <option value="">Select an issue type</option>
                      {issueTypes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select></label>
                    <button type="submit" disabled={busy || !project || !issueTypeId}>Save project</button>
                  </form>
                  <p className="registry-hint">Up to 100 matching Jira spaces are shown. Review issues are created in the selected space.</p>
                  {project && !busy && !issueTypes.length && <p className="registry-hint">No issue types loaded. Check space access or select another space.</p>}
                </details>
              </section>

              <section className="quality-step" aria-labelledby="quality-create-title">
                <div className="quality-step-header">
                  <span className="step-number">02</span>
                  <div><p className="eyebrow">BRING IN THE EVIDENCE</p><h3 id="quality-create-title">Create review from selected finding</h3><p>Select a finding in Impact Explorer, then choose an assignable Jira reviewer.</p></div>
                </div>
                {selectedFinding ? (
                  <div className="quality-finding">
                    <div className="quality-finding-header">
                      <div><p className="eyebrow">SELECTED FINDING · {entityTypeLabel(selectedFinding.entityType)}</p><h4>{entityDisplayName(selectedFinding)}</h4></div>
                      <span className={`severity-pill severity-${selectedFinding.severity.toLowerCase()}`}>{severityLabel(selectedFinding.severity)}</span>
                    </div>
                    <p>{selectedFinding.description}</p>
                    <p className="registry-hint">Evidence status: <strong>{titleCase(selectedFinding.evidenceStatus)}</strong></p>
                    <button type="button" onClick={() => setView('graph')}>View finding in Impact Explorer</button>
                    <JiraSearchSelect key={reviewerSearchVersion} label="Reviewer / assignee" placeholder="Reviewer name"
                      disabled={busy || !configuredProject} value={reviewer} onChange={setReviewer} search={findJiraReviewers} />
                    <p className="registry-hint">{configuredProject ? 'Jira returns assignable users from its first 1,000 users. Refine the name if needed.' : 'Configure a Jira project before searching for a reviewer.'}</p>
                    <button type="button" className="quality-primary" disabled={busy || tasksLoading || !configuredProject || !reviewer} onClick={() => reviewDialog.current?.showModal()}>
                      Create Jira quality review
                    </button>
                    <p className="quality-confirmation">You will be asked to confirm before an issue is created.</p>
                  </div>
                ) : (
                  <div className="quality-empty">
                    <div><strong>No finding selected yet</strong><p>Open an assessment in Impact Explorer and select a graph node to bring its finding here.</p></div>
                    <button type="button" onClick={() => setView('graph')}>Go to Impact Explorer <span aria-hidden="true">→</span></button>
                  </div>
                )}
              </section>

              <section className="quality-step" aria-labelledby="quality-tasks-title">
                <div className="quality-step-header">
                  <span className="step-number">03</span>
                  <div><p className="eyebrow">KEEP THE LOOP VISIBLE</p><h3 id="quality-tasks-title">Tasks and decisions</h3><p>Tasks for the opened assessment. Refresh Jira status and record the human review decision with a rationale.</p></div>
                </div>
                <p className="quality-safety-note">A review decision does not release or dispose of product, or certify food safety.</p>
                {!assessment ? <p className="impact-empty">Open an assessment to see its quality tasks.</p>
                  : tasksLoading ? <p className="impact-empty">Loading assessment tasks…</p>
                  : qualityTasks.length === 0 ? <p className="impact-empty">No quality tasks have been created for this assessment.</p> : (
                  <div className="quality-task-list">
                    {qualityTasks.map((task) => {
                      const issueKey = task.issueKey;
                      return (
                      <article className="quality-task" key={task.id}>
                        <div className="quality-task-heading">
                          <div><p className="eyebrow">JIRA REVIEW</p><h4>{issueKey && jiraSiteUrl
                            ? <a href={`${jiraSiteUrl}/browse/${encodeURIComponent(issueKey)}`} target="_blank" rel="noopener noreferrer"
                              onClick={(event) => void openJiraIssue(event, issueKey)}>{issueKey}</a>
                            : issueKey ?? 'Jira issue pending'}</h4></div>
                          <span className="quality-task-status">{titleCase(task.status)}</span>
                        </div>
                        <div className="quality-task-details">
                          <p><span>Finding</span><strong>{task.findingLabel ?? 'Impact finding'}</strong></p>
                          <p><span>Reviewer</span><strong>{reviewer?.id === task.reviewerAccountId ? reviewer.label : (task.reviewerAccountId ? 'Assigned in Jira' : 'Not assigned')}</strong></p>
                          <p><span>Jira status</span><strong>{task.issueKey ? titleCase(task.issueStatus ?? 'Status unavailable') : 'Awaiting Jira reconciliation'}</strong></p>
                        </div>
                        <div className="quality-task-actions">
                          {task.issueKey
                            ? <button type="button" disabled={busy} onClick={() => void refreshIssueStatus(task)}>Refresh Jira status</button>
                            : <><button type="button" disabled={busy} onClick={() => void retryReview(task)}>Retry Jira issue creation</button>
                              <button type="button" disabled={busy} onClick={() => void removePendingReview(task)}>Remove pending review</button></>}
                        </div>
                        <div className="quality-decision">
                          <p>Record a decision</p>
                          <div className="quality-task-actions">
                            <button type="button" disabled={busy || task.status === 'COMPLETE'} onClick={() => void recordDecision(task, 'NEEDS_REVIEW')}>Needs review</button>
                            <button type="button" disabled={busy || task.status === 'COMPLETE'} onClick={() => void recordDecision(task, 'CONFIRMED_FINDING')}>Confirm finding</button>
                            <button type="button" disabled={busy || task.status === 'COMPLETE'} onClick={() => void recordDecision(task, 'DISMISSED_FINDING')}>Dismiss finding</button>
                            {pendingDecision?.qualityTaskId === task.id && (
                              <button type="button" disabled={busy} onClick={() => void retryDecision(task)}>Retry decision and audit completion</button>
                            )}
                          </div>
                        </div>
                      </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {view === 'evidence' && (
            <div>
              <p className="eyebrow">EVIDENCE &amp; AUDIT</p><h2>Preserved history</h2>
              <p className="section-intro">Review the evidence and audit events recorded as work progresses.</p>
              {assessment && <div className="evidence-summary"><h3>Selected assessment evidence</h3>{assessment.findings.flatMap((finding) => finding.evidenceReferences).filter((item, index, items) => items.indexOf(item) === index).map((item) => <p key={item}><code>{item}</code></p>)}</div>}
              {audit.length === 0 ? <p className="impact-empty">No audit events are available.</p> : (
                <div className="audit-list">{audit.map((item) => <article key={item.id}><strong>{titleCase(item.action)}</strong><code>{titleCase(item.entityType)}{/^[0-9a-f-]{36}$/i.test(item.entityLabel) ? '' : `: ${item.entityLabel}`}</code><p>{formatAuditDetails(item.details)}</p><time>{item.createdAt}</time></article>)}</div>
              )}
            </div>
          )}

          <div hidden={view !== 'management'}>{managementVisited && <Management />}</div>
        </>
      )}
      <dialog ref={reviewDialog} className="review-dialog" aria-labelledby="review-dialog-title" aria-describedby="review-dialog-description"
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); reviewDialog.current?.close(); } }}>
        <div className="review-dialog-content">
          <p className="eyebrow">CONFIRM JIRA REVIEW</p>
          <h2 id="review-dialog-title">Create a quality review?</h2>
          <p id="review-dialog-description">A Jira issue will be created for this finding and assigned to the selected reviewer.</p>
          <dl>
            <div><dt>Finding</dt><dd>{selectedFinding ? entityDisplayName(selectedFinding) : 'None selected'}</dd></div>
            <div><dt>Jira project</dt><dd>{configuredProjectName ?? configuredProject ?? 'Not configured'}</dd></div>
            <div><dt>Issue type</dt><dd>{configuredIssueTypeName ?? 'Task'}</dd></div>
            <div><dt>Reviewer</dt><dd>{reviewer?.label ?? 'Not selected'}</dd></div>
          </dl>
          <p className="review-dialog-note">This review coordinates human assessment; it does not release product or certify food safety.</p>
          <div className="review-dialog-actions">
            <button type="button" autoFocus onClick={() => reviewDialog.current?.close()}>Cancel</button>
            <button type="button" className="quality-primary" disabled={busy} onClick={() => void createReview()}>Create Jira issue</button>
          </div>
        </div>
      </dialog>
    </section>
  );
}
