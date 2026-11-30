import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { UrbanBpmnEditor, referenceOf } from '../../src/index.ts';

import orderProcessXml from '../fixtures/order-process.bpmn?raw';

function makeContainer() {
  const container = document.createElement('div');
  container.style.width = '1000px';
  container.style.height = '600px';
  document.body.appendChild(container);

  return container;
}

function elementWithKey(editor, cle) {
  return editor.getDiagram().get('elementRegistry').filter(
    (element) => !element.labelTarget &&
      referenceOf(element.businessObject)?.cle === cle
  )[0];
}

function pointer(type, x, y) {
  return new PointerEvent(type, {
    bubbles: true,
    clientX: x,
    clientY: y,
    pointerId: 1
  });
}

/** Simulates a full drag of a tool to viewport point (x, y). */
function dragTool(tool, x, y) {
  const from = tool.getBoundingClientRect();
  const startX = from.left + 5;
  const startY = from.top + 5;

  tool.dispatchEvent(pointer('pointerdown', startX, startY));
  window.dispatchEvent(pointer('pointermove', startX + 10, startY + 10));
  window.dispatchEvent(pointer('pointermove', x, y));
  window.dispatchEvent(pointer('pointerup', x, y));
}

describe('glisser-déposer un outil de l\'hôte', () => {

  let container, editor, drop;

  beforeEach(async () => {
    container = makeContainer();
    drop = vi.fn(() => ({ nom: 'Agent IA Relais', type: 'agent', genre: 'stockage-donnees' }));

    editor = new UrbanBpmnEditor({
      container,
      delegates: {
        toolbox: () => [ {
          id: 'agents',
          outils: [ { cle: 'AGT-RELAIS', libelle: 'Agent IA Relais', icone: '<svg viewBox="0 0 10 10"></svg>' } ]
        } ],
        drop
      }
    });

    await editor.load(orderProcessXml);
  });

  afterEach(() => {
    editor.destroy();
    container.remove();
  });

  it('glisser sur la surface pose l\'élément au point de relâchement', async () => {
    const tool = container.querySelector('.ub-outil');
    const svgRect = container.querySelector('.ub-canvas svg').getBoundingClientRect();

    const dropX = svgRect.left + 320;
    const dropY = svgRect.top + 240;

    dragTool(tool, dropX, dropY);

    await vi.waitFor(() => {
      if (!elementWithKey(editor, 'AGT-RELAIS')) {
        throw new Error('pas encore posé');
      }
    });

    expect(drop).toHaveBeenCalledTimes(1);
    expect(drop).toHaveBeenCalledWith('AGT-RELAIS');

    // l'élément tombe sous le pointeur (coordonnées diagramme)
    const created = elementWithKey(editor, 'AGT-RELAIS');
    const canvas = editor.getDiagram().get('canvas');
    const canvasRect = container.querySelector('.ub-canvas').getBoundingClientRect();
    const viewbox = canvas.viewbox();

    const expectedX = viewbox.x + (dropX - canvasRect.left) / viewbox.scale;
    const expectedY = viewbox.y + (dropY - canvasRect.top) / viewbox.scale;

    expect(Math.abs(created.x + created.width / 2 - expectedX)).toBeLessThan(2);
    expect(Math.abs(created.y + created.height / 2 - expectedY)).toBeLessThan(2);
  });

  it('zoom à 150 % et surface défilée : l\'élément tombe sous le pointeur', async () => {
    const canvas = editor.getDiagram().get('canvas');

    canvas.zoom(1.5);
    canvas.scroll({ dx: -120, dy: -80 });

    const tool = container.querySelector('.ub-outil');
    const svgRect = container.querySelector('.ub-canvas svg').getBoundingClientRect();

    const dropX = svgRect.left + 400;
    const dropY = svgRect.top + 300;

    dragTool(tool, dropX, dropY);

    await vi.waitFor(() => {
      if (!elementWithKey(editor, 'AGT-RELAIS')) {
        throw new Error('pas encore posé');
      }
    });

    const created = elementWithKey(editor, 'AGT-RELAIS');
    const canvasRect = container.querySelector('.ub-canvas').getBoundingClientRect();
    const viewbox = canvas.viewbox();

    const expectedX = viewbox.x + (dropX - canvasRect.left) / viewbox.scale;
    const expectedY = viewbox.y + (dropY - canvasRect.top) / viewbox.scale;

    expect(Math.abs(created.x + created.width / 2 - expectedX)).toBeLessThan(2);
    expect(Math.abs(created.y + created.height / 2 - expectedY)).toBeLessThan(2);
  });

  it('un fantôme suit le pointeur pendant le glisser', () => {
    const tool = container.querySelector('.ub-outil');
    const from = tool.getBoundingClientRect();

    tool.dispatchEvent(pointer('pointerdown', from.left + 5, from.top + 5));
    window.dispatchEvent(pointer('pointermove', from.left + 60, from.top + 60));

    const ghost = container.querySelector('.ub-outil-fantome');

    expect(ghost).toBeTruthy();
    expect(ghost.textContent).toContain('Agent IA Relais');
    expect(ghost.querySelector('svg')).toBeTruthy();
    expect(tool.classList.contains('ub-outil-glisse')).toBe(true);

    window.dispatchEvent(pointer('pointerup', from.left + 60, from.top + 60));

    expect(container.querySelector('.ub-outil-fantome')).toBeFalsy();
  });

  it('relâcher hors de la surface n\'appelle pas le délégué', () => {
    const tool = container.querySelector('.ub-outil');
    const from = tool.getBoundingClientRect();

    // relâché au-dessus de la boîte à outils, hors canevas
    dragTool(tool, from.left + 10, from.top + 80);

    expect(drop).not.toHaveBeenCalled();
    expect(elementWithKey(editor, 'AGT-RELAIS')).toBeFalsy();
  });

  it('Échap pendant le glisser annule sans appeler le délégué', () => {
    const tool = container.querySelector('.ub-outil');
    const from = tool.getBoundingClientRect();
    const svgRect = container.querySelector('.ub-canvas svg').getBoundingClientRect();

    tool.dispatchEvent(pointer('pointerdown', from.left + 5, from.top + 5));
    window.dispatchEvent(pointer('pointermove', svgRect.left + 200, svgRect.top + 200));

    expect(container.querySelector('.ub-outil-fantome')).toBeTruthy();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(container.querySelector('.ub-outil-fantome')).toBeFalsy();

    window.dispatchEvent(pointer('pointerup', svgRect.left + 200, svgRect.top + 200));

    expect(drop).not.toHaveBeenCalled();
  });

  it('un clic sans mouvement arme toujours l\'outil', async () => {
    const tool = container.querySelector('.ub-outil');
    const from = tool.getBoundingClientRect();

    tool.dispatchEvent(pointer('pointerdown', from.left + 5, from.top + 5));
    window.dispatchEvent(pointer('pointerup', from.left + 5, from.top + 5));
    tool.click();

    expect(tool.classList.contains('ub-outil-arme')).toBe(true);

    // puis un clic sur la surface pose, comme avant
    const svg = container.querySelector('.ub-canvas svg');
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 500, clientY: 300 }));

    await vi.waitFor(() => {
      if (!elementWithKey(editor, 'AGT-RELAIS')) {
        throw new Error('pas encore posé');
      }
    });

    expect(drop).toHaveBeenCalledTimes(1);
  });
});
