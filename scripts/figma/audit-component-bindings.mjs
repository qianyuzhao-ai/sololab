/** 在 use_figma 中传入组件页，检查直接写死的填充、描边和阴影颜色。只读。 */
export function auditComponentBindings(root) {
  const issues = [];
  const nodes = [root, ...root.findAll(() => true)];
  for (const node of nodes) {
    for (const field of ["fills", "strokes"]) {
      if (!(field in node) || !Array.isArray(node[field])) continue;
      node[field].forEach((paint, index) => {
        if (paint.visible === false) return;
        if (paint.type === "SOLID" && !paint.boundVariables?.color) {
          issues.push({ id: node.id, name: node.name, field, index });
        }
        if (paint.type.startsWith("GRADIENT")) {
          paint.gradientStops.forEach((stop, stopIndex) => {
            if (!stop.boundVariables?.color) {
              issues.push({ id: node.id, name: node.name, field, index, stopIndex });
            }
          });
        }
      });
    }
    if ("effects" in node) {
      node.effects.forEach((effect, index) => {
        if (effect.visible !== false && "color" in effect && !effect.boundVariables?.color) {
          issues.push({ id: node.id, name: node.name, field: "effects", index });
        }
      });
    }
  }
  return { rootId: root.id, nodeCount: nodes.length, issues };
}
