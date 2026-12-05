/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Automatic layout: completes the drawing (`bpmndi`) of a BPMN file
 * whose drawing is missing, so that bpmn-js can show it. Only drawing
 * is added — the logic (elements, flows, lanes, participants) is never
 * created, moved or removed. A fully drawn file is returned unchanged.
 *
 * Two modes:
 *
 * - `full`: nothing of the process is drawn (typically a process written
 *   by an AI from a workshop). Left to right in flow order (a loop does
 *   not move elements back), one horizontal band per lane, one pool per
 *   participant (black boxes included), gateway branches on separate
 *   rows, boundary events on their activity's edge, data objects next to
 *   the activity they are associated with, right-angled flows.
 * - `partial`: the drawing exists but some elements have no position.
 *   An element whose predecessor and successor in the flow are drawn is
 *   placed exactly in the middle of them, in X and in Y (Gael's rule,
 *   05/12/2026). Several consecutive elements between two drawn ones
 *   are spread at equal intervals; with a single drawn neighbour, one
 *   step after the predecessor (or before the successor) on the same
 *   line; with none, below the existing drawing.
 */

import { BpmnModdle } from 'bpmn-moddle';

import urbanModdle from '../moddle/urban.json';

/** What the layout did, reported to the host. */
export interface LayoutReport {

  /** 'none': nothing was missing; 'full' or 'partial': drawing added. */
  mode: 'none' | 'full' | 'partial';

  /** Ids of the elements that received a drawing (shapes and flows). */
  placed: string[];
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

/** Distance between the centres of two consecutive columns. */
const COLUMN = 150;

/** Height of a row inside a lane band. */
const ROW = 130;

/** Extra height at the bottom of a band, where loops are routed. */
const CHANNEL = 30;

const POOL_X = 100;
const POOL_Y = 60;
const POOL_GAP = 40;
const POOL_HEADER = 30;
const LANE_HEADER = 30;
const BLACK_BOX_HEIGHT = 60;

/** First column centre, from the left edge of the content area. */
const FIRST_COLUMN = 90;

const NONE: LayoutReport = { mode: 'none', placed: [] };

const is = (bo: any, type: string) => !!bo && typeof bo.$instanceOf === 'function' && bo.$instanceOf(type);

/** Standard size of a shape, as bpmn-js creates it. */
function sizeOf(bo: any): { width: number; height: number } {
  if (is(bo, 'bpmn:Gateway')) {
    return { width: 50, height: 50 };
  }

  if (is(bo, 'bpmn:Event')) {
    return { width: 36, height: 36 };
  }

  if (is(bo, 'bpmn:DataObjectReference')) {
    return { width: 36, height: 50 };
  }

  if (is(bo, 'bpmn:DataStoreReference')) {
    return { width: 50, height: 50 };
  }

  return { width: 100, height: 80 };
}

const centre = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

const boxAt = (c: Point, size: { width: number; height: number }): Box => ({
  x: c.x - size.width / 2,
  y: c.y - size.height / 2,
  width: size.width,
  height: size.height
});

/**
 * Completes the drawing of a BPMN XML. Returns the XML unchanged (same
 * string) when nothing is missing, or when the XML cannot be read — the
 * import then reports the reading error itself.
 */
export async function completeLayout(xml: string): Promise<{ xml: string; layout: LayoutReport }> {
  const moddle: any = new BpmnModdle({ urban: urbanModdle });

  let definitions: any;

  try {
    ({ rootElement: definitions } = await moddle.fromXML(xml));
  } catch {
    return { xml, layout: NONE };
  }

  const layout = new Layout(moddle, definitions, xml);
  const report = layout.run();

  if (report.mode === 'none') {
    return { xml, layout: NONE };
  }

  const { xml: completed } = await moddle.toXML(definitions, { format: true });

  return { xml: completed, layout: report };
}

class Layout {

  private plane: any = null;
  private root: any = null;

  /** Drawn geometry, by semantic element. */
  private geometry = new Map<any, Box>();

