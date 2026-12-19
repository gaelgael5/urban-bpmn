/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Draws activities as bpmn-js does, then lays their label out again
 * when bpmn-js's layout runs into the task-type icon or past the
 * border (rules in `activityLabel.ts`). A label cut with « … » shows
 * its whole text on hover, through an SVG `<title>`.
 *
 * Only the drawing changes: never the size of the shape, nor the
 * model. A label that fits is left exactly as bpmn-js drew it.
 */

import BaseRenderer from 'diagram-js/lib/draw/BaseRenderer';
import Text from 'diagram-js/lib/util/Text';

import { getBusinessObject, is } from 'bpmn-js/lib/util/ModelUtil';
import { isExpanded } from 'bpmn-js/lib/util/DiUtil';

import { iconBoxOf, layoutLabel, type LabelStyle, type Measure } from './activityLabel.ts';

/** Above bpmn-js (1000), so that activities come here first. */
const PRIORITY = 1500;

/** Marks the `<title>` that carries the whole text of a cut label. */
const FULL_LABEL = 'ub-full-label';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** bpmn-js centres the label of these, over the whole shape. */
function hasCentredLabel(element: any): boolean {
  const bo = getBusinessObject(element);

  return is(bo, 'bpmn:Task') ||
    is(bo, 'bpmn:CallActivity') ||
    (is(bo, 'bpmn:SubProcess') && !isExpanded(element));
}

/** Measures as diagram-js does when it lays a label out. */
function measureOf(style: Record<string, any>): Measure {
  const text = new Text({ style });

  return {
    firstLine(segment, width, fontSize) {
      const { element } = text.layoutText(segment, { box: { width, height: 0 }, padding: 0, style: { fontSize } });

      return element.firstChild?.textContent ?? '';
    },

    width(line, fontSize) {
      return text.getDimensions(line, {
        box: { width: Number.MAX_SAFE_INTEGER, height: 0 },
        padding: 0,
        style: { fontSize }
      }).width;
    }
  };
}

const rounded = (value: number) => String(Math.round(value * 100) / 100);

/** The group of the element, which also holds its hit area; null in a preview. */
function elementGroup(parentGfx: SVGElement): Element | null {
  const group = parentGfx.parentNode as Element | null;

  return group && group.classList && group.classList.contains('djs-element') ? group : null;
}

function relayout(parentGfx: SVGElement, element: any, style: LabelStyle, measure: Measure): void {
  const group = elementGroup(parentGfx);

  // the title of an earlier drawing: the label may now fit, or the
  // element no longer have a centred label (sub-process expanded)
  Array.from(group ? group.children : [])
    .filter((node) => node.tagName === 'title' && node.classList.contains(FULL_LABEL))
    .forEach((node) => node.remove());

  if (!hasCentredLabel(element)) {
    return;
  }

  const label = Array.from(parentGfx.children).find(
    (node) => node.tagName === 'text' && node.classList.contains('djs-label')
  ) as SVGTextElement | undefined;

  const name: string | undefined = getBusinessObject(element).name;
  const layout = label && layoutLabel(name, element, iconBoxOf(element), style, measure);

  if (!label || !layout) {
    return;
  }

  label.style.fontSize = `${ layout.fontSize }px`;

  label.replaceChildren(...layout.lines.map((line) => {
    const tspan = document.createElementNS(SVG_NS, 'tspan');

    tspan.setAttribute('x', rounded(line.x));
    tspan.setAttribute('y', rounded(line.baseline));
    tspan.textContent = line.text;

    return tspan;
  }));

  if (layout.truncated && group) {
    const title = document.createElementNS(SVG_NS, 'title');

    title.classList.add(FULL_LABEL);
    title.textContent = name as string;

    // after the visual: diagram-js finds the visual as the first child
    group.appendChild(title);
  }
}

class ActivityLabelRenderer extends BaseRenderer {

  static $inject = [ 'eventBus', 'bpmnRenderer', 'textRenderer' ];

  private _bpmnRenderer: any;
  private _style: LabelStyle;
  private _measure: Measure;

  constructor(eventBus: any, bpmnRenderer: any, textRenderer: any) {
    super(eventBus, PRIORITY);

    const style = textRenderer.getDefaultStyle();

    this._bpmnRenderer = bpmnRenderer;
    this._measure = measureOf(style);
    this._style = {
      fontSize: parseInt(style.fontSize, 10) || 12,
      lineHeight: Number(style.lineHeight) || 1.2
    };
  }

  /** Every activity: even an expanded sub-process may carry an old title. */
  canRender(element: any): boolean {
    return !element.labelTarget && !element.waypoints && is(element, 'bpmn:Activity');
  }

  drawShape(parentGfx: SVGElement, element: any, attrs?: any): SVGElement {
    const shape = this._bpmnRenderer.drawShape(parentGfx, element, attrs);

    relayout(parentGfx, element, this._style, this._measure);

    return shape;
  }

  getShapePath(shape: any): string {
    return this._bpmnRenderer.getShapePath(shape);
  }
}

export default {
  __init__: [ 'ubActivityLabelRenderer' ],
  ubActivityLabelRenderer: [ 'type', ActivityLabelRenderer ]
};
