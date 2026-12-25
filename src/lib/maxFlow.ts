/** Smallest cut of a graph, by the Boykov-Kolmogorov method. Two search trees grow from
 * the two terminals, and are repaired instead of rebuilt after each augmenting path.
 * traceOutline.ts uses it to split a photo into object and background. */
export class MinCut {
  private readonly nodes: number;
  private readonly first: Int32Array;
  private readonly terminal: Float64Array;
  private readonly to: Int32Array;
  private readonly nextEdge: Int32Array;
  private readonly capacity: Float64Array;
  private readonly tree: Uint8Array;
  private edges = 2; // An edge and its reverse are a pair: e and e ^ 1. Zero means "none".

  constructor(nodes: number, maxPairs: number) {
    this.nodes = nodes;
    this.first = new Int32Array(nodes + 1);
    this.terminal = new Float64Array(nodes + 1);
    this.to = new Int32Array(2 + maxPairs * 2);
    this.nextEdge = new Int32Array(2 + maxPairs * 2);
    this.capacity = new Float64Array(2 + maxPairs * 2);
    this.tree = new Uint8Array(nodes + 1);
  }

  /** Nodes are numbered from 1. */
  addTerminal(node: number, source: number, sink: number): void {
    this.terminal[node] += source - sink;
  }

  addEdge(a: number, b: number, capacity: number): void {
    const e = this.edges;
    this.to[e] = b; this.nextEdge[e] = this.first[a]; this.capacity[e] = capacity; this.first[a] = e;
    this.to[e + 1] = a; this.nextEdge[e + 1] = this.first[b]; this.capacity[e + 1] = capacity; this.first[b] = e + 1;
    this.edges += 2;
  }

  /** After solve(): true when the node is on the source side. */
  isSource(node: number): boolean {
    return this.tree[node] === 0;
  }

  solve(): void {
    const { nodes, first, terminal, to, nextEdge, capacity, tree } = this;
    const TERMINAL = -1;
    const ORPHAN = -2;
    const END = nodes + 1;
    const FAR = 0x7fffffff;
    const parent = new Int32Array(nodes + 1);
    const dist = new Int32Array(nodes + 1);
    const stamp = new Int32Array(nodes + 1);
    const queue = new Int32Array(nodes + 2); // Linked list of active nodes. Zero: not in it.
    const orphans: number[] = [];
    let head = END;
    let tail = 0;
    let time = 0;
    const activate = (v: number) => {
      queue[v] = END;
      if (head === END) head = v; else queue[tail] = v;
      tail = v;
    };

    for (let v = 1; v <= nodes; v++) {
      if (terminal[v] === 0) continue;
      parent[v] = TERMINAL;
      dist[v] = 1;
      tree[v] = terminal[v] < 0 ? 1 : 0;
      activate(v);
    }

    for (;;) {
      // Grow both trees until they touch.
      let bridge = 0;
      while (head !== END) {
        const v = head;
        if (parent[v] !== 0) {
          const side = tree[v];
          for (let e = first[v]; e !== 0; e = nextEdge[e]) {
            if (capacity[e ^ side] === 0) continue;
            const u = to[e];
            if (parent[u] === 0) {
              tree[u] = side; parent[u] = e ^ 1; stamp[u] = stamp[v]; dist[u] = dist[v] + 1;
              if (queue[u] === 0) activate(u);
            } else if (tree[u] !== side) {
              bridge = e ^ side;
              break;
            } else if (dist[u] > dist[v] + 1 && stamp[u] <= stamp[v]) {
              parent[u] = e ^ 1; stamp[u] = stamp[v]; dist[u] = dist[v] + 1;
            }
          }
          if (bridge !== 0) break;
        }
        head = queue[v];
        queue[v] = 0;
      }
      if (bridge === 0) {
        // Nodes in neither tree can go to either side, but only all together: an old label
        // would cut through them.
        for (let v = 1; v <= nodes; v++) if (parent[v] === 0) tree[v] = 0;
        return;
      }

      // Push as much as the path allows. Side 1 walks to the source, side 0 to the sink.
      let amount = capacity[bridge];
      for (let k = 1; k >= 0; k--) {
        let v = to[bridge ^ k];
        for (let e = parent[v]; e > 0; e = parent[v]) { amount = Math.min(amount, capacity[e ^ k]); v = to[e]; }
        amount = Math.min(amount, Math.abs(terminal[v]));
      }
      capacity[bridge] -= amount;
      capacity[bridge ^ 1] += amount;
      for (let k = 1; k >= 0; k--) {
        let v = to[bridge ^ k];
        for (let e = parent[v]; e > 0; e = parent[v]) {
          capacity[e ^ k ^ 1] += amount;
          capacity[e ^ k] -= amount;
          if (capacity[e ^ k] === 0) { orphans.push(v); parent[v] = ORPHAN; }
          v = to[e];
        }
        terminal[v] += k === 1 ? -amount : amount;
        if (terminal[v] === 0) { orphans.push(v); parent[v] = ORPHAN; }
      }

      // Give every cut-off node a new parent, or set it free.
      time++;
      while (orphans.length > 0) {
        const v = orphans.pop()!;
        const side = tree[v];
        let best = 0;
        let bestDist = FAR;
        for (let e = first[v]; e !== 0; e = nextEdge[e]) {
          if (capacity[e ^ side ^ 1] === 0) continue;
          let u = to[e];
          if (tree[u] !== side || parent[u] === 0) continue;
          let d = 0;
          for (;;) {
            if (stamp[u] === time) { d += dist[u]; break; }
            const up = parent[u];
            d++;
            if (up === ORPHAN) { d = FAR; break; }
            if (up === TERMINAL) { stamp[u] = time; dist[u] = 1; break; }
            u = to[up];
          }
          if (d >= FAR) continue;
          if (d + 1 < bestDist) { bestDist = d + 1; best = e; }
          for (u = to[e]; stamp[u] !== time; u = to[parent[u]]) { stamp[u] = time; dist[u] = d--; }
        }
        parent[v] = best;
        if (best !== 0) { stamp[v] = time; dist[v] = bestDist; continue; }
        stamp[v] = 0;
        for (let e = first[v]; e !== 0; e = nextEdge[e]) {
          const u = to[e];
          const up = parent[u];
          if (tree[u] !== side || up === 0) continue;
          if (capacity[e ^ side ^ 1] !== 0 && queue[u] === 0) activate(u);
          if (up > 0 && to[up] === v) { orphans.push(u); parent[u] = ORPHAN; }
        }
      }
    }
  }
}
