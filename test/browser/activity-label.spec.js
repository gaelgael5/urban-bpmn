import { describe, it, expect, afterEach } from 'vitest';

import Viewer from 'bpmn-js/lib/Viewer';

import '../../src/index.ts';

import { iconBoxOf } from '../../src/editor/activityLabel.ts';
import { saveDetached } from '../../src/export/drawing.ts';

/** The label of Gael's first capture (19/12/2026): five lines at 100 px. */
const LONG = 'Fermer le sac (colis pris selon la réponse de mise en sac)';

/** The label of the second capture: seven lines at 12 px, too many for 80 px. */
const MANUAL = 'En fonction du mode automatique ou validation humaineValidation de l\'annonce';

/** Too long for a task of 80 px, even at 9 px. */
const HUGE = Array(4).fill(LONG).join(' ');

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

/** Activities with a centred label but no task-type icon. */
const WITHOUT_ICON = [
  { type: 'task' },
  { type: 'callActivity' },
  { type: 'subProcess', expanded: false }
];

const ALL = [ ...WITH_ICON, ...WITHOUT_ICON ];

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
    id="Definitions_libelles" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_libelles" isExecutable="false">
${ flowElements }
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_libelles">
    <bpmndi:BPMNPlane id="Plane_libelles" bpmnElement="Process_libelles">
${ shapes }
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

const cleanups = [];

const cleanUp = () => cleanups.splice(0).forEach((cleanup) => cleanup());

afterEach(cleanUp);

/** A `<urban-bpmn>` element showing the XML. */
async function loaded(xml, attributes = {}) {
  const element = document.createElement('urban-bpmn');
  element.style.cssText = 'display: block; width: 1900px; height: 400px';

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
  container.style.cssText = 'width: 1900px; height: 400px';
  document.body.appendChild(container);

  const viewer = new Viewer({ container });

  cleanups.push(() => {
    viewer.destroy();
    container.remove();
  });

  await viewer.importXML(xml);

  return viewer;
}

const groupOf = (diagram, id) => diagram.get('elementRegistry').getGraphics(id);
const visualOf = (diagram, id) => groupOf(diagram, id).querySelector('.djs-visual');
const labelOf = (visual) => visual.querySelector('text.djs-label');
const fontSizeOf = (visual) => parseFloat(labelOf(visual).style.fontSize);
const titleOf = (diagram, id) => groupOf(diagram, id).querySelector(':scope > title.ub-full-label');

/** The lines of a label: where they are, and their text. */
function linesOf(visual) {
  return Array.from(labelOf(visual).querySelectorAll('tspan')).map((tspan) => ({
    x: tspan.getAttribute('x'),
    y: tspan.getAttribute('y'),
    text: tspan.textContent
  }));
}

/** The text of the label, blanks aside: lines break with or without a space. */
const shownText = (visual) => linesOf(visual).map((line) => line.text).join('').replace(/\s+/g, '');
const compact = (text) => text.replace(/\s+/g, '');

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
 * Every line of the label is inside the shape and, when there is an
 * icon, clear of it. Returns the gap between the icon and the nearest
 * line under it, in units of the drawing (Infinity without icon).
 */
function expectInsideAndClear(diagram, id, what, { icon = true } = {}) {
  const visual = visualOf(diagram, id);
  const frame = visual.querySelector('rect').getBoundingClientRect();
  const iconBox = icon ? iconRect(visual) : null;
  const lines = Array.from(labelOf(visual).querySelectorAll('tspan'));

  expect(lines.length, what).toBeGreaterThan(0);

  let gap = Infinity;

  for (const line of lines) {
    const rect = line.getBoundingClientRect();
    const where = `${ what } : « ${ line.textContent } »`;

    expect(rect.top, where).toBeGreaterThanOrEqual(frame.top);
    expect(rect.bottom, where).toBeLessThanOrEqual(frame.bottom);
    expect(rect.left, where).toBeGreaterThanOrEqual(frame.left);
    expect(rect.right, where).toBeLessThanOrEqual(frame.right);

    if (iconBox) {
      expect(intersects(rect, iconBox), where).toBe(false);

      if (rect.left < iconBox.right) {
        gap = Math.min(gap, rect.top - iconBox.bottom);
      }
    }
  }

  return gap / diagram.get('canvas').zoom();
}


