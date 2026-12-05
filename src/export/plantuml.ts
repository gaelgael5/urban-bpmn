/**
 * A BPMN process as a PlantUML activity diagram: `start` / `stop`,
 * `if` / `elseif` / `else` for an exclusive, inclusive or event-based
 * gateway, `fork` for a parallel gateway, `repeat` / `repeat while` or
 * `while` for a loop, `|lane|` for the lanes.
 *
 * An activity diagram is **structured** (every `if` closes), a BPMN is
 * not always. The translation follows the flow from each start: a
 * splitting gateway closes on the first node all its branches reach; a
 * flow that goes back (loop) opens `repeat` on the node it returns to
 * (or `while` when that node is the deciding gateway), and the branch
 * that returns becomes `backward`. A flow that joins a node already
 * written outside these forms (unstructured jump) is rendered by a
 * « → name » reference followed by `detach`, and counted. Each node is
 * written once: no duplicate, no endless loop. Also counted: boundary
 * events, expanded sub-processes, message flows.
 *
 * Faithful port of Ossie-studio's `export_bpmn_plantuml.py`: same text
 * for the same process.
 */

import { flowLabel, isGateway, type Flow, type Graph, type Node } from './graph.ts';
import { count, nodeCategory, type TextExport } from './mermaid.ts';

const REPEAT = 'repeat', WHILE = 'while';

/** A one-line PlantUML label; `;`, `(` and `)` would close the element. */
function text(value: string): string {
  return value.split(/\s+/).filter(Boolean).join(' ')
    .replace(/;/g, ',').replace(/\(/g, '[').replace(/\)/g, ']');
}

/**
 * ` is (oui)`, ` (non)`: a branch label between parentheses, after its
 * word; nothing without a label. A missing question is written `?`:
 * PlantUML requires the question of an `if`, a `while` or a
 * `repeat while`.
 */
function word(keyword: string, label: string): string {
  const value = text(label);

  if (!value) {
    return '';
  }

  return keyword ? ` ${ keyword } (${ value })` : ` (${ value })`;
}

const edge = (source: string, target: string) => `${ source }\u0000${ target }`;

/**
 * The flows that return to a node of the current path (iterative depth
 * first search: a large process does not overflow the stack).
 */
export function backEdges(graph: Graph): Set<string> {
  const found = new Set<string>();
  const done = new Set<string>();

  for (const start of graph.starts()) {
    if (done.has(start)) {
      continue;
    }

    const stack: [ string, number ][] = [ [ start, 0 ] ];
    const path = new Set([ start ]);

    while (stack.length) {
      const [ node, index ] = stack[stack.length - 1];
      const outgoing = graph.outgoing(node);

      if (index < outgoing.length) {
        stack[stack.length - 1] = [ node, index + 1 ];

        const target = outgoing[index].target;

        if (path.has(target)) {
          found.add(edge(node, target));
        } else if (!done.has(target) && graph.nodes.has(target)) {
          stack.push([ target, 0 ]);
          path.add(target);
        }
      } else {
        stack.pop();
        path.delete(node);
        done.add(node);
      }
    }
  }

  return found;
}

class Writer {

  readonly back: Set<string>;
  readonly headers: Set<string>;
  readonly written = new Set<string>();

  /** Header of an open loop → repeat | while. */
  readonly loops = new Map<string, string>();

  readonly lines: string[] = [];
  readonly lanes = new Set<string>();

  private lane = '';

  constructor(private graph: Graph, private losses: Record<string, number>) {
    this.back = backEdges(graph);
    this.headers = new Set([ ...this.back ].map((key) => key.split('\u0000')[1]));
  }

  private isBack(flow: Flow): boolean {
    return this.back.has(edge(flow.source, flow.target));
  }

  forward(nodeId: string): Flow[] {
    return this.graph.outgoing(nodeId).filter((flow) => !this.isBack(flow));
  }

  backs(nodeId: string): Flow[] {
    return this.graph.outgoing(nodeId).filter((flow) => this.isBack(flow));
  }

