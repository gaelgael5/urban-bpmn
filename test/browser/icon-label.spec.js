import { describe, it, expect, afterEach } from 'vitest';

import Viewer from 'bpmn-js/lib/Viewer';

import '../../src/index.ts';

import { iconBoxOf } from '../../src/editor/iconLabel.ts';
import { saveDetached } from '../../src/export/drawing.ts';

/** The label of Gael's capture (19/12/2026). */
const LONG = 'Fermer le sac (colis pris selon la réponse de mise en sac)';

/** Two lines in a task of 100 px: they stay clear of the icon. */
const TWO_LINES = 'Fermer le sac du relais';

/** The seven task types with an icon, and the instantiating receive task. */
const WITH_ICON = [
  { type: 'userTask' },
  { type: 'serviceTask' },
  { type: 'manualTask' },
  { type: 'sendTask' },
  { type: 'receiveTask' },
  { type: 'receiveTask', attrs: ' instantiate="true"', label: 'réception instanciante' },
  { type: 'scriptTask' },
  { type: 'businessRuleTask' }
];

/** Activities without a task-type icon. */
const WITHOUT_ICON = [
  { type: 'task' },
  { type: 'callActivity' },
  { type: 'subProcess', expanded: false }
];

const nameOf = (variant) => variant.label || variant.type;

/** A process with one activity per variant, side by side. */
function processXml(variants, { name = LONG, width = 100, height = 80 } = {}) {
  const flowElements = variants.map((variant, i) =>
    `<bpmn:${ variant.type } id="T${ i }" name="${ name }"${ variant.attrs || '' }/>`).join('\n');

  const shapes = variants.map((variant, i) =>
    `<bpmndi:BPMNShape id="T${ i }_di" bpmnElement="T${ i }"${ variant.expanded === false ? ' isExpanded="false"' : '' }>
      <dc:Bounds x="${ 50 + i * 160 }" y="50" width="${ width }" height="${ height }"/>
    </bpmndi:BPMNShape>`).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    id="Definitions_icones" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_icones" isExecutable="false">
${ flowElements }
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_icones">
    <bpmndi:BPMNPlane id="Plane_icones" bpmnElement="Process_icones">
${ shapes }
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

const cleanups = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

/** A `<urban-bpmn>` element showing the XML. */
async function loaded(xml, attributes = {}) {
  const element = document.createElement('urban-bpmn');
  element.style.cssText = 'display: block; width: 1400px; height: 400px';

  for (const [ name, value ] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }

  document.body.appendChild(element);
  cleanups.push(() => element.remove());

  await element.loadXml(xml);

  return element;
}

/** bpmn-js alone, without urban-bpmn: the drawing to compare with. */
async function plainViewer(xml) {
  const container = document.createElement('div');
  container.style.cssText = 'width: 1400px; height: 400px';
  document.body.appendChild(container);

  const viewer = new Viewer({ container });

  cleanups.push(() => {
    viewer.destroy();
    container.remove();
  });

  await viewer.importXML(xml);

  return viewer;
}

const visualOf = (diagram, id) =>
  diagram.get('elementRegistry').getGraphics(id).querySelector('.djs-visual');

/** The lines of a label: where diagram-js placed each one, and its text. */
function linesOf(visual) {
  return Array.from(visual.querySelectorAll('text.djs-label tspan')).map((tspan) => ({
    x: tspan.getAttribute('x'),
    y: tspan.getAttribute('y'),
    text: tspan.textContent
  }));
}

/** Screen box of the icon: every part of the drawing but the border and the label. */
function iconRect(visual) {
  const parts = Array.from(visual.children).filter((node) => ![ 'rect', 'text' ].includes(node.tagName));

  expect(parts.length).toBeGreaterThan(0);

  const rects = parts.map((node) => node.getBoundingClientRect());

  return {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom))
  };
}

const intersects = (a, b) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Every line of the label is clear of the icon; returns the gap between
 * the icon and the nearest line beside it, in units of the drawing.
 */
function expectClearOfIcon(diagram, id, what) {
  const visual = visualOf(diagram, id);
  const icon = iconRect(visual);
  const lines = Array.from(visual.querySelectorAll('text.djs-label tspan'));

  expect(lines.length, what).toBeGreaterThan(2);

  let gap = Infinity;

  for (const line of lines) {
    const rect = line.getBoundingClientRect();

    expect(intersects(rect, icon), `${ what } : « ${ line.textContent } »`).toBe(false);

    if (rect.left < icon.right) {
      gap = Math.min(gap, rect.top - icon.bottom);
    }
  }

  return gap / diagram.get('canvas').zoom();
}


