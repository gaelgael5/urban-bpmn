/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The drawing of a process, independent of any display: the XML is
 * imported into a bpmn-js viewer that is never attached to the page,
 * the frame is computed from the model (shape bounds, waypoints, label
 * bounds) — never by `getBBox()`, which yields 0 on an element that is
 * not rendered — and the SVG is made standalone (no interaction
 * artefacts, deterministic identifiers, an XML header).
 */

import Viewer from 'bpmn-js/lib/Viewer';
import DiOrderingModule from 'bpmn-js/lib/features/di-ordering';

import urbanModdle from '../moddle/urban.json';

import ActivityLabelModule from '../editor/ActivityLabelModule.ts';

import { applyReferenceNames } from '../references/reference.ts';

import { completeLayout, type LayoutReport } from '../layout/autoLayout.ts';

import type { ReferencedObject } from '../contract/types.ts';

import { ExportError } from './types.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Interaction artefacts of diagram-js, never part of an export. */
const ARTEFACTS = [
  '.djs-hit',
  '.djs-outline',
  '.djs-dragger',
  '.djs-resizer',
  '.djs-bendpoint',
  '.djs-segment-dragger',
  '.djs-visual-hidden'
].join(',');

/** Largest PNG side Chromium rasterizes reliably. */
const MAX_PNG_SIDE = 16384;

export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Imports a BPMN XML in a viewer that is never attached to the page,
 * drawn as the editor draws it.
 */
export async function importDetached(xml: string): Promise<any> {
  const viewer: any = new Viewer({
    additionalModules: [ ActivityLabelModule ],
    moddleExtensions: { urban: urbanModdle }
  });

  try {
    await viewer.importXML((await completeLayout(xml)).xml);
  } catch (error) {
    viewer.destroy();
    throw error;
  }

  return viewer;
}

/**
 * The XML `save()` would return for this input and these references,
 * computed without any editor (element never attached to the page).
 */
export async function saveDetached(
    xml: string,
    references: ReferencedObject[] = []
): Promise<{ xml: string; warnings: unknown[]; layout: LayoutReport }> {

  // the editor orders the diagram interchange by the model tree when it
  // saves; do the same, so that both give the same XML
  const viewer: any = new Viewer({
    additionalModules: [ DiOrderingModule ],
    moddleExtensions: { urban: urbanModdle }
  });

  try {
    const { xml: drawn, layout } = await completeLayout(xml);
    const { warnings } = await viewer.importXML(drawn);

    applyReferenceNames(viewer.get('elementRegistry'), references);

    const saved = await viewer.saveXML({ format: true });

    return { xml: saved.xml, warnings, layout };
  } finally {
    viewer.destroy();
  }
}

/** The root element (diagram or collapsed sub-process plane) an element lives in. */
export function rootOf(element: any): any {
  let current = element.labelTarget || element;

  while (current.parent) {
    current = current.parent;
  }

  return current;
}

/** Elements drawn on the main diagram (labels included, root excluded). */
export function drawnElements(viewer: any): any[] {
  const root = viewer.get('canvas').getRootElement();

  return viewer.get('elementRegistry').filter(
    (element: any) => element !== root && rootOf(element) === root
  );
}

/** The frame of the drawing, from the model, before margin; null when empty. */
export function modelFrame(elements: any[]): Frame | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  const take = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }

    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };

  for (const element of elements) {
    if (element.hidden) {
      continue;
    }

    if (element.waypoints) {
      for (const point of element.waypoints) {
        take(point.x, point.y);
      }
    } else if (element.width !== undefined) {
      take(element.x, element.y);
      take(element.x + element.width, element.y + element.height);
    }
  }

  if (minX === Infinity) {
    return null;
  }

  const x = Math.floor(minX), y = Math.floor(minY);

  return {
    x,
    y,
    width: Math.ceil(maxX) - x,
    height: Math.ceil(maxY) - y
  };
}

/**
 * The standalone SVG of the main diagram of an imported viewer.
 * Deterministic: two calls on the same document give the same string.
 */
export function drawingSvg(
    viewer: any,
    options: { margin: number; background: string }
): { svg: string; width: number; height: number } {
  const canvas = viewer.get('canvas');
  const frame = modelFrame(drawnElements(viewer));

  if (!frame) {
    return emptySvg(options);
  }

  const { margin } = options;
  const x = frame.x - margin, y = frame.y - margin;
  const width = frame.width + 2 * margin, height = frame.height + 2 * margin;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('version', '1.1');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `${ x } ${ y } ${ width } ${ height }`);

  const globalDefs = canvas._svg.querySelector(':scope > defs');

  if (globalDefs && globalDefs.childNodes.length) {
    svg.appendChild(globalDefs.cloneNode(true));
  }

  if (options.background !== 'transparent') {
    svg.appendChild(backgroundRect(x, y, width, height, options.background));
  }

  const content = canvas.getActiveLayer().cloneNode(true) as Element;

  for (const artefact of Array.from(content.querySelectorAll(ARTEFACTS))) {
    artefact.remove();
  }

  svg.appendChild(content);

  renumberIds(svg);

  return { svg: serialize(svg), width, height };
}