  /** Nodes reached from `start` without going back, nearest first. */
  reach(start: string): string[] {
    const order: string[] = [];
    const seen = new Set([ start ]);
    const queue = [ start ];

    while (queue.length) {
      const current = queue.shift()!;

      order.push(current);

      for (const flow of this.forward(current)) {
        if (!seen.has(flow.target) && this.graph.nodes.has(flow.target)) {
          seen.add(flow.target);
          queue.push(flow.target);
        }
      }
    }

    return order;
  }

  /** The first node all branches reach: where the block closes. */
  join(flows: Flow[]): string | null {
    const reaches = flows.map((flow) => this.reach(flow.target));
    const others = reaches.slice(1).map((r) => new Set(r));

    return reaches[0].find((n) => others.every((o) => o.has(n))) ?? null;
  }

  /**
   * The branch that returns, in a straight line, to an open loop: its
   * nodes and the header aimed at. null: the branch does not return (or
   * not in a straight line).
   */
  chainBack(flow: Flow): [ Node[], string ] | null {
    if (this.isBack(flow)) {
      return this.loops.has(flow.target) ? [ [], flow.target ] : null;
    }

    const chain: Node[] = [];
    let current = flow.target;

    while (this.graph.nodes.has(current) && !this.written.has(current)) {
      chain.push(this.graph.nodes.get(current)!);

      const backs = this.backs(current), nexts = this.forward(current);

      if (backs.length && !nexts.length) {
        return this.loops.has(backs[0].target) ? [ chain, backs[0].target ] : null;
      }

      if (nexts.length !== 1 || backs.length) {
        return null;
      }

      current = nexts[0].target;
    }

    return null;
  }

  emit(line: string, depth: number): void {
    this.lines.push('  '.repeat(depth) + line);
  }

  walk(start: string | null, stop: string | null, depth: number): void {
    let nodeId = start;

    while (nodeId !== null && nodeId !== stop && this.graph.nodes.has(nodeId)) {
      if (this.written.has(nodeId)) {
        if (!this.loops.has(nodeId)) {

          // unstructured jump to a node already written: reference, then stop
          this.emit(`:→ ${ text(this.graph.nodes.get(nodeId)!.name || nodeId) };`, depth);
          this.emit('detach', depth);
          count(this.losses, 'jumps');
        }

        return;
      }

      const node = this.graph.nodes.get(nodeId)!;

      if (this.headers.has(nodeId) && isGateway(node) && this.forward(nodeId).length === 2) {
        nodeId = this.whileLoop(node, depth);
        continue;
      }

      if (this.headers.has(nodeId)) {
        this.loops.set(nodeId, REPEAT);
        this.emit('repeat', depth);
      }

      nodeId = this.step(node, depth);
    }
  }

  /** A deciding gateway the body returns to: `while`. Returns the exit. */
  whileLoop(gateway: Node, depth: number): string | null {
    this.written.add(gateway.id);
    this.switchLane(gateway);
    this.loops.set(gateway.id, WHILE);

    const flows = this.forward(gateway.id);
    const body = flows.find((f) => this.returnsTo(f.target, gateway.id)) ?? flows[0];
    const leave = flows.find((f) => f !== body)!;
    const question = text(gateway.name);

    this.emit(`while (${ question || '?' })${ word('is', flowLabel(body)) }`, depth);
    this.walk(body.target, gateway.id, depth + 1);
    this.emit(`endwhile${ word('', flowLabel(leave)) }`, depth);
    this.loops.delete(gateway.id);

    return leave.target;
  }

  returnsTo(start: string, header: string): boolean {
    return this.reach(start).some((n) => this.back.has(edge(n, header)));
  }

