import { describe, it, expect, afterEach, vi } from 'vitest';

import '../../src/index.ts';

import orderProcessXml from '../fixtures/order-process.bpmn?raw';
import bpmnIoComplexXml from '../fixtures/bpmn-io-complex.bpmn?raw';

const cleanups = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

function element(style = 'display: block; width: 1000px; height: 600px', attributes = {}) {
  const el = document.createElement('urban-bpmn');
  el.style.cssText = style;

  for (const [ name, value ] of Object.entries(attributes)) {
    el.setAttribute(name, value);
  }

  document.body.appendChild(el);
  cleanups.push(() => el.remove());

  return el;
}

/** The drawing's frame, as the component computes it (SVG export without margin). */
async function frameOf(el) {
  const { content } = await el.exportDiagram({ format: 'svg', options: { margin: 0 } });
  const [ x, y, width, height ] = new DOMParser().parseFromString(content, 'image/svg+xml')
    .documentElement.getAttribute('viewBox').split(' ').map(Number);

  return { x, y, width, height };
}

function expectCentred(el, frame) {
  const viewbox = el.editor.getDiagram().get('canvas').viewbox();

  expect(viewbox.x + viewbox.width / 2).toBeCloseTo(frame.x + frame.width / 2, 1);
  expect(viewbox.y + viewbox.height / 2).toBeCloseTo(frame.y + frame.height / 2, 1);
}

describe('fit()', () => {

  it('petit processus : centré, agrandi au plus grand zoom qui le fait tenir', async () => {
    const el = element();

    await el.loadXml(orderProcessXml);

    const frame = await frameOf(el);
    const { width, height } = el.editor.getDiagram().get('canvas').getSize();
    const expected = Math.min(1.5, Math.max(0.7, Math.min((width - 80) / frame.width, (height - 80) / frame.height)));

    const zoom = el.fit();

    expect(zoom).toBeCloseTo(expected, 6);
    expect(zoom).toBeGreaterThan(1);
    // bpmn-js rounds the displayed scale to the thousandth
    expect(el.editor.getDiagram().get('canvas').viewbox().scale).toBeCloseTo(zoom, 2);
    expectCentred(el, frame);
  });

  it('grand processus : jamais sous le zoom de lisibilité, centré', async () => {
    const el = element('display: block; width: 900px; height: 500px');

    await el.loadXml(bpmnIoComplexXml);

    const frame = await frameOf(el);

    expect(el.fit()).toBe(0.7);
    expect(el.editor.getDiagram().get('canvas').viewbox().scale).toBeCloseTo(0.7, 6);
    expectCentred(el, frame);
  });

  it('très petit processus : agrandi, mais plafonné', async () => {
    const el = element();

    await el.loadXml();

    expect(el.fit()).toBe(1.5);
  });

  it('options : bornes et marge réglables ; tout tient quand le plancher le permet', async () => {
    const el = element('display: block; width: 900px; height: 500px');

    await el.loadXml(bpmnIoComplexXml);

    const frame = await frameOf(el);
    const zoom = el.fit({ minZoom: 0.1, padding: 10 });

    expect(zoom).toBeLessThan(0.7);

    const viewbox = el.editor.getDiagram().get('canvas').viewbox();

    // tout le dessin est visible
    expect(viewbox.x).toBeLessThanOrEqual(frame.x);
    expect(viewbox.y).toBeLessThanOrEqual(frame.y);
    expect(viewbox.x + viewbox.width).toBeGreaterThanOrEqual(frame.x + frame.width);
    expect(viewbox.y + viewbox.height).toBeGreaterThanOrEqual(frame.y + frame.height);

    expect(el.fit({ maxZoom: 0.5, minZoom: 0.5 })).toBe(0.5);
  });

  it('options invalides refusées', async () => {
    const el = element();

    await el.loadXml(orderProcessXml);

    expect(() => el.fit({ minZoom: 2, maxZoom: 1 })).toThrow(RangeError);
    expect(() => el.fit({ minZoom: 0 })).toThrow(RangeError);
    expect(() => el.fit({ padding: -5 })).toThrow(RangeError);
  });

  it('élément non affiché : rien à ajuster, null ; affiché ensuite, fit() s\'applique', async () => {
    const el = element('display: none');

    await el.loadXml(orderProcessXml);

    expect(el.fit()).toBeNull();

    el.style.cssText = 'display: block; width: 1000px; height: 600px';

    expect(el.fit()).toBeGreaterThan(1);
    expect(document.createElement('urban-bpmn').fit()).toBeNull();
  });

  it('aucun effet de bord : ni événement changed, ni sélection perdue, document inchangé', async () => {
    const el = element();

    await el.loadXml(orderProcessXml);

    const diagram = el.editor.getDiagram();
    const before = (await el.save()).xml;
    const changed = vi.fn();

    diagram.get('selection').select(diagram.get('elementRegistry').get('Task_review'));
    el.addEventListener('changed', changed);

    el.fit();

    expect(changed).not.toHaveBeenCalled();
    expect(diagram.get('selection').get().map((e) => e.id)).toEqual([ 'Task_review' ]);
    expect((await el.save()).xml).toBe(before);
  });

  it('au chargement, le processus est déjà centré et lisible ; en lecture seule aussi', async () => {
    for (const el of [ element(), element(undefined, { 'read-only': '' }) ]) {
      await el.loadXml(bpmnIoComplexXml);

      expect(el.editor.getDiagram().get('canvas').viewbox().scale).toBeCloseTo(0.7, 6);
      expectCentred(el, await frameOf(el));
    }
  });
});
