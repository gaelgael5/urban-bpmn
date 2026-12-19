/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * bpmn-js centres the label of a task over its whole height and draws
 * the task-type icon (user, service, manual…) in the top-left corner,
 * without keeping room for it: from three lines on, in a task of the
 * default height, the first line runs under the icon. This renderer
 * draws the task as bpmn-js does, then moves the label down — just
 * enough to clear the icon — when one of its lines would touch it.
 *
 * A label that clears the icon stays exactly where bpmn-js put it; one
 * too long to fit below the icon overflows at the bottom, as a too long
 * label already does. Only the drawing changes: never the size of the
 * task, nor the model.
 */

import BaseRenderer from 'diagram-js/lib/draw/BaseRenderer';

import { iconBoxOf, labelShift, type IconBox } from './iconLabel.ts';

/** Above bpmn-js (1000), so that tasks with an icon come here first. */
const PRIORITY = 1500;

/** Font size of bpmn-js labels, when the label does not say. */
const DEFAULT_FONT_SIZE = 12;

/** Moves the label drawn in `parentGfx` down when it touches the icon. */
function clearIcon(parentGfx: SVGElement, icon: IconBox): void {
  const label = Array.from(parentGfx.children).find(
    (node) => node.tagName === 'text' && node.classList.contains('djs-label')
  ) as SVGTextElement | undefined;

  if (!label) {
    return;
  }

  const tspans = Array.from(label.querySelectorAll('tspan'));

  const lines = tspans.map((tspan) => ({
    x: Number(tspan.getAttribute('x')),
    baseline: Number(tspan.getAttribute('y'))
  }));

  const fontSize = parseFloat(label.style.fontSize) || DEFAULT_FONT_SIZE;
  const shift = labelShift(lines, fontSize, icon);

  if (shift <= 0) {
    return;
  }

  tspans.forEach((tspan, i) => {
    tspan.setAttribute('y', String(Math.round((lines[i].baseline + shift) * 100) / 100));
  });
}

class IconLabelRenderer extends BaseRenderer {

  static $inject = [ 'eventBus', 'bpmnRenderer' ];

  private _bpmnRenderer: any;

  constructor(eventBus: any, bpmnRenderer: any) {
    super(eventBus, PRIORITY);

    this._bpmnRenderer = bpmnRenderer;
  }

  canRender(element: any): boolean {
    return iconBoxOf(element) !== null;
  }

  drawShape(parentGfx: SVGElement, element: any, attrs?: any): SVGElement {
    const shape = this._bpmnRenderer.drawShape(parentGfx, element, attrs);

    clearIcon(parentGfx, iconBoxOf(element) as IconBox);

    return shape;
  }

  getShapePath(shape: any): string {
    return this._bpmnRenderer.getShapePath(shape);
  }
}

export default {
  __init__: [ 'ubIconLabelRenderer' ],
  ubIconLabelRenderer: [ 'type', IconLabelRenderer ]
};
