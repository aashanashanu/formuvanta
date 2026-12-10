export interface ComponentEdge {
  ingredientId: string;
  versionId: string;
}

export async function assertAcyclicComponents(
  rootIngredientId: string,
  components: ComponentEdge[],
  load: (versionId: string) => Promise<{ ingredientId: string; components: ComponentEdge[] }>,
): Promise<void> {
  let visits = 0;
  async function visit(component: ComponentEdge, ancestors: Set<string>): Promise<void> {
    if (++visits > 1000) throw new Error('Component traversal exceeds the supported limit.');
    if (ancestors.has(component.ingredientId)) throw new Error('Ingredient components would form a cycle.');
    const node = await load(component.versionId);
    if (node.ingredientId !== component.ingredientId) {
      throw new Error('Component version does not belong to the specified ingredient or is not published.');
    }
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(component.ingredientId);
    for (const child of node.components) await visit(child, nextAncestors);
  }
  for (const component of components) await visit(component, new Set([rootIngredientId]));
}