describe('libellé des activités : dans le cadre, à l\'écart de l\'icône', () => {

  it('libellé qui tient : à la place que lui donne bpmn-js, au pixel', async () => {
    for (const [ name, variants ] of [ [ 'Fermer', ALL ], [ TWO_LINES, ALL ], [ LONG, WITHOUT_ICON ] ]) {
      const xml = processXml(variants, { name });
      const element = await loaded(xml);
      const diagram = element.editor.getDiagram();
      const plain = await plainViewer(xml);

      variants.forEach((variant, i) => {
        const what = `${ nameOf(variant) } : ${ name }`;

        expect(visualOf(diagram, `T${ i }`).innerHTML, what).toBe(visualOf(plain, `T${ i }`).innerHTML);
        expect(titleOf(diagram, `T${ i }`), what).toBeNull();
      });

      cleanUp();
    }
  });

  it('règle 1 — de la place sous l\'icône : le libellé descend juste assez, sans autre changement', async () => {
    const xml = processXml(WITH_ICON, { height: 100 });
    const element = await loaded(xml);
    const diagram = element.editor.getDiagram();
    const plain = await plainViewer(xml);

    WITH_ICON.forEach((variant, i) => {
      const what = nameOf(variant);
      const lines = linesOf(visualOf(diagram, `T${ i }`));
      const expected = linesOf(visualOf(plain, `T${ i }`));

      // mêmes lignes, à la même taille, toutes descendues d'autant
      expect(fontSizeOf(visualOf(diagram, `T${ i }`)), what).toBe(12);
      expect(lines.map((line) => line.text), what).toEqual(expected.map((line) => line.text));

      const shifts = lines.map((line, j) => Number(line.y) - Number(expected[j].y));

      expect(shifts[0], what).toBeGreaterThan(0);
      shifts.forEach((shift) => expect(shift, what).toBeCloseTo(shifts[0], 1));

      // juste assez : la première ligne suit l'icône de près
      const gap = expectInsideAndClear(diagram, `T${ i }`, what);

      expect(gap, what).toBeGreaterThanOrEqual(0);
      expect(gap, what).toBeLessThan(3);
    });
  });

  it('règle 2 — pas la place de descendre : les lignes à côté de l\'icône commencent après elle', async () => {
    const xml = processXml(WITH_ICON);
    const element = await loaded(xml);
    const diagram = element.editor.getDiagram();
    const plain = await plainViewer(xml);

    WITH_ICON.forEach((variant, i) => {
      const what = nameOf(variant);
      const visual = visualOf(diagram, `T${ i }`);
      const lines = linesOf(visual);
      const expected = linesOf(visualOf(plain, `T${ i }`));

      expectInsideAndClear(diagram, `T${ i }`, what);

      // il ne descend pas et ne rapetisse pas : les lignes sont aux
      // hauteurs où bpmn-js les met, la première commence après l'icône
      expect(fontSizeOf(visual), what).toBe(12);
      expect(lines.map((line) => Number(line.y)), what)
        .toEqual(expected.map((line) => expect.closeTo(Number(line.y), 2)));
      expect(Number(lines[0].x), what).toBeGreaterThan(iconBoxOf(diagram.get('elementRegistry').get(`T${ i }`)).right);
      expect(shownText(visual), what).toBe(compact(LONG));
      expect(titleOf(diagram, `T${ i }`), what).toBeNull();
    });
  });

  it('règle 3 — toujours trop long : le texte rapetisse, tout le libellé reste visible', async () => {
    const element = await loaded(processXml(ALL, { name: MANUAL }));
    const diagram = element.editor.getDiagram();

    ALL.forEach((variant, i) => {
      const what = nameOf(variant);
      const visual = visualOf(diagram, `T${ i }`);

      expectInsideAndClear(diagram, `T${ i }`, what, { icon: i < WITH_ICON.length });

      expect(fontSizeOf(visual), what).toBeLessThan(12);
      expect(fontSizeOf(visual), what).toBeGreaterThanOrEqual(9);
      expect(shownText(visual), what).toBe(compact(MANUAL));
      expect(titleOf(diagram, `T${ i }`), what).toBeNull();
    });
  });

  it('règle 4 — trop long à 9 px : coupé au bord du cadre par « … », le texte entier au survol', async () => {
    const element = await loaded(processXml(ALL, { name: HUGE }));
    const diagram = element.editor.getDiagram();

    ALL.forEach((variant, i) => {
      const what = nameOf(variant);
      const visual = visualOf(diagram, `T${ i }`);
      const lines = linesOf(visual);

      expectInsideAndClear(diagram, `T${ i }`, what, { icon: i < WITH_ICON.length });

      expect(fontSizeOf(visual), what).toBe(9);
      expect(lines[lines.length - 1].text.endsWith('…'), what).toBe(true);
      expect(compact(HUGE).startsWith(shownText(visual).replace(/…$/, '')), what).toBe(true);

      // le survol de la tâche montre le libellé entier ; diagram-js
      // trouve toujours le dessin en premier enfant du groupe
      const group = groupOf(diagram, `T${ i }`);

      expect(titleOf(diagram, `T${ i }`).textContent, what).toBe(HUGE);
      expect(group.firstElementChild.classList.contains('djs-visual'), what).toBe(true);
      expect(group.querySelectorAll('title'), what).toHaveLength(1);
    });
  });

  it('lecture seule : même rendu que l\'éditeur', async () => {
    for (const name of [ LONG, MANUAL, HUGE ]) {
      const xml = processXml(ALL, { name });
      const editing = (await loaded(xml)).editor.getDiagram();
      const readOnly = (await loaded(xml, { 'read-only': '' })).editor.getDiagram();

      ALL.forEach((variant, i) => {
        const what = `${ nameOf(variant) } : ${ name }`;

        expect(labelOf(visualOf(readOnly, `T${ i }`)).outerHTML, what)
          .toBe(labelOf(visualOf(editing, `T${ i }`)).outerHTML);
        expect(titleOf(readOnly, `T${ i }`)?.textContent, what).toBe(titleOf(editing, `T${ i }`)?.textContent);
      });

      cleanUp();
    }
  });

  it('export SVG et PNG : même rendu que l\'éditeur, texte entier au survol du SVG', async () => {
    for (const name of [ LONG, MANUAL, HUGE ]) {
      const element = await loaded(processXml(ALL, { name }));
      const diagram = element.editor.getDiagram();

      const { content } = await element.exportDiagram({ format: 'svg' });
      const svg = new DOMParser().parseFromString(content, 'image/svg+xml');

      ALL.forEach((variant, i) => {
        const what = `${ nameOf(variant) } : ${ name }`;
        const exported = svg.querySelector(`[data-element-id="T${ i }"]`);

        const visual = visualOf(diagram, `T${ i }`);

        expect(linesOf(exported), what).toEqual(linesOf(visual));
        expect(fontSizeOf(exported), what).toBe(fontSizeOf(visual));
        expect(exported.querySelector(':scope > title')?.textContent, what)
          .toBe(name === HUGE ? HUGE : undefined);
      });

      cleanUp();
    }

    // le PNG est le SVG mis en image : il part du même dessin
    const element = await loaded(processXml(ALL, { name: HUGE }));
    const png = await element.exportDiagram({ format: 'png' });

    expect(png.format).toBe('png');
  });

  it('le XML enregistré ne change pas : seul le dessin bouge', async () => {
    for (const name of [ LONG, MANUAL, HUGE ]) {
      const xml = processXml(ALL, { name });
      const element = await loaded(xml);

      expect((await element.save()).xml, name).toBe((await saveDetached(xml)).xml);

      cleanUp();
    }
  });

  it('libellé modifié ou tâche redimensionnée : le rendu est recalculé', async () => {
    const short = processXml([ { type: 'userTask' } ], { name: 'Fermer' });
    const element = await loaded(short);
    const diagram = element.editor.getDiagram();
    const modeling = diagram.get('modeling');
    const task = () => diagram.get('elementRegistry').get('T0');
    const plainLines = async (xml) => linesOf(visualOf(await plainViewer(xml), 'T0'));

    // libellé trop long : coupé, avec le texte entier au survol
    modeling.updateLabel(task(), HUGE);
    expectInsideAndClear(diagram, 'T0', 'libellé allongé');
    expect(titleOf(diagram, 'T0').textContent).toBe(HUGE);

    // libellé raccourci : à la place de bpmn-js, sans survol
    modeling.updateLabel(task(), 'Fermer');
    expect(linesOf(visualOf(diagram, 'T0'))).toEqual(await plainLines(short));
    expect(fontSizeOf(visualOf(diagram, 'T0'))).toBe(12);
    expect(titleOf(diagram, 'T0')).toBeNull();

    // tâche agrandie : le libellé centré n'atteint plus l'icône
    modeling.updateLabel(task(), LONG);
    modeling.resizeShape(task(), { x: 50, y: 50, width: 100, height: 160 });

    expect(linesOf(visualOf(diagram, 'T0'))).toEqual(await plainLines(processXml([ { type: 'userTask' } ], { height: 160 })));
  });

  it('sous-processus déplié après coup : plus de texte au survol', async () => {
    const element = await loaded(processXml([ { type: 'subProcess', expanded: false } ], { name: HUGE }));
    const diagram = element.editor.getDiagram();
    const shape = diagram.get('elementRegistry').get('T0');

    expect(titleOf(diagram, 'T0').textContent).toBe(HUGE);

    diagram.get('modeling').toggleCollapse(shape);

    expect(diagram.get('elementRegistry').get('T0').collapsed).toBe(false);
    expect(titleOf(diagram, 'T0')).toBeNull();
  });

  it('les boîtes d\'icône suivent le dessin de bpmn-js', async () => {
    const xml = processXml(ALL);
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