/** A valid SVG that says the process is empty. */
function emptySvg(options: { margin: number; background: string }): {
  svg: string; width: number; height: number;
} {
  const width = 200 + 2 * options.margin;
  const height = 40 + 2 * options.margin;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('version', '1.1');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${ width } ${ height }`);

  if (options.background !== 'transparent') {
    svg.appendChild(backgroundRect(0, 0, width, height, options.background));
  }

  const text = document.createElementNS(SVG_NS, 'text');
  text.setAttribute('x', String(width / 2));
  text.setAttribute('y', String(options.margin + 25));
  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('font-family', 'Arial, sans-serif');
  text.setAttribute('font-size', '14');
  text.setAttribute('fill', '#666666');
  text.textContent = 'Processus vide';
  svg.appendChild(text);

  return { svg: serialize(svg), width, height };
}

function backgroundRect(x: number, y: number, width: number, height: number, fill: string): Element {
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', String(x));
  rect.setAttribute('y', String(y));
  rect.setAttribute('width', String(width));
  rect.setAttribute('height', String(height));
  rect.setAttribute('fill', fill);

  return rect;
}

/**
 * bpmn-js gives every arrow marker a random identifier: renumber all
 * identifiers in document order (valid XML names), references included.
 */
function renumberIds(svg: Element): void {
  const renamed = new Map<string, string>();

  for (const element of Array.from(svg.querySelectorAll('[id]'))) {
    const id = element.getAttribute('id')!;
    const next = `ub-${ renamed.size + 1 }`;

    renamed.set(id, next);
    element.setAttribute('id', next);
  }

  if (!renamed.size) {
    return;
  }

  const rewrite = (value: string) => value.replace(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g,
    (match, id) => renamed.has(id) ? `url(#${ renamed.get(id) })` : match);

  for (const element of [ svg, ...Array.from(svg.querySelectorAll('*')) ]) {
    for (const attribute of Array.from(element.attributes)) {
      const { name, value } = attribute;

      if ((name === 'href' || name === 'xlink:href') && value.startsWith('#') &&
          renamed.has(value.slice(1))) {
        element.setAttribute(name, `#${ renamed.get(value.slice(1)) }`);
      } else if (value.includes('url(')) {
        element.setAttribute(name, rewrite(value));
      }
    }
  }
}

function serialize(svg: Element): string {
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    new XMLSerializer().serializeToString(svg);
}

/**
 * Rasterizes a standalone SVG in a canvas that is never attached to the
 * page. Pixel size = drawing size × scale, rounded. Deterministic.
 */
export async function rasterize(svg: string, width: number, height: number, scale: number): Promise<Uint8Array> {
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);

  if (pixelWidth > MAX_PNG_SIDE || pixelHeight > MAX_PNG_SIDE) {
    throw new ExportError('EXPORT_FAILED',
      `dessin trop grand pour une image PNG à cette densité (${ pixelWidth } × ${ pixelHeight } px, ` +
      `maximum ${ MAX_PNG_SIDE } px de côté) : baissez la densité`);
  }

  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

  try {
    await image.decode();
  } catch (cause) {
    throw new ExportError('EXPORT_FAILED', 'le SVG n\'a pas pu être rastérisé', undefined, cause);
  }

  let blob: Blob | null;

  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(pixelWidth, pixelHeight);
    canvas.getContext('2d')!.drawImage(image, 0, 0, pixelWidth, pixelHeight);
    blob = await canvas.convertToBlob({ type: 'image/png' });
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    canvas.getContext('2d')!.drawImage(image, 0, 0, pixelWidth, pixelHeight);
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  if (!blob) {
    throw new ExportError('EXPORT_FAILED', 'le navigateur n\'a pas produit d\'image PNG');
  }

  return new Uint8Array(await blob.arrayBuffer());
}

/** Export category of a business object, or null for what is not counted. */
export function categoryOf(bo: any): string | null {
  if (!bo || typeof bo.$instanceOf !== 'function') {
    return null;
  }

  const is = (type: string) => bo.$instanceOf(type);

  if (is('bpmn:Activity')) {
    return 'task';
  }

  if (is('bpmn:Gateway')) {
    return 'gateway';
  }

  if (is('bpmn:Event')) {
    return 'event';
  }

  if (is('bpmn:SequenceFlow')) {
    return 'flow';
  }

  if (is('bpmn:MessageFlow')) {
    return 'message';
  }

  if (is('bpmn:Participant')) {
    return 'participant';
  }

  if (is('bpmn:Lane')) {
    return 'lane';
  }

  if (is('bpmn:DataObjectReference') || is('bpmn:DataStoreReference')) {
    return 'data';
  }

  if (is('bpmn:TextAnnotation') || is('bpmn:Group')) {
    return 'annotation';
  }

  if (is('bpmn:Association') || is('bpmn:DataAssociation')) {
    return 'association';
  }

  return null;
}

/** Counts of model elements (labels and roots excluded), per category. */
export function countByCategory(elements: any[]): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const element of elements) {
    if (element.labelTarget || element.type === 'label' || !element.parent) {
      continue;
    }

    const category = categoryOf(element.businessObject);

    if (category) {
      counts[category] = (counts[category] || 0) + 1;
    }
  }

  return counts;
}