describe('tâches à icône : le libellé ne passe pas sous l\'icône', () => {

  it('libellé de plusieurs lignes : aucune ligne ne recouvre l\'icône, et il descend juste assez', async () => {
    for (const width of [ 100, 120 ]) {
      const element = await loaded(processXml(WITH_ICON, { width }));
      const diagram = element.editor.getDiagram();

      WITH_ICON.forEach((variant, i) => {
        const gap = expectClearOfIcon(diagram, `T${ i }`, `${ nameOf(variant) }, ${ width } px`);

        // juste assez : la ligne qui longe l'icône la suit de près
        expect(gap, nameOf(variant)).toBeGreaterThanOrEqual(0);
        expect(gap, nameOf(variant)).toBeLessThan(3);
      });

      cleanups.splice(0).forEach((cleanup) => cleanup());
    }
  });

  it('libellé qui n\'atteint pas l\'icône : à la place que lui donne bpmn-js, au pixel', async () => {
    for (const name of [ 'Fermer', TWO_LINES ]) {
      const xml = processXml(WITH_ICON, { name });
      const element = await loaded(xml);
      const plain = await plainViewer(xml);

      WITH_ICON.forEach((variant, i) => {
        const expected = linesOf(visualOf(plain, `T${ i }`));

        expect(expected.length, `${ nameOf(variant) } : ${ name }`).toBe(name === 'Fermer' ? 1 : 2);
        expect(linesOf(visualOf(element.editor.getDiagram(), `T${ i }`)), nameOf(variant)).toEqual(expected);
      });

      cleanups.splice(0).forEach((cleanup) => cleanup());
    }
  });

  it('tâche sans icône : dessinée exactement comme par bpmn-js', async () => {
    const xml = processXml(WITHOUT_ICON);
    const element = await loaded(xml);
    const plain = await plainViewer(xml);

    WITHOUT_ICON.forEach((variant, i) => {
      const expected = visualOf(plain, `T${ i }`).innerHTML;

      expect(linesOf(visualOf(plain, `T${ i }`)).length, variant.type).toBeGreaterThan(2);
      expect(visualOf(element.editor.getDiagram(), `T${ i }`).innerHTML, variant.type).toBe(expected);
    });
  });

  it('lecture seule : même rendu que l\'éditeur', async () => {
    const xml = processXml(WITH_ICON);
    const editing = await loaded(xml);
    const readOnly = await loaded(xml, { 'read-only': '' });

    WITH_ICON.forEach((variant, i) => {
      const diagram = readOnly.editor.getDiagram();

      expect(linesOf(visualOf(diagram, `T${ i }`)), nameOf(variant))
        .toEqual(linesOf(visualOf(editing.editor.getDiagram(), `T${ i }`)));
      expectClearOfIcon(diagram, `T${ i }`, `${ nameOf(variant) }, lecture seule`);
    });
  });

  it('export SVG et PNG : même rendu que l\'éditeur', async () => {
    const element = await loaded(processXml(WITH_ICON));
    const diagram = element.editor.getDiagram();

    const { content } = await element.exportDiagram({ format: 'svg' });
    const svg = new DOMParser().parseFromString(content, 'image/svg+xml');

    WITH_ICON.forEach((variant, i) => {
      const exported = svg.querySelector(`[data-element-id="T${ i }"] > .djs-visual`);

      expect(linesOf(exported), nameOf(variant)).toEqual(linesOf(visualOf(diagram, `T${ i }`)));
    });

    // le PNG est le SVG mis en image : il part du même dessin
    const png = await element.exportDiagram({ format: 'png' });

    expect(png.format).toBe('png');
  });

  it('le XML enregistré ne change pas : seul le dessin bouge', async () => {
    const xml = processXml([ ...WITH_ICON, ...WITHOUT_ICON ]);
    const element = await loaded(xml);

    expect((await element.save()).xml).toBe((await saveDetached(xml)).xml);
  });

  it('libellé modifié ou tâche redimensionnée : le rendu est recalculé', async () => {
    const short = processXml([ { type: 'userTask' } ], { name: 'Fermer' });
    const element = await loaded(short);
    const diagram = element.editor.getDiagram();
    const modeling = diagram.get('modeling');
    const task = () => diagram.get('elementRegistry').get('T0');

    // libellé allongé : il descend sous l'icône
    modeling.updateLabel(task(), LONG);
    expectClearOfIcon(diagram, 'T0', 'libellé allongé');

    // libellé raccourci : il revient à la place de bpmn-js
    modeling.updateLabel(task(), 'Fermer');
    expect(linesOf(visualOf(diagram, 'T0'))).toEqual(linesOf(visualOf(await plainViewer(short), 'T0')));

    // tâche agrandie : le libellé centré n'atteint plus l'icône
    modeling.updateLabel(task(), LONG);
    modeling.resizeShape(task(), { x: 50, y: 50, width: 100, height: 160 });

    const tall = processXml([ { type: 'userTask' } ], { height: 160 });

    expect(linesOf(visualOf(diagram, 'T0'))).toEqual(linesOf(visualOf(await plainViewer(tall), 'T0')));
  });

  it('les boîtes d\'icône suivent le dessin de bpmn-js', async () => {
    const xml = processXml([ ...WITH_ICON, ...WITHOUT_ICON ]);
    const plain = await plainViewer(xml);
    const registry = plain.get('elementRegistry');

    // à l'échelle 1, un pixel d'écran vaut une unité du dessin
    expect(plain.get('canvas').zoom()).toBe(1);

    WITH_ICON.forEach((variant, i) => {
      const visual = visualOf(plain, `T${ i }`);
      const origin = visual.querySelector('rect').getBoundingClientRect();
      const icon = iconRect(visual);
      const box = iconBoxOf(registry.get(`T${ i }`));

      const measured = {
        left: icon.left - origin.left,
        top: icon.top - origin.top,
        right: icon.right - origin.left,
        bottom: icon.bottom - origin.top
      };

      for (const side of [ 'left', 'top', 'right', 'bottom' ]) {
        expect(box[side], `${ nameOf(variant) }, ${ side }`).toBeCloseTo(measured[side], 0);
      }
    });

    WITHOUT_ICON.forEach((variant, i) => {
      expect(iconBoxOf(registry.get(`T${ WITH_ICON.length + i }`)), variant.type).toBeNull();
    });
  });
});
