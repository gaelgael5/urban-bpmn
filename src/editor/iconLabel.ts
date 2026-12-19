/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Where the task-type icon sits, and how far a task label must move
 * down to clear it. Pure geometry, without any drawing: the renderer
 * (`IconLabelModule.ts`) applies it to the label bpmn-js laid out.
 */

import { getBusinessObject } from 'bpmn-js/lib/util/ModelUtil';

/** Box of a task-type icon, relative to the top-left corner of the task. */
export interface IconBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Icons drawn by bpmn-js 18 (`lib/draw/BpmnRenderer.js`): they sit at a
 * fixed place, whatever the size of the task. Measured on the drawing;
 * the test « les boîtes d'icône suivent le dessin de bpmn-js » fails if
 * an upgrade of bpmn-js moves them.
 */
const ICON_BOXES: Record<string, IconBox> = {
  'bpmn:UserTask': { left: 4.1, top: 3.9, right: 21.1, bottom: 23.5 },
  'bpmn:ServiceTask': { left: 3.6, top: 3.6, right: 23, bottom: 22 },
  'bpmn:ManualTask': { left: 4.2, top: 2.8, right: 28, bottom: 17.8 },
  'bpmn:SendTask': { left: 6, top: 5, right: 27, bottom: 19 },
  'bpmn:ReceiveTask': { left: 6.3, top: 5.6, right: 25.2, bottom: 18.2 },
  'bpmn:ScriptTask': { left: 5.5, top: 5.1, right: 18.1, bottom: 20 },
  'bpmn:BusinessRuleTask': { left: 8, top: 8, right: 28, bottom: 20 }
};

/** A receive task that instantiates the process: an envelope in a circle. */
const INSTANTIATING_RECEIVE: IconBox = { left: 4, top: 4, right: 24, bottom: 24 };

/** The icon box of a shape, or null when bpmn-js draws no task-type icon. */
export function iconBoxOf(element: any): IconBox | null {
  if (!element || element.labelTarget || element.waypoints) {
    return null;
  }

  const bo = getBusinessObject(element);

  if (!bo) {
    return null;
  }

  if (bo.$type === 'bpmn:ReceiveTask' && bo.instantiate) {
    return INSTANTIATING_RECEIVE;
  }

  return ICON_BOXES[bo.$type] || null;
}

/** A line of a label, as diagram-js lays it out: left end and baseline. */
export interface LabelLine {
  x: number;
  baseline: number;
}

/** Below its baseline, a line reaches a quarter of the font size. */
const DESCENT = 0.25;

/**
 * How far down the label must move so that none of its lines touches
 * the icon; 0 when none does. A line takes one font size above its
 * baseline — a little more than its letters, which leaves a small gap
 * under the icon. A line that starts right of the icon never touches
 * it: lines are centred, so they also end right of it.
 */
export function labelShift(lines: LabelLine[], fontSize: number, icon: IconBox): number {
  let shift = 0;

  // moving down may bring a line that was above the icon next to it:
  // measure again until nothing touches (at most once per line)
  for (let pass = 0; pass <= lines.length; pass++) {
    let needed = 0;

    for (const line of lines) {
      const top = line.baseline + shift - fontSize;
      const bottom = line.baseline + shift + fontSize * DESCENT;

      if (line.x < icon.right && top < icon.bottom && bottom > icon.top) {
        needed = Math.max(needed, icon.bottom - top);
      }
    }

    if (needed <= 0) {
      break;
    }

    shift += needed;
  }

  return shift;
}
