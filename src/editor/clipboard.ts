/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Copy and paste of the editor (`copy()`, `paste(position?)`,
 * `canPaste()`, Ctrl + C / X / V), on the copy-paste of bpmn-js: what
 * is copied is a snapshot of the selection, kept in the editor's own
 * clipboard; a paste creates NEW BPMN elements from it.
 *
 * A paste is placed at once, the gesture of urban-archimate: Ctrl + V
 * puts the copied group centred on a point of the drawing (under the
 * pointer, or in the middle of the visible part) in one command —
 * bpmn-js would hang the copy to the pointer until a click instead.
 *
 * The target is found the way the create tool finds it while
 * hovering: the deepest shape under the group's centre that accepts
 * the pasted elements (a lane, a pool, a sub-process…), otherwise one
 * of its parents, otherwise the displayed view itself — with the same
 * rules.
 */

import { getBBox } from 'diagram-js/lib/util/Elements';

import type { ObjectKey, PasteReport } from '../contract/types.ts';

import { rootOf } from '../export/drawing.ts';

import { isBareNote, keyOf } from './objectSearch.ts';

interface Point {
  x: number;
  y: number;
}

/**
 * What a paste did: the elements it created, or `refused` when no
 * shape under the point can receive them; null when nothing is copied.
 */
export type PasteOutcome = { pasted: any[] } | { refused: true } | null;

/**
 * How many objects a copy holds: elements, relations, notes and frames
 * (with what is drawn inside them), not their labels.
 */
export function treeCount(tree: any): number {
  if (!tree || typeof tree !== 'object') {
    return 0;
  }

  return Object.values(tree)
    .flat()
    .filter((descriptor: any) => descriptor && !descriptor.labelTarget)
    .length;
}

/** How many objects the clipboard of the editor holds. */
export function copiedCount(viewer: any): number {
  const clipboard = viewer.get('clipboard', false);

  return clipboard ? treeCount(clipboard.get()) : 0;
}

/**
 * Pastes the copied elements on `point` (diagram coordinates): the
 * centre of the group goes there, or its top-left corner with
 * `corner`.
 */
export function pasteAt(viewer: any, point: Point, { corner = false } = {}): PasteOutcome {
  const copyPaste = viewer.get('copyPaste', false);

  if (!copyPaste || !copiedCount(viewer)) {
    return null;
  }

  const eventBus = viewer.get('eventBus');
  const rules = viewer.get('rules');

  // the steps of copyPaste.paste(), with the target chosen here
  const pasteEvent = eventBus.createEvent({ type: 'copyPaste.pasteElements', hints: {} });

  if (eventBus.fire(pasteEvent) === false || !pasteEvent.tree) {
    return null;
  }

  const elements: any[] = copyPaste._createElements(pasteEvent.tree);

  if (!elements.length) {
    return null;
  }

  let center = point;

  if (corner) {
    const box = getBBox(elements);

    center = { x: point.x + box.width / 2, y: point.y + box.height / 2 };
  }

  for (const target of pasteTargets(viewer, center)) {
    const verdict = canPasteOn(rules, elements, target, center);

    if (verdict) {
      const pasted: any[] = copyPaste._paste(elements, target, center, {
        ...pasteEvent.hints,
        attach: verdict.attach
      });

      // what is pasted becomes the selection, as after a creation
      viewer.get('selection').select(pasted.filter((element) => !element.hidden));

      return { pasted };
    }
  }

  return { refused: true };
}

/**
 * The report of a paste: the keys of the pasted objects as `search()`
 * gives them — the key of the host object an element is attached to,
 * otherwise the id of the new BPMN element —, notes and frames apart.
 */
export function pasteReport(pasted: any[]): PasteReport {
  const placed = new Set<ObjectKey>();
  const bare = new Set<any>();

  let notes = 0;
  let frames = 0;

  const drawn = pasted.filter((element) => !element.labelTarget && element.businessObject);

  for (const element of drawn) {
    if (isBareNote(element)) {
      bare.add(element);

      if (element.businessObject.$type === 'bpmn:Group') {
        frames++;
      } else {
        notes++;
      }
    }
  }

  for (const element of drawn) {

    // a link to a note or a frame is part of it, as in search()
    if (bare.has(element) || bare.has(element.source) || bare.has(element.target)) {
      continue;
    }

    placed.add(keyOf(element));
  }

  return { placed: [ ...placed ], notes, frames };
}

/**
 * The shapes that could receive a paste at `point`, best first: the
 * deepest shape of the displayed view under the point, its parents,
 * then the view itself.
 */
function pasteTargets(viewer: any, point: Point): any[] {
  const root = viewer.get('canvas').getRootElement();

  const depth = (element: any) => {
    let count = 0;

    for (let parent = element.parent; parent; parent = parent.parent) {
      count++;
    }

    return count;
  };

  let deepest: any = null;

  for (const element of viewer.get('elementRegistry').filter((element: any) =>
    element !== root &&
    !element.labelTarget &&
    !element.waypoints &&
    rootOf(element) === root &&
    point.x >= element.x && point.x <= element.x + element.width &&
    point.y >= element.y && point.y <= element.y + element.height)) {

    // on a tie, the shape drawn last is the one on top
    if (!deepest || depth(element) >= depth(deepest)) {
      deepest = element;
    }
  }

  const targets: any[] = [];

  for (let element = deepest; element; element = element.parent) {
    targets.push(element);
  }

  if (!targets.includes(root)) {
    targets.push(root);
  }

  return targets;
}

/** The verdict of the create tool (diagram-js `Create`) for a paste. */
function canPasteOn(
    rules: any,
    elements: any[],
    target: any,
    position: Point
): { attach: boolean } | false {

  // child elements and external labels follow their parent
  const topLevel = elements.filter((element) =>
    !element.parent &&
    !(element.labelTarget && elements.includes(element.labelTarget)));

  const single = topLevel.length === 1 && !topLevel[0].waypoints;

  if (single && rules.allowed('shape.attach', { position, shape: topLevel[0], target })) {
    return { attach: true };
  }

  const create = single
    ? rules.allowed('shape.create', { position, shape: topLevel[0], target })
    : rules.allowed('elements.create', { elements: topLevel, position, target });

  return create ? { attach: false } : false;
}
