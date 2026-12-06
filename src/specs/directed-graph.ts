export function addDirectedEdge(
  adjacency: Map<string, string[]>,
  from: string,
  to: string,
) {
  const neighbors = adjacency.get(from);
  if (neighbors) neighbors.push(to);
  else adjacency.set(from, [to]);
}

/** Iterative Tarjan traversal. Every component is yielded after its outgoing neighbors' components. */
export function* stronglyConnectedComponents(
  adjacency: ReadonlyMap<string, readonly string[]>,
): Generator<string[]> {
  let nextIndex = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const tarjanStack: string[] = [];

  for (const root of adjacency.keys()) {
    if (indices.has(root)) continue;
    const callStack: {
      node: string;
      neighbors: readonly string[];
      cursor: number;
    }[] = [];
    const pushNode = (node: string) => {
      indices.set(node, nextIndex);
      lowlink.set(node, nextIndex);
      nextIndex += 1;
      tarjanStack.push(node);
      onStack.add(node);
      callStack.push({ node, neighbors: adjacency.get(node) ?? [], cursor: 0 });
    };
    pushNode(root);

    while (callStack.length > 0) {
      const frame = callStack[callStack.length - 1];
      if (!frame) break;
      if (frame.cursor < frame.neighbors.length) {
        const next = frame.neighbors[frame.cursor];
        frame.cursor += 1;
        if (!next) continue;
        if (!indices.has(next)) {
          pushNode(next);
        } else if (onStack.has(next)) {
          const curLow = lowlink.get(frame.node) ?? 0;
          const nextIdx = indices.get(next) ?? 0;
          if (nextIdx < curLow) lowlink.set(frame.node, nextIdx);
        }
      } else {
        callStack.pop();
        if (callStack.length > 0) {
          const parent = callStack[callStack.length - 1];
          if (parent) {
            const pLow = lowlink.get(parent.node) ?? 0;
            const cLow = lowlink.get(frame.node) ?? 0;
            if (cLow < pLow) lowlink.set(parent.node, cLow);
          }
        }
        if (lowlink.get(frame.node) === indices.get(frame.node)) {
          const component: string[] = [];
          while (tarjanStack.length > 0) {
            const popped = tarjanStack.pop();
            if (!popped) break;
            onStack.delete(popped);
            component.push(popped);
            if (popped === frame.node) break;
          }
          yield component;
        }
      }
    }
  }
}
