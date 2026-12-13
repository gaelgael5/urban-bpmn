/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Paste placed at once, the gesture of urban-archimate: Ctrl + V puts
 * what was copied centred on a point of the drawing (under the
 * pointer, or in the middle of the visible part) in one command.
 * bpmn-js would hang the copy to the pointer until a click instead.
 *
 * The target is found the way the create tool finds it while
 * hovering: the deepest shape under the point that accepts the pasted
 * elements (a lane, a pool, a sub-process…), otherwise one of its
 * parents, otherwise the displayed view itself — with the same rules.
 */

import { rootOf } from '../export/drawing.ts';

interface Point {
  x: number;
  y: number;
}

/**
 * What a paste did: the elements it created, or `refused` when no
 * shape under the point can receive them; null when nothing is copied.
 */
export type PasteOutcome = { pasted: any[] } | { refused: true } | null;

/** Pastes the copied elements centred on `point` (diagram coordinates). */
export function pasteAt(viewer: any, point: Point): PasteOutcome {
  const clipboard = viewer.get('clipboard', false);
  const copyPaste = viewer.get('copyPaste', false);

  if (!clipboard || !copyPaste || clipboard.isEmpty()) {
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

  for (const target of pasteTargets(viewer, point)) {
    const verdict = canPasteOn(rules, elements, target, point);

    if (verdict) {
      const pasted: any[] = copyPaste._paste(elements, target, point, {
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
