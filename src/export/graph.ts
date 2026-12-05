/**
 * The graph of a BPMN process, for the formats that have no BPMN
 * (Mermaid, PlantUML): nodes (tasks, gateways, events), sequence flows
 * with their condition, lanes and pools. Faithful port of Ossie-studio's
 * `bpmn_graph.py`, so that both translate a process the same way.
 *
 * A sub-process is one node (its content is not unfolded); a boundary
 * event is kept with the activity that carries it; message flows
 * between pools are kept apart. What does not translate is counted by
 * the export, never guessed.
 */

import { ExportError } from './types.ts';

export const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';

export const TASKS = new Set([
  'task', 'userTask', 'serviceTask', 'sendTask', 'receiveTask', 'manualTask',
  'businessRuleTask', 'scriptTask', 'callActivity'
]);

export const SUBPROCESSES = new Set([ 'subProcess', 'transaction', 'adHocSubProcess' ]);

export const GATEWAYS = new Set([
  'exclusiveGateway', 'inclusiveGateway', 'parallelGateway', 'complexGateway', 'eventBasedGateway'
]);

export const EVENTS = new Set([
  'startEvent', 'endEvent', 'intermediateCatchEvent', 'intermediateThrowEvent', 'boundaryEvent'
]);

/** What a diagram without BPMN does not show: data, annotations, groups. */
export const ARTIFACTS = new Set([
  'dataObjectReference', 'dataStoreReference', 'textAnnotation', 'group', 'dataObject'
]);

export interface Node {
  id: string;

  /** BPMN local name (`userTask`, `exclusiveGateway`…). */
  local: string;

  name: string;

  /** Lane name; empty: no lane. */
  lane: string;

  /** Pool (participant) name; empty: single process. */
  pool: string;

  /** Boundary event: the activity that carries it. */
  attachedTo: string;

  /** Sub-process that contains elements (not unfolded). */
  expanded: boolean;
}

export interface Flow {
  source: string;
  target: string;
  name: string;
  condition: string;
}

export function isTask(node: Node): boolean {
  return TASKS.has(node.local) || SUBPROCESSES.has(node.local);
}

export function isGateway(node: Node): boolean {
  return GATEWAYS.has(node.local);
}

export function flowLabel(flow: Flow): string {
  return flow.name || flow.condition;
}

export class Graph {

  /** In file order. */
  nodes = new Map<string, Node>();

  flows: Flow[] = [];

  messageFlows: Flow[] = [];

  /** (pool, lane) → node ids, in file order. */
  lanes = new Map<string, { pool: string; lane: string; ids: string[] }>();

  artifacts = 0;

  outgoing(nodeId: string): Flow[] {
    return this.flows.filter((flow) => flow.source === nodeId);
  }

  /**
   * Where the flow starts: start events, else nodes without incoming
   * flow (a process without start event stays translatable).
   */
  starts(): string[] {
    const targets = new Set(this.flows.map((flow) => flow.target));
    const nodes = [ ...this.nodes.values() ];
    const firsts = nodes.filter((node) => node.local === 'startEvent').map((node) => node.id);

    return firsts.length ? firsts : nodes
      .filter((node) => !targets.has(node.id) && !node.attachedTo)
      .map((node) => node.id);
  }

  addToLane(pool: string, lane: string, id: string): void {
    const key = `${ pool }\u0000${ lane }`;

    if (!this.lanes.has(key)) {
      this.lanes.set(key, { pool, lane, ids: [] });
    }

    this.lanes.get(key)!.ids.push(id);
  }
}

const textOf = (element: Element) => (element.textContent || '').split(/\s+/).filter(Boolean).join(' ');

const attr = (element: Element, name: string) => element.getAttribute(name) || '';

function children(element: Element, local?: string): Element[] {
  return Array.from(element.children).filter(
    (child) => child.namespaceURI === BPMN_NS && (!local || child.localName === local)
  );
}

function readProcess(process: Element, pool: string, graph: Graph): void {
  const laneOf = new Map<string, string>();

  for (const lane of Array.from(process.getElementsByTagNameNS(BPMN_NS, 'lane'))) {
    for (const ref of children(lane, 'flowNodeRef')) {
      laneOf.set((ref.textContent || '').trim(), attr(lane, 'name'));
    }
  }

  for (const child of Array.from(process.children)) {
    const local = child.localName;
    const id = attr(child, 'id');

    if (child.namespaceURI !== BPMN_NS) {
      continue;
    }

    if (TASKS.has(local) || SUBPROCESSES.has(local) || GATEWAYS.has(local) || EVENTS.has(local)) {
      const expanded = SUBPROCESSES.has(local) && Array.from(child.children).some(
        (c) => TASKS.has(c.localName) || GATEWAYS.has(c.localName) || EVENTS.has(c.localName)
      );

      const node: Node = {
        id,
        local,
        name: attr(child, 'name'),
        lane: laneOf.get(id) || '',
        pool,
        attachedTo: attr(child, 'attachedToRef'),
        expanded
      };

      graph.nodes.set(id, node);
      graph.addToLane(pool, node.lane, id);
    } else if (local === 'sequenceFlow') {
      const condition = children(child, 'conditionExpression')[0];

      graph.flows.push({
        source: attr(child, 'sourceRef'),
        target: attr(child, 'targetRef'),
        name: attr(child, 'name'),
        condition: condition ? textOf(condition) : ''
      });
    } else if (ARTIFACTS.has(local)) {
      graph.artifacts++;
    }
  }
}

/** The graph of a BPMN file. */
export function readGraph(xml: string): Graph {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;

  if (doc.getElementsByTagName('parsererror').length) {
    throw new ExportError('EXPORT_FAILED', 'XML BPMN illisible');
  }

  if (root.namespaceURI !== BPMN_NS || root.localName !== 'definitions') {
    throw new ExportError('EXPORT_FAILED', `ce n'est pas un fichier BPMN : ${ root.localName }`);
  }

  const pools = new Map<string, string>();

  for (const participant of Array.from(root.getElementsByTagNameNS(BPMN_NS, 'participant'))) {
    pools.set(attr(participant, 'processRef'), attr(participant, 'name'));
  }

  const graph = new Graph();

  for (const process of children(root, 'process')) {

    // a single pool need not be named: only several pools are told apart
    const pool = pools.size > 1 ? pools.get(attr(process, 'id')) || '' : '';

    readProcess(process, pool, graph);
  }

  for (const message of Array.from(root.getElementsByTagNameNS(BPMN_NS, 'messageFlow'))) {
    graph.messageFlows.push({
      source: attr(message, 'sourceRef'),
      target: attr(message, 'targetRef'),
      name: attr(message, 'name'),
      condition: ''
    });
  }

  return graph;
}