  /** Writes a node; returns the next one to write (null: branch ends). */
  step(node: Node, depth: number): string | null {
    this.written.add(node.id);
    this.switchLane(node);

    if (node.local === 'startEvent') {
      this.emit('start', depth);
    } else if (node.local === 'endEvent') {
      this.emit('stop', depth);
    } else if (!isGateway(node)) {
      this.emit(`:${ text(node.name || node.local) };`, depth);
    }

    if (node.expanded) {
      count(this.losses, 'subprocess');
    }

    let outgoing = [ ...this.forward(node.id), ...this.backs(node.id) ];

    outgoing = this.closeLoop(node, outgoing, depth);

    if (outgoing.length <= 1) {
      return outgoing.length ? outgoing[0].target : null;
    }

    const end = this.join(outgoing);

    if (isGateway(node) && node.local !== 'parallelGateway') {
      this.decision(node, outgoing, end, depth);
    } else {

      // several outgoing flows of a task: parallel departure, as in BPMN
      outgoing.forEach((flow, index) => {
        this.emit(index === 0 ? 'fork' : 'fork again', depth);
        this.walk(flow.target, end, depth + 1);
      });

      this.emit('end fork', depth);
    }

    return end;
  }

  decision(gateway: Node, flows: Flow[], end: string | null, depth: number): void {
    const question = text(gateway.name);

    flows.forEach((flow, index) => {
      if (index === 0) {
        this.emit(`if (${ question || '?' }) then${ word('', flowLabel(flow)) }`, depth);
      } else if (index === flows.length - 1) {
        this.emit(`else${ word('', flowLabel(flow)) }`, depth);
      } else {
        this.emit(`elseif (?) then${ word('', flowLabel(flow)) }`, depth);
      }

      this.walk(flow.target, end, depth + 1);
    });

    this.emit('endif', depth);
  }

  /**
   * Closes the open loop a branch returns to: `backward` for the nodes
   * of the return, then `repeat while`; returns the flows left to follow.
   */
  closeLoop(node: Node, flows: Flow[], depth: number): Flow[] {
    for (const flow of flows) {
      const found = this.chainBack(flow);

      if (found === null) {
        continue;
      }

      const [ chain, header ] = found;
      const rest = flows.filter((f) => f !== flow);

      if (this.loops.get(header) === WHILE) {

        // the body of a `while` returns to its gateway: `endwhile` says it
        for (const item of chain) {
          this.written.add(item.id);
          this.emit(`:${ text(item.name || item.local) };`, depth);
        }

        return rest;
      }

      this.loops.delete(header);

      if (chain.length) {
        for (const item of chain) {
          this.written.add(item.id);
        }

        const names = chain.map((item) => text(item.name || item.local)).join(' → ');

        this.emit(`backward :${ names };`, depth);
      }

      const leave = rest.length === 1 ? flowLabel(rest[0]) : '';
      const question = isGateway(node) ? text(node.name) : '';
      const line = `repeat while (${ question || '?' })${ word('is', flowLabel(flow)) }`;

      this.emit(`${ line }${ word('not', leave) }`, depth);

      return rest;
    }

    return flows;
  }

  switchLane(node: Node): void {
    const lane = [ node.pool, node.lane ].filter(Boolean).join(' / ');

    if (lane && lane !== this.lane) {
      this.lane = lane;
      this.lanes.add(lane);

      // a lane is declared outside any block (PlantUML rule): no indent
      this.lines.push(`|${ text(lane) }|`);
    }
  }
}

/** The PlantUML activity diagram of a process graph. */
export function processToPlantuml(graph: Graph, name: string): TextExport {
  const losses: Record<string, number> = {};
  const writer = new Writer(graph, losses);
  const head = [ '@startuml', ...(name ? [ `title ${ text(name) }` ] : []) ];

  for (const start of graph.starts()) {
    writer.walk(start, null, 0);
  }

  // nodes no start reaches (branch of a boundary event…): counted
  for (const node of graph.nodes.values()) {
    if (node.attachedTo) {
      count(losses, 'boundary');
    } else if (!writer.written.has(node.id)) {
      count(losses, 'unreached');
    }
  }

  count(losses, 'messages', graph.messageFlows.length);
  count(losses, 'artifacts', graph.artifacts);

  const exported: Record<string, number> = {};

  for (const id of writer.written) {
    count(exported, nodeCategory(graph.nodes.get(id)!));
  }

  count(exported, 'lane', writer.lanes.size);

  return { text: [ ...head, ...writer.lines, '@enduml' ].join('\n') + '\n', losses, exported };
}
