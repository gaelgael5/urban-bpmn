/**
 * A BPMN process as a Mermaid `flowchart` — Mermaid has no BPMN. Tasks as
 * rounded rectangles, gateways as diamonds, events as circles (double
 * circle for an end), sequence flows as arrows with their condition,
 * lanes (and pools, when there are several) as `subgraph`.
 *
 * Rendered as close as possible and counted (`losses`): an expanded
 * sub-process (shown collapsed, as a subroutine), a boundary event
 * (circle linked by a dotted line to its activity), a message flow
 * between pools (dotted arrow), data objects and annotations (absent).
 *
 * Faithful port of Ossie-studio's `export_bpmn_mermaid.py`: same text
 * for the same process.
 */

import { flowLabel, isGateway, type Graph, type Node } from './graph.ts';

/** The mark of an unnamed gateway, as BPMN draws it. */
const GATEWAY_MARK: Record<string, string> = {
  exclusiveGateway: '×',
  parallelGateway: '+',
  inclusiveGateway: '○',
  complexGateway: '✱',
  eventBasedGateway: '⬠'
};

export interface TextExport {
  text: string;

  /** What was approximated or left out, per construct. */
  losses: Record<string, number>;

  /** What the text shows, per export category. */
  exported: Record<string, number>;
}

export function count(counts: Record<string, number>, what: string, n = 1): void {
  if (n) {
    counts[what] = (counts[what] || 0) + n;
  }
}

/** Export category of a graph node. */
export function nodeCategory(node: Node): string {
  if (isGateway(node)) {
    return 'gateway';
  }

  return node.local.endsWith('Event') ? 'event' : 'task';
}

/** A safe Mermaid identifier (a BPMN id may contain `.` or `-`). */
function mermaidId(value: string): string {
  return 'n_' + value.replace(/[^A-Za-z0-9_]/g, '_');
}

function label(value: string): string {

  // between quotes: `#quot;` is Mermaid's escape of a quote; an empty
  // label would break the shape, hence a space
  const text = value.split(/\s+/).filter(Boolean).join(' ').replace(/"/g, '#quot;');

  return `"${ text || ' ' }"`;
}

function shape(node: Node): string {
  const text = label(node.name || GATEWAY_MARK[node.local] || '');
  const id = mermaidId(node.id);

  if (isGateway(node)) {
    return `${ id }{${ text }}`;
  }

  if (node.local === 'endEvent') {
    return `${ id }(((${ text })))`;
  }

  if (node.local.endsWith('Event')) {
    return `${ id }((${ text }))`;
  }

  if ([ 'subProcess', 'transaction', 'adHocSubProcess' ].includes(node.local)) {
    return `${ id }[[${ text }]]`;
  }

  return `${ id }(${ text })`;
}

/** The Mermaid flowchart of a process graph (same text for 11 and 10). */
export function processToMermaid(graph: Graph): TextExport {
  const losses: Record<string, number> = {};
  const exported: Record<string, number> = {};
  const lines = [ 'flowchart LR' ];

  const pools = [ ...new Set([ ...graph.lanes.values() ].map((entry) => entry.pool)) ];

  pools.forEach((pool, pIndex) => {
    let indent = '  ';

    if (pool) {
      lines.push(`  subgraph pool_${ pIndex }[${ label(pool) }]`);
      indent = '    ';
      count(exported, 'participant');
    }

    const lanes = [ ...graph.lanes.values() ].filter((entry) => entry.pool === pool);

    lanes.forEach(({ lane, ids }, lIndex) => {
      let inner = indent;

      if (lane) {
        lines.push(`${ indent }subgraph lane_${ pIndex }_${ lIndex }[${ label(lane) }]`);
        inner = indent + '  ';
        count(exported, 'lane');
      }

      for (const id of ids) {
        const node = graph.nodes.get(id)!;

        lines.push(`${ inner }${ shape(node) }`);
        count(exported, nodeCategory(node));
      }

      if (lane) {
        lines.push(`${ indent }end`);
      }
    });

    if (pool) {
      lines.push('  end');
    }
  });

  for (const flow of graph.flows) {
    if (graph.nodes.has(flow.source) && graph.nodes.has(flow.target)) {
      const text = flowLabel(flow);
      const arrow = text ? `-->|${ label(text) }|` : '-->';

      lines.push(`  ${ mermaidId(flow.source) } ${ arrow } ${ mermaidId(flow.target) }`);
      count(exported, 'flow');
    }
  }

  for (const node of graph.nodes.values()) {
    if (node.attachedTo && graph.nodes.has(node.attachedTo)) {
      lines.push(`  ${ mermaidId(node.attachedTo) } -.- ${ mermaidId(node.id) }`);
      count(losses, 'boundary');
    }

    if (node.expanded) {
      count(losses, 'subprocess');
    }
  }

  for (const message of graph.messageFlows) {
    if (graph.nodes.has(message.source) && graph.nodes.has(message.target)) {
      const text = message.name;
      const arrow = text ? `-.->|${ label(text) }|` : '-.->';

      lines.push(`  ${ mermaidId(message.source) } ${ arrow } ${ mermaidId(message.target) }`);
      count(exported, 'message');
    }

    count(losses, 'messages');
  }

  count(losses, 'artifacts', graph.artifacts);

  return { text: lines.join('\n') + '\n', losses, exported };
}