  /** Semantic elements that already have a drawing (shape or edge). */
  private drawn = new Set<any>();

  private ids: Set<string>;
  private placed: string[] = [];

  private processes: { process: any; participant: any | null }[] = [];
  private blackBoxes: any[] = [];

  constructor(private moddle: any, private definitions: any, xml: string) {
    this.ids = new Set(Array.from(xml.matchAll(/\bid="([^"]+)"/g), (m) => m[1]));
  }

  run(): LayoutReport {
    const rootElements: any[] = this.definitions.get('rootElements') || [];
    const diagram = (this.definitions.get('diagrams') || [])[0];

    this.plane = diagram?.plane || null;
    this.root = this.plane?.bpmnElement ||
      rootElements.find((e) => is(e, 'bpmn:Collaboration')) ||
      rootElements.find((e) => is(e, 'bpmn:Process')) ||
      null;

    if (!this.root) {
      return NONE;
    }

    for (const element of (this.plane?.get('planeElement') || [])) {
      const bo = element.bpmnElement;

      if (!bo) {
        continue;
      }

      this.drawn.add(bo);

      if (element.bounds) {
        const { x, y, width, height } = element.bounds;
        this.geometry.set(bo, { x, y, width, height });
      }
    }

    if (is(this.root, 'bpmn:Collaboration')) {
      for (const participant of this.root.get('participants') || []) {
        const process = participant.processRef;

        if (process && (process.get('flowElements') || []).length) {
          this.processes.push({ process, participant });
        } else {
          this.blackBoxes.push(participant);
        }
      }
    } else if (is(this.root, 'bpmn:Process')) {
      this.processes.push({ process: this.root, participant: null });
    } else {
      return NONE;
    }

    const nodes = this.processes.flatMap(({ process }) => this.flowNodes(process));
    const containers = [
      ...this.processes.map((p) => p.participant).filter(Boolean),
      ...this.blackBoxes,
      ...this.processes.flatMap(({ process }) => this.lanes(process).map((l) => l.lane))
    ];

    if (!nodes.length && !containers.length) {
      return NONE;
    }

    const anythingDrawn = [ ...nodes, ...containers ].some((bo) => this.drawn.has(bo));

    this.ensurePlane();

    if (anythingDrawn) {
      this.partial();
    } else {
      this.full();
    }

    this.connect();

    return this.placed.length
      ? { mode: anythingDrawn ? 'partial' : 'full', placed: this.placed }
      : NONE;
  }

  // -------------------------------------------------------------------------
  // model helpers
  // -------------------------------------------------------------------------

  private flowNodes(process: any): any[] {
    return (process.get('flowElements') || []).filter((e: any) => is(e, 'bpmn:FlowNode'));
  }

  private sequenceFlows(process: any): any[] {
    return (process.get('flowElements') || []).filter((e: any) => is(e, 'bpmn:SequenceFlow'));
  }

  private dataRefs(process: any): any[] {
    return (process.get('flowElements') || []).filter(
      (e: any) => is(e, 'bpmn:DataObjectReference') || is(e, 'bpmn:DataStoreReference')
    );
  }

  /** Data associations of a process: [association, activity, data ref, direction]. */
  private dataAssociations(process: any): { association: any; activity: any; data: any; input: boolean }[] {
    const found: { association: any; activity: any; data: any; input: boolean }[] = [];

    for (const activity of this.flowNodes(process)) {
      for (const association of activity.get('dataInputAssociations') || []) {
        for (const data of association.get('sourceRef') || []) {
          found.push({ association, activity, data, input: true });
        }
      }

      for (const association of activity.get('dataOutputAssociations') || []) {
        if (association.targetRef) {
          found.push({ association, activity, data: association.targetRef, input: false });
        }
      }
    }

    return found;
  }

  /** Lanes of a process, depth first, with their depth (1 = top level). */
  private lanes(process: any): { lane: any; depth: number; leaf: boolean }[] {
    const result: { lane: any; depth: number; leaf: boolean }[] = [];

    const visit = (laneSet: any, depth: number) => {
      for (const lane of laneSet?.get('lanes') || []) {
        const children = lane.childLaneSet?.get('lanes') || [];

        result.push({ lane, depth, leaf: !children.length });
        visit(lane.childLaneSet, depth + 1);
      }
    };

    for (const laneSet of process.get('laneSets') || []) {
      visit(laneSet, 1);
    }

    return result;
  }

  /** The deepest lane each flow node belongs to. */
  private laneOf(process: any): Map<any, any> {
    const result = new Map<any, any>();

    for (const { lane } of this.lanes(process)) {
      for (const node of lane.get('flowNodeRef') || []) {
        result.set(node, lane);
      }
    }

    return result;
  }

  private id(base: string): string {
    let id = `${ base }_di`;
    let n = 2;

    while (this.ids.has(id)) {
      id = `${ base }_di_${ n++ }`;
    }

    this.ids.add(id);

    return id;
  }

  private ensurePlane(): void {
    if (this.plane) {
      if (!this.plane.bpmnElement) {
        this.plane.bpmnElement = this.root;
      }

      return;
    }

    this.plane = this.moddle.create('bpmndi:BPMNPlane', {
      id: this.id('BPMNPlane'),
      bpmnElement: this.root,
      planeElement: []
    });

    const diagram = this.moddle.create('bpmndi:BPMNDiagram', {
      id: this.id('BPMNDiagram'),
      plane: this.plane
    });

    this.definitions.get('diagrams').push(diagram);
  }

  private addShape(bo: any, box: Box, attrs: Record<string, unknown> = {}): void {
    const shape = this.moddle.create('bpmndi:BPMNShape', {
      id: this.id(bo.id),
      bpmnElement: bo,
      bounds: this.moddle.create('dc:Bounds', box),
      ...attrs
    });

    this.plane.get('planeElement').push(shape);
    this.geometry.set(bo, box);
    this.drawn.add(bo);
    this.placed.push(bo.id);
  }

  private addEdge(bo: any, points: Point[]): void {
    const edge = this.moddle.create('bpmndi:BPMNEdge', {
      id: this.id(bo.id),
      bpmnElement: bo,
      waypoint: points.map((p) => this.moddle.create('dc:Point', { x: p.x, y: p.y }))
    });

    this.plane.get('planeElement').push(edge);
    this.drawn.add(bo);
    this.placed.push(bo.id);
  }

  private shapeAttrs(bo: any): Record<string, unknown> {
    if (is(bo, 'bpmn:Participant') || is(bo, 'bpmn:Lane')) {
      return { isHorizontal: true };
    }

    if (is(bo, 'bpmn:SubProcess')) {
      return { isExpanded: false };
    }

    if (is(bo, 'bpmn:ExclusiveGateway')) {
      return { isMarkerVisible: true };
    }

    return {};
  }

  // -------------------------------------------------------------------------
  // full layout
  // -------------------------------------------------------------------------

  private full(): void {
    let top = POOL_Y;
    const pools: { participant: any; box: Box }[] = [];

    for (const { process, participant } of this.processes) {
      const height = this.layoutProcess(process, participant, top);

      top += height + POOL_GAP;
    }

    // pools share the width of the widest one
    let right = POOL_X + 600;

    for (const [ bo, box ] of this.geometry) {
      if (is(bo, 'bpmn:FlowNode') || is(bo, 'bpmn:DataObjectReference') || is(bo, 'bpmn:DataStoreReference')) {
        right = Math.max(right, box.x + box.width + 60);
      }
    }

    for (const { process, participant } of this.processes) {
      const lanes = this.lanes(process);
      const band = this.bandsOf.get(process)!;

      if (participant) {
        pools.push({ participant, box: { x: POOL_X, y: band.top, width: right - POOL_X, height: band.height } });
      }

      const left = POOL_X + (participant ? POOL_HEADER : 0);

      for (const { lane, depth } of lanes) {
        const extent = band.lanes.get(lane);

        if (extent) {
          const x = left + LANE_HEADER * (depth - 1);

          this.addShape(lane, { x, y: extent.top, width: right - x, height: extent.height },
            this.shapeAttrs(lane));
        }
      }
    }

    for (const participant of this.blackBoxes) {
      pools.push({ participant, box: { x: POOL_X, y: top, width: right - POOL_X, height: BLACK_BOX_HEIGHT } });
      top += BLACK_BOX_HEIGHT + POOL_GAP;
    }

    for (const { participant, box } of pools) {
      this.addShape(participant, box, this.shapeAttrs(participant));
    }
  }

  /** Height at which each loop (back edge) runs, by edge key. */
  private channels = new Map<string, number>();

  /** Per process: its total band and the extent of each lane. */
  private bandsOf = new Map<any, { top: number; height: number; lanes: Map<any, { top: number; height: number }> }>();

  /** Lays out one process from `top`; returns the height it takes. */
  private layoutProcess(process: any, participant: any | null, top: number): number {
    const nodes = this.flowNodes(process);
    const boundaries = nodes.filter((n) => is(n, 'bpmn:BoundaryEvent'));
    const main = nodes.filter((n) => !is(n, 'bpmn:BoundaryEvent'));
    const hostOf = (n: any) => (is(n, 'bpmn:BoundaryEvent') && n.attachedToRef) || n;

    // forward graph on main nodes; a boundary event's flows leave from its host
    const outgoing = new Map<any, any[]>(main.map((n) => [ n, [] ]));
    const flows = this.sequenceFlows(process);

    for (const flow of flows) {
      const source = hostOf(flow.sourceRef);
      const target = flow.targetRef;

      if (outgoing.has(source) && outgoing.has(target)) {
        outgoing.get(source)!.push(target);
      }
    }

    const back = this.backEdges(main, outgoing);
    const rank = this.ranks(main, outgoing, back);

    // lanes: one band per leaf lane, plus a band for nodes outside lanes
    const laneOf = this.laneOf(process);
    const lanes = this.lanes(process);
    const leaves = lanes.filter((l) => l.leaf).map((l) => l.lane);
    const outside = Symbol('outside');
    const bands: any[] = leaves.length ? [ ...leaves ] : [ outside ];

    const dataRefs = this.dataRefs(process);
    const associations = this.dataAssociations(process);

    if (leaves.length && main.some((n) => !laneOf.has(n))) {
      bands.push(outside);
    }

    const bandOf = (n: any) => {
      const lane = laneOf.get(n);

      return lane && bands.includes(lane) ? lane : bands.includes(outside) ? outside : bands[0];
    };

    // rows: the main path stays on one line, branches take the next free row
    const occupied = new Map<any, Set<string>>(bands.map((b) => [ b, new Set<string>() ]));
    const row = new Map<any, number>();
    const column = new Map<any, number>();
    const assigned = new Map<any, any>();

    const place = (n: any, band: any, col: number, preferred: number) => {
      const used = occupied.get(band)!;
      let r = Math.max(0, preferred);

      while (used.has(`${ col }:${ r }`)) {
        r++;
      }

      used.add(`${ col }:${ r }`);
      row.set(n, r);
      column.set(n, col);
      assigned.set(n, band);
    };

    // predecessors by normal flows (a boundary event's flows are kept apart)
    const normalIncoming = new Map<any, any[]>(main.map((n) => [ n, [] ]));
    const boundaryHosts = new Map<any, any[]>(main.map((n) => [ n, [] ]));

    for (const flow of flows) {
      const source = flow.sourceRef, target = flow.targetRef;

      if (!normalIncoming.has(target)) {
        continue;
      }

      if (is(source, 'bpmn:BoundaryEvent') && source.attachedToRef) {
        boundaryHosts.get(target)!.push(source.attachedToRef);
      } else if (normalIncoming.has(source) && !back.has(this.edgeKey(source, target))) {
        normalIncoming.get(target)!.push(source);
      }
    }

    for (const n of this.flowOrder(main, outgoing)) {
      const band = bandOf(n);
      const predecessor = normalIncoming.get(n)!.find((p) => row.has(p) && assigned.get(p) === band);
      const host = boundaryHosts.get(n)!.find((h) => row.has(h) && assigned.get(h) === band);

      const preferred = predecessor ? row.get(predecessor)! : host ? row.get(host)! + 1 : 0;

      place(n, band, rank.get(n)!, preferred);
    }

    // data objects and stores: next to (below) the activity they belong to
    for (const data of dataRefs) {
      const anchor = this.anchorOf(data, associations);

      if (anchor && column.has(anchor)) {
        place(data, bandOf(anchor), column.get(anchor)!, row.get(anchor)! + 1);
      }
    }

    // geometry
    const depth = Math.max(0, ...lanes.map((l) => l.depth));
    const left = POOL_X + (participant ? POOL_HEADER : 0) + LANE_HEADER * depth;
    const bandTop = new Map<any, number>();
    const bandHeight = new Map<any, number>();
    let y = top;

    // a loop runs in a channel at the bottom of the band of its lower end
    const channelBand = new Map<string, any>();

    for (const key of back) {
      const [ sourceId, targetId ] = key.split('\u0000');
      const ends = main.filter((n) => n.id === sourceId || n.id === targetId).filter((n) => assigned.has(n));
      const lowest = ends.sort((a, b) =>
        bands.indexOf(assigned.get(b)) - bands.indexOf(assigned.get(a)) || row.get(b)! - row.get(a)!)[0];

      if (lowest) {
        channelBand.set(key, assigned.get(lowest));
      }
    }

    for (const band of bands) {
      const rows = Math.max(0, ...[ ...row ].filter(([ n ]) => assigned.get(n) === band).map(([ , r ]) => r)) + 1;
      const height = rows * ROW + ([ ...channelBand.values() ].includes(band) ? CHANNEL : 0);

      bandTop.set(band, y);
      bandHeight.set(band, height);
      y += height;
    }

    for (const [ key, band ] of channelBand) {
      this.channels.set(key, bandTop.get(band)! + bandHeight.get(band)! - CHANNEL / 2);
    }

    for (const [ n, r ] of row) {
      const c = { x: left + FIRST_COLUMN + column.get(n)! * COLUMN, y: bandTop.get(assigned.get(n))! + ROW / 2 + r * ROW };

      this.addShape(n, boxAt(c, sizeOf(n)), this.shapeAttrs(n));
    }

    this.placeBoundaries(boundaries);

    // lane extents (parents span their children)
    const extents = new Map<any, { top: number; height: number }>();

    const extentOf = (lane: any): { top: number; height: number } | null => {
      if (bandTop.has(lane)) {
        return { top: bandTop.get(lane)!, height: bandHeight.get(lane)! };
      }

      const children = (lane.childLaneSet?.get('lanes') || []).map(extentOf).filter(Boolean);

      if (!children.length) {
        return null;
      }

      const first = children[0]!, last = children[children.length - 1]!;

      return { top: first.top, height: last.top + last.height - first.top };
    };

    for (const { lane } of lanes) {
      const extent = extentOf(lane);

      if (extent) {
        extents.set(lane, extent);
      }
    }

    this.bandsOf.set(process, { top, height: y - top, lanes: extents });

    return y - top;
  }

  /** The activity a data object or store is associated with, if any. */
  private anchorOf(data: any, associations: { activity: any; data: any }[]): any {
    return associations.find((a) => a.data === data)?.activity || null;
  }

  private edgeKey(a: any, b: any): string {
    return `${ a.id }\u0000${ b.id }`;
  }

  /** Flows returning to a node of the current path (iterative depth first search). */
  private backEdges(nodes: any[], outgoing: Map<any, any[]>): Set<string> {
    const back = new Set<string>();
    const done = new Set<any>();

    for (const start of this.starts(nodes, outgoing)) {
      if (done.has(start)) {
        continue;
      }

      const stack: [ any, number ][] = [ [ start, 0 ] ];
      const path = new Set([ start ]);

      while (stack.length) {
        const [ node, index ] = stack[stack.length - 1];
        const targets = outgoing.get(node) || [];

        if (index < targets.length) {
          stack[stack.length - 1] = [ node, index + 1 ];

          const target = targets[index];

          if (path.has(target)) {
            back.add(this.edgeKey(node, target));
          } else if (!done.has(target)) {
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

    return back;
  }

  /** Start events, else nodes without incoming flow, else the first node. */
  private starts(nodes: any[], outgoing: Map<any, any[]>): any[] {
    const targets = new Set([ ...outgoing.values() ].flat());
    const starts = nodes.filter((n) => is(n, 'bpmn:StartEvent'));
    const sources = nodes.filter((n) => !targets.has(n));

    return [ ...starts, ...sources.filter((n) => !starts.includes(n)), ...nodes ];
  }

  /** Column of each node: the longest forward path from a start. */
  private ranks(nodes: any[], outgoing: Map<any, any[]>, back: Set<string>): Map<any, number> {
    const rank = new Map<any, number>();
    const indegree = new Map<any, number>(nodes.map((n) => [ n, 0 ]));
    const forward = (n: any) => (outgoing.get(n) || []).filter((t) => !back.has(this.edgeKey(n, t)));

    for (const n of nodes) {
      for (const t of forward(n)) {
        indegree.set(t, indegree.get(t)! + 1);
      }
    }

    const queue = nodes.filter((n) => indegree.get(n) === 0);

    for (const n of queue) {
      rank.set(n, 0);
    }

    while (queue.length) {
      const n = queue.shift();

      for (const t of forward(n)) {
        rank.set(t, Math.max(rank.get(t) ?? 0, rank.get(n)! + 1));
        indegree.set(t, indegree.get(t)! - 1);

        if (indegree.get(t) === 0) {
          queue.push(t);
        }
      }
    }

    // nodes left in a cycle no start reaches: after their known predecessors
    for (const n of nodes) {
      if (!rank.has(n)) {
        const known = nodes.filter((p) => rank.has(p) && forward(p).includes(n)).map((p) => rank.get(p)! + 1);

        rank.set(n, Math.max(0, ...known));
      }
    }

    return rank;
  }

  /** Breadth first from the starts, then the rest in file order. */
  private flowOrder(nodes: any[], outgoing: Map<any, any[]>): any[] {
    const order: any[] = [];
    const seen = new Set<any>();
    const queue: any[] = [];

    for (const start of this.starts(nodes, outgoing)) {
      if (seen.has(start)) {
        continue;
      }

      seen.add(start);
      queue.push(start);

      while (queue.length) {
        const n = queue.shift();

        order.push(n);

        for (const t of outgoing.get(n) || []) {
          if (!seen.has(t)) {
            seen.add(t);
            queue.push(t);
          }
        }
      }
    }

    return order;
  }

  /** Boundary events on the bottom edge of their drawn activity. */
  private placeBoundaries(boundaries: any[]): void {
    const byHost = new Map<any, any[]>();

    for (const b of boundaries) {
      if (!this.drawn.has(b) && b.attachedToRef && this.geometry.has(b.attachedToRef)) {
        byHost.set(b.attachedToRef, [ ...(byHost.get(b.attachedToRef) || []), b ]);
      }
    }

    for (const [ host, list ] of byHost) {
      const box = this.geometry.get(host)!;

      list.forEach((b, i) => {
        const c = { x: box.x + box.width * (i + 1) / (list.length + 1), y: box.y + box.height };

        this.addShape(b, boxAt(c, sizeOf(b)));
      });
    }
  }

  // -------------------------------------------------------------------------
  // partial layout: the rule of the middle
  // -------------------------------------------------------------------------

  private partial(): void {
    const drawnBoxes = [ ...this.geometry.values() ];
    const bottom = drawnBoxes.length ? Math.max(...drawnBoxes.map((b) => b.y + b.height)) : POOL_Y;
    const leftmost = drawnBoxes.length ? Math.min(...drawnBoxes.map((b) => b.x)) : POOL_X;
    let orphan = 0;

    for (const { process } of this.processes) {
      const nodes = this.flowNodes(process).filter((n) => !is(n, 'bpmn:BoundaryEvent'));
      const flows = this.sequenceFlows(process);
      const incoming = (n: any) => flows.filter((f) => f.targetRef === n).map((f) => f.sourceRef);
      const outgoing = (n: any) => flows.filter((f) => f.sourceRef === n).map((f) => f.targetRef);
      const known = (n: any) => this.geometry.has(n);

      for (const node of nodes) {
        if (known(node)) {
          continue;
        }

        // the chain of consecutive elements without position around `node`
        const chain = [ node ];
        const inChain = new Set(chain);
        let predecessor: any = null, successor: any = null;

        for (let current = node; ;) {
          const sources = incoming(current);
          const drawnSource = sources.find(known);

          if (drawnSource) {
            predecessor = drawnSource;
            break;
          }

          const next = sources.find((s) => nodes.includes(s) && !known(s) && !inChain.has(s));

          if (!next) {
            break;
          }

          chain.unshift(next);
          inChain.add(next);
          current = next;
        }

        for (let current = node; ;) {
          const targets = outgoing(current);
          const drawnTarget = targets.find(known);

          if (drawnTarget) {
            successor = drawnTarget;
            break;
          }

          const next = targets.find((t) => nodes.includes(t) && !known(t) && !inChain.has(t));

          if (!next) {
            break;
          }

          chain.push(next);
          inChain.add(next);
          current = next;
        }

        const k = chain.length;

        chain.forEach((n, i) => {
          let c: Point;

          if (predecessor && successor) {
            const p = centre(this.geometry.get(predecessor)!);
            const s = centre(this.geometry.get(successor)!);
            const t = (i + 1) / (k + 1);

            c = { x: p.x + (s.x - p.x) * t, y: p.y + (s.y - p.y) * t };
          } else if (predecessor) {
            const p = centre(this.geometry.get(predecessor)!);

            c = { x: p.x + (i + 1) * COLUMN, y: p.y };
          } else if (successor) {
            const s = centre(this.geometry.get(successor)!);

            c = { x: s.x - (k - i) * COLUMN, y: s.y };
          } else {
            c = { x: leftmost + FIRST_COLUMN + orphan++ * COLUMN, y: bottom + ROW };
          }

          this.addShape(n, boxAt(c, sizeOf(n)), this.shapeAttrs(n));
        });
      }

      this.placeBoundaries(this.flowNodes(process).filter((n) => is(n, 'bpmn:BoundaryEvent')));

      // data objects and stores without position, below their activity
      for (const { activity, data } of this.dataAssociations(process)) {
        if (!known(data) && known(activity)) {
          const box = this.geometry.get(activity)!;
          const size = sizeOf(data);

          this.addShape(data, boxAt({ x: box.x + box.width / 2, y: box.y + box.height + 30 + size.height / 2 }, size));
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // flows: every flow without drawing whose two ends have a shape
  // -------------------------------------------------------------------------

  private connect(): void {
    for (const { process } of this.processes) {
      for (const flow of this.sequenceFlows(process)) {
        const s = this.geometry.get(flow.sourceRef), t = this.geometry.get(flow.targetRef);

        if (!this.drawn.has(flow) && s && t) {
          this.addEdge(flow, this.route(flow.sourceRef, s, flow.targetRef, t));
        }
      }

      for (const { association, activity, data, input } of this.dataAssociations(process)) {
        const a = this.geometry.get(activity), d = this.geometry.get(data);

        if (!this.drawn.has(association) && a && d) {
          const points = this.vertical(d, a);

          this.addEdge(association, input ? points : points.reverse());
        }
      }
    }

    if (is(this.root, 'bpmn:Collaboration')) {
      for (const message of this.root.get('messageFlows') || []) {
        const s = this.geometry.get(message.sourceRef), t = this.geometry.get(message.targetRef);

        if (!this.drawn.has(message) && s && t) {
          this.addEdge(message, this.vertical(s, t));
        }
      }
    }
  }

  /** Right-angled route of a sequence flow. */
  private route(sourceBo: any, s: Box, targetBo: any, t: Box): Point[] {
    const sc = centre(s), tc = centre(t);
    const r = (p: Point) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });

    // a boundary event leaves downwards, then runs in the gaps between
    // shapes (below its activity, then left of the target)
    if (is(sourceBo, 'bpmn:BoundaryEvent')) {
      const bottom = s.y + s.height;

      if (t.x > sc.x && tc.y > bottom) {
        const gapY = bottom + 8, gapX = t.x - 25;

        return [ { x: sc.x, y: bottom }, { x: sc.x, y: gapY }, { x: gapX, y: gapY },
          { x: gapX, y: tc.y }, { x: t.x, y: tc.y } ].map(r);
      }

      return [ { x: sc.x, y: bottom }, { x: sc.x, y: tc.y }, { x: t.x, y: tc.y } ].map(r);
    }

    // going back (loop): in the channel at the bottom of the band, leaving
    // and entering off-centre so as not to run over what sits below a task
    if (tc.x <= sc.x) {
      const key = `${ sourceBo.id }\u0000${ targetBo.id }`;
      const low = this.channels.get(key) ?? Math.max(s.y + s.height, t.y + t.height) + 25;
      const sx = s.width >= 80 ? sc.x - 25 : sc.x;
      const tx = t.width >= 80 ? tc.x + 25 : tc.x;

      return [ { x: sx, y: s.y + s.height }, { x: sx, y: low }, { x: tx, y: low }, { x: tx, y: t.y + t.height } ].map(r);
    }

    if (Math.abs(sc.y - tc.y) < 1) {
      return [ { x: s.x + s.width, y: sc.y }, { x: t.x, y: tc.y } ].map(r);
    }

    const down = tc.y > sc.y;

    // a gateway leaves from its top or bottom corner
    if (is(sourceBo, 'bpmn:Gateway')) {
      return [ { x: sc.x, y: down ? s.y + s.height : s.y }, { x: sc.x, y: tc.y }, { x: t.x, y: tc.y } ].map(r);
    }

    // a joining gateway is entered from its top or bottom corner
    if (is(targetBo, 'bpmn:Gateway')) {
      return [ { x: s.x + s.width, y: sc.y }, { x: tc.x, y: sc.y }, { x: tc.x, y: down ? t.y : t.y + t.height } ].map(r);
    }

    const middle = (s.x + s.width + t.x) / 2;

    return [ { x: s.x + s.width, y: sc.y }, { x: middle, y: sc.y }, { x: middle, y: tc.y }, { x: t.x, y: tc.y } ].map(r);
  }

  /** A vertical route between two stacked shapes (message flows, data associations). */
  private vertical(s: Box, t: Box): Point[] {
    const sc = centre(s), tc = centre(t);
    const down = tc.y > sc.y;
    const sy = down ? s.y + s.height : s.y;
    const ty = down ? t.y : t.y + t.height;

    // a wide shape (a pool) is joined straight above or below the other end
    if (s.width > 200 && tc.x >= s.x && tc.x <= s.x + s.width) {
      return [ { x: tc.x, y: sy }, { x: tc.x, y: ty } ];
    }

    if (t.width > 200 && sc.x >= t.x && sc.x <= t.x + t.width) {
      return [ { x: sc.x, y: sy }, { x: sc.x, y: ty } ];
    }

    if (Math.abs(sc.x - tc.x) < 1) {
      return [ { x: sc.x, y: sy }, { x: tc.x, y: ty } ];
    }

    const middle = (sy + ty) / 2;

    return [ { x: sc.x, y: sy }, { x: sc.x, y: middle }, { x: tc.x, y: middle }, { x: tc.x, y: ty } ];
  }
}
