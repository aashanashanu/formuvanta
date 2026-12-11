import type { ImpactAssessment, ImpactFinding, ImpactPath, ImpactPathEdge } from '../shared/impact';

export interface ImpactGraphNode {
  id: string;
  entityType: ImpactPathEdge['targetType'];
  entityId: string;
  label: string;
  position: { x: number; y: number };
  severity?: ImpactFinding['severity'];
  finding?: ImpactFinding;
}

export interface ImpactGraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  indirect: boolean;
}

export interface ImpactGraph {
  nodes: ImpactGraphNode[];
  edges: ImpactGraphEdge[];
  findingCount: number;
}

function nodeId(type: ImpactPathEdge['targetType'], id: string): string {
  return `${type}:${id}`;
}

function matchesPath(path: ImpactPath, finding: ImpactFinding): boolean {
  switch (finding.entityType) {
    case 'INGREDIENT': return path.ingredientIds.includes(finding.entityId);
    case 'RECIPE': return path.recipeId === finding.entityId;
    case 'PRODUCT': return path.productId === finding.entityId;
    case 'LABEL': return path.labelId === finding.entityId;
    case 'PRODUCTION_LOT': return path.productionLotId === finding.entityId;
    case 'SHIPMENT': return path.shipmentId === finding.entityId;
  }
}

function relationshipLabel(edge: ImpactPathEdge): string {
  switch (edge.relationship) {
    case 'CONTAINS_COMPONENT': return 'Contains component';
    case 'USED_IN_RECIPE': return 'Used in recipe';
    case 'USED_IN_PRODUCT': return 'Recipe used in product';
    case 'HAS_LABEL': return 'Has label';
    case 'CONSUMED_BY_LOT': return 'Consumed by lot';
    case 'INCLUDED_IN_SHIPMENT': return 'Included in shipment';
  }
}

function targetEdgeIndex(path: ImpactPath, finding: ImpactFinding): number {
  return path.edges.findIndex((edge) =>
    edge.targetType === finding.entityType && edge.targetId === finding.entityId);
}

export function buildImpactGraph(
  assessment: ImpactAssessment,
  search: string,
  severity: 'ALL' | ImpactFinding['severity'],
): ImpactGraph {
  const query = search.trim().toLowerCase();
  const visibleFindings = assessment.findings.filter((finding) =>
    (severity === 'ALL' || finding.severity === severity)
    && (!query || `${finding.entityType} ${finding.entityName ?? ''} ${finding.description}`.toLowerCase().includes(query)));
  const allFindings = new Map(assessment.findings.map((finding) =>
    [nodeId(finding.entityType, finding.entityId), finding]));
  const visibleFindingsByEntity = new Map(visibleFindings.map((finding) =>
    [nodeId(finding.entityType, finding.entityId), finding]));
  const rootId = assessment.comparison.after.ingredientId;
  const rootKey = nodeId('INGREDIENT', rootId);
  const nodes = new Map<string, ImpactGraphNode>();
  const edges = new Map<string, ImpactGraphEdge>();

  function addNode(type: ImpactPathEdge['targetType'], id: string): string {
    const key = nodeId(type, id);
    if (!nodes.has(key)) {
      const finding = visibleFindingsByEntity.get(key);
      const namedFinding = finding ?? allFindings.get(key);
      nodes.set(key, {
        id: key,
        entityType: type,
        entityId: id,
        label: namedFinding?.entityName ?? `${type.replaceAll('_', ' ')} ${id}`,
        position: { x: 0, y: 0 },
        severity: finding?.severity,
        finding,
      });
    }
    return key;
  }

  addNode('INGREDIENT', rootId);
  for (const finding of visibleFindings) {
    addNode(finding.entityType, finding.entityId);
    const paths = assessment.paths.filter((path) => matchesPath(path, finding));
    for (const path of paths) {
      const terminalIndex = targetEdgeIndex(path, finding);
      if (terminalIndex < 0) continue;
      for (const edge of path.edges.slice(0, terminalIndex + 1)) {
        const source = addNode(edge.sourceType, edge.sourceId);
        const target = addNode(edge.targetType, edge.targetId);
        const id = `${source}->${edge.relationship}->${target}`;
        if (!edges.has(id)) {
          edges.set(id, {
            id, source, target, label: relationshipLabel(edge), indirect: path.indirect,
          });
        }
      }
    }
  }

  const rows = new Map<string, number>();
  const positionedNodes = [...nodes.values()].map((node) => {
    const depth = node.id === rootKey
      ? 0
      : Math.max(1, node.id.split(':')[0] === 'SHIPMENT' ? 5
        : node.id.split(':')[0] === 'PRODUCTION_LOT' ? 4
          : node.id.split(':')[0] === 'LABEL' ? 3
            : node.id.split(':')[0] === 'PRODUCT' ? 2
              : node.id.split(':')[0] === 'RECIPE' ? 1 : 0);
    const row = rows.get(String(depth)) ?? 0;
    rows.set(String(depth), row + 1);
    return { ...node, position: { x: 40 + depth * 210, y: 30 + row * 95 } };
  });

  return { nodes: positionedNodes, edges: [...edges.values()], findingCount: visibleFindings.length };
}
