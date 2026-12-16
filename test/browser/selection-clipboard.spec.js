import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { referenceOf } from '../../src/index.ts';

import orderProcessXml from '../fixtures/order-process.bpmn?raw';
import rechercheXml from '../fixtures/recherche.bpmn?raw';

// real keyboard and mouse input (Playwright), as a user would do it

const cleanups = [];

beforeAll(async () => {
  await page.viewport(1200, 800);
});

afterEach(async () => {

  // no key may stay pressed from one test to the next
  await userEvent.keyboard('{/Shift}{/Control}');

  cleanups.splice(0).forEach((cleanup) => cleanup());
});

async function loaded(xml = orderProcessXml, attributes = {}) {
  const element = document.createElement('urban-bpmn');
  element.style.cssText = 'display: block; width: 1000px; height: 600px';

  for (const [ name, value ] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }

  document.body.appendChild(element);
  cleanups.push(() => element.remove());

  await element.loadXml(xml);

  return element;
}

function diagramOf(element) {
  return element.editor.getDiagram();
}

function shape(element, id) {
  return diagramOf(element).get('elementRegistry').get(id);
}

function selectedIds(element) {
  return diagramOf(element).get('selection').get().map((selected) => selected.id);
}

/** The shapes and links of the displayed view, labels excluded. */
function drawnElements(element) {
  const diagram = diagramOf(element);
  const root = diagram.get('canvas').getRootElement();

  return diagram.get('elementRegistry').filter((candidate) =>
    candidate !== root && !candidate.labelTarget);
}

/** A pointer position on diagram point (x, y): the drawing as target. */
function at(element, x, y) {
  const canvas = diagramOf(element).get('canvas');
  const viewbox = canvas.viewbox();

  return {
    target: canvas.getContainer(),
    coords: {
      x: (x - viewbox.x) * viewbox.scale,
      y: (y - viewbox.y) * viewbox.scale
    }
  };
}

function centerOf(element, id) {
  const { x, y, width, height } = shape(element, id);

  return { x: x + width / 2, y: y + height / 2 };
}

async function clickOn(element, id, { shift = false } = {}) {
  const { x, y } = centerOf(element, id);

  if (shift) {
    await userEvent.keyboard('{Shift>}');
  }

  await userEvent.pointer({ ...at(element, x, y), keys: '[MouseLeft]' });

  if (shift) {
    await userEvent.keyboard('{/Shift}');
  }
}

/** Drags the mouse from one diagram point to another, Shift held or not. */
async function drag(element, from, to, { shift = false } = {}) {
  if (shift) {
    await userEvent.keyboard('{Shift>}');
  }

  await userEvent.pointer([
    { ...at(element, from.x, from.y), keys: '[MouseLeft>]' },
    at(element, (from.x + to.x) / 2, (from.y + to.y) / 2),
    at(element, to.x, to.y),
    { ...at(element, to.x, to.y), keys: '[/MouseLeft]' }
  ]);

  if (shift) {
    await userEvent.keyboard('{/Shift}');
  }
}

async function moveTo(element, x, y) {
  await userEvent.pointer(at(element, x, y));
}

/** The pasted shapes: the selection after a paste, labels excluded. */
function pasted(element) {
  return diagramOf(element).get('selection').get().filter((selected) => !selected.labelTarget);
}

function banner(element) {
  return element.shadowRoot.querySelector('.ub-avertissement');
}

for (const mode of [ 'édition', 'lecture seule' ]) {

  const attributes = mode === 'lecture seule' ? { 'read-only': '' } : {};

  describe(`sélection multiple (${mode})`, () => {

    it('Maj + clic ajoute un élément à la sélection, et l\'en retire au second Maj + clic', async () => {
      const element = await loaded(orderProcessXml, attributes);

      await clickOn(element, 'Task_review');
      expect(selectedIds(element)).toEqual([ 'Task_review' ]);

      await clickOn(element, 'Task_ship', { shift: true });
      expect(selectedIds(element)).toEqual([ 'Task_review', 'Task_ship' ]);

      await clickOn(element, 'Task_review', { shift: true });
      expect(selectedIds(element)).toEqual([ 'Task_ship' ]);

      // a click without Shift starts over
      await clickOn(element, 'Gateway_valid');
      expect(selectedIds(element)).toEqual([ 'Gateway_valid' ]);
    });

    it('Maj + glisser depuis le fond trace un lasso : seuls les éléments entièrement entourés sont choisis', async () => {
      const element = await loaded(orderProcessXml, attributes);

      // Task_review (270–370), Gateway_valid (425–475) and the flow
      // between them entirely; the flow to Task_ship (475–530) in part
      await drag(element, { x: 250, y: 115 }, { x: 500, y: 235 }, { shift: true });

      expect(selectedIds(element)).toEqual(expect.arrayContaining(
        [ 'Task_review', 'Gateway_valid', 'Flow_decide' ]));
      expect(selectedIds(element)).not.toContain('Flow_ship');
      expect(selectedIds(element)).not.toContain('Task_ship');
      expect(selectedIds(element)).not.toContain('StartEvent_received');
    });

    it('Maj + glisser depuis un élément trace aussi un lasso, sans le déplacer', async () => {
      const element = await loaded(orderProcessXml, attributes);

      // from inside Task_review, backwards, around the start event
      await drag(element, { x: 280, y: 150 }, { x: 150, y: 200 }, { shift: true });

      expect(shape(element, 'Task_review')).toMatchObject({ x: 270, y: 137 });
      expect(selectedIds(element)).toEqual(expect.arrayContaining(
        [ 'StartEvent_received', 'Flow_review' ]));
      expect(selectedIds(element)).not.toContain('Task_review');
    });

    it('glisser sans Maj ne sélectionne rien', async () => {
      const element = await loaded(orderProcessXml, attributes);

      await drag(element, { x: 250, y: 115 }, { x: 560, y: 235 });

      expect(selectedIds(element)).toEqual([]);
    });
  });
}

describe('copier-coller', () => {

  it('Ctrl + C puis Ctrl + V colle la copie sous le pointeur, en une modification, et la sélectionne', async () => {
    const element = await loaded();
    const before = drawnElements(element).length;

    const copied = vi.fn();
    element.addEventListener('copy', (event) => copied(event.detail));

    await clickOn(element, 'Task_review');
    await userEvent.keyboard('{Control>}c{/Control}');

    expect(copied).toHaveBeenCalledTimes(1);
    expect(copied).toHaveBeenCalledWith({ count: 1 });
    expect(element.canPaste()).toBe(true);

    const changed = vi.fn();
    const pastes = vi.fn();
    element.addEventListener('changed', changed);
    element.addEventListener('paste', (event) => pastes(event.detail));

    await moveTo(element, 450, 420);
    await userEvent.keyboard('{Control>}v{/Control}');

    expect(drawnElements(element)).toHaveLength(before + 1);
    expect(changed).toHaveBeenCalledTimes(1);

    const [ copy ] = pasted(element);

    expect(pastes).toHaveBeenCalledTimes(1);
    expect(pastes).toHaveBeenCalledWith({ placed: [ copy.id ], notes: 0, frames: 0 });

    expect(copy.id).not.toBe('Task_review');
    expect(copy.businessObject.$type).toBe('bpmn:UserTask');
    expect(copy.businessObject.name).toBe('Vérifier la commande');
    expect(copy.parent.id).toBe('Process_order');
    expect(copy.x + copy.width / 2).toBeCloseTo(450, -1);
    expect(copy.y + copy.height / 2).toBeCloseTo(420, -1);
    expect(selectedIds(element)).toEqual([ copy.id ]);

    // the copy stays in the clipboard: a second paste, elsewhere
    await moveTo(element, 700, 420);
    await userEvent.keyboard('{Control>}v{/Control}');

    expect(drawnElements(element)).toHaveLength(before + 2);
    expect(pasted(element)[0].x + pasted(element)[0].width / 2).toBeCloseTo(700, -1);

    // Ctrl + Z undoes a paste in one step
    await userEvent.keyboard('{Control>}z{/Control}');
    await userEvent.keyboard('{Control>}z{/Control}');

    expect(drawnElements(element)).toHaveLength(before);
  });

  it('colle au milieu de la partie visible quand le pointeur n\'est pas sur le dessin', async () => {
    const element = await loaded();

    const outside = document.createElement('div');
    outside.style.cssText = 'width: 200px; height: 40px';
    document.body.appendChild(outside);
    cleanups.push(() => outside.remove());

    await clickOn(element, 'Task_ship');
    await userEvent.keyboard('{Control>}c{/Control}');

    await userEvent.pointer({ target: outside });
    await userEvent.keyboard('{Control>}v{/Control}');

    const viewbox = diagramOf(element).get('canvas').viewbox();
    const [ copy ] = pasted(element);

    expect(copy.businessObject.$type).toBe('bpmn:ServiceTask');
    expect(copy.x + copy.width / 2).toBeCloseTo(viewbox.x + viewbox.width / 2, -1);
    expect(copy.y + copy.height / 2).toBeCloseTo(viewbox.y + viewbox.height / 2, -1);
  });

  it('une sélection multiple se colle d\'un bloc, avec ses liens entre éléments copiés', async () => {
    const element = await loaded();
    const before = drawnElements(element).length;

    await clickOn(element, 'Task_review');
    await clickOn(element, 'Gateway_valid', { shift: true });
    await userEvent.keyboard('{Control>}c{/Control}');

    await moveTo(element, 450, 450);
    await userEvent.keyboard('{Control>}v{/Control}');

    const copies = pasted(element);
    const task = copies.find((copy) => copy.businessObject.$type === 'bpmn:UserTask');
    const gateway = copies.find((copy) => copy.businessObject.$type === 'bpmn:ExclusiveGateway');

    expect(task).toBeDefined();
    expect(gateway).toBeDefined();

    // only the flow between the two copied elements comes along
    const flows = copies.filter((copy) => copy.waypoints);

    expect(flows).toHaveLength(1);
    expect(flows[0].source).toBe(task);
    expect(flows[0].target).toBe(gateway);
    expect(drawnElements(element)).toHaveLength(before + 3);

    // the group keeps its layout: the gateway stays right of the task
    expect(gateway.x - task.x).toBe(
      shape(element, 'Gateway_valid').x - shape(element, 'Task_review').x);
  });

  it('un élément rattaché à un objet de l\'hôte garde sa clé, et son indicateur', async () => {
    const element = await loaded(rechercheXml);

    await clickOn(element, 'Task_payer');
    await userEvent.keyboard('{Control>}c{/Control}');

    await moveTo(element, 850, 120);
    await userEvent.keyboard('{Control>}v{/Control}');

    const [ copy ] = pasted(element);

    expect(copy.id).not.toBe('Task_payer');
    expect(referenceOf(copy.businessObject)?.cle).toBe('APP-BOUTIQUE');

    const overlays = diagramOf(element).get('overlays').get({ element: copy });
    expect(overlays.length).toBeGreaterThan(0);

    // the same object is now placed twice
    const found = await element.search('payer');
    expect(found).toEqual(expect.arrayContaining([ { cle: 'application/APP-BOUTIQUE', libelle: 'Payer la commande' } ]));
  });

  it('dans une collaboration, une tâche se colle dans la piscine sous le pointeur', async () => {
    const element = await loaded(rechercheXml);

    await clickOn(element, 'Task_verifier');
    await userEvent.keyboard('{Control>}c{/Control}');

    // over the frame (a group) which lies in the pool: the pool takes it
    await moveTo(element, 480, 230);
    await userEvent.keyboard('{Control>}v{/Control}');

    const [ copy ] = pasted(element);

    expect(copy.parent.id).toBe('Participant_vente');
    expect(copy.businessObject.$parent.id).toBe('Process_vente');
  });

  it('hors de toute piscine, rien n\'est collé et un bandeau explique pourquoi', async () => {
    const element = await loaded(rechercheXml);
    const before = drawnElements(element).length;

    await clickOn(element, 'Task_verifier');
    await userEvent.keyboard('{Control>}c{/Control}');

    const changed = vi.fn();
    element.addEventListener('changed', changed);

    const pastes = vi.fn();
    element.addEventListener('paste', (event) => pastes(event.detail));

    // between the two pools
    await moveTo(element, 600, 390);
    await userEvent.keyboard('{Control>}v{/Control}');

    expect(drawnElements(element)).toHaveLength(before);
    expect(changed).not.toHaveBeenCalled();
    expect(banner(element)?.textContent).toContain('Impossible de coller ici');
    expect(pastes).toHaveBeenCalledWith({
      placed: [],
      notes: 0,
      frames: 0,
      refusal: banner(element).querySelector('.ub-avertissement-message').textContent
    });

    // the closed pool (a black box) takes nothing either
    banner(element).querySelector('.ub-avertissement-fermer').click();

    await moveTo(element, 600, 460);
    await userEvent.keyboard('{Control>}v{/Control}');

    expect(drawnElements(element)).toHaveLength(before);
    expect(banner(element)).not.toBeNull();
  });

  it('Ctrl + X coupe : l\'élément disparaît, puis Ctrl + V le recolle sous le pointeur', async () => {
    const element = await loaded();
    const before = drawnElements(element).length;

    const copied = vi.fn();
    element.addEventListener('copy', (event) => copied(event.detail));

    await clickOn(element, 'EndEvent_rejected');
    await userEvent.keyboard('{Control>}x{/Control}');

    expect(shape(element, 'EndEvent_rejected')).toBeUndefined();
    expect(copied).toHaveBeenCalledWith({ count: 1 });

    await moveTo(element, 700, 420);
    await userEvent.keyboard('{Control>}v{/Control}');

    const [ copy ] = pasted(element);

    expect(copy.businessObject.$type).toBe('bpmn:EndEvent');
    expect(copy.businessObject.name).toBe('Commande rejetée');
    expect(drawnElements(element)).toHaveLength(before - 1);
  });

  it('Ctrl + D duplique : la copie suit le pointeur et un clic la pose, même sans croiser de bord', async () => {
    const element = await loaded();
    const before = drawnElements(element).length;

    const events = vi.fn();
    element.addEventListener('copy', events);
    element.addEventListener('paste', events);

    await clickOn(element, 'Task_ship');

    // the pointer already rests on the empty background: after Ctrl + D
    // it only moves a little there, without entering or leaving a shape
    await moveTo(element, 600, 400);
    await userEvent.keyboard('{Control>}d{/Control}');
    await moveTo(element, 610, 410);
    await userEvent.pointer({ ...at(element, 610, 410), keys: '[MouseLeft]' });

    expect(drawnElements(element)).toHaveLength(before + 1);

    const [ copy ] = pasted(element);

    expect(copy.businessObject.$type).toBe('bpmn:ServiceTask');
    expect(copy.parent.id).toBe('Process_order');

    // a duplicate does not go through the clipboard
    expect(events).not.toHaveBeenCalled();
    expect(element.canPaste()).toBe(false);
  });

  it('en lecture seule, Ctrl + C / Ctrl + V ne font rien', async () => {
    const element = await loaded(orderProcessXml, { 'read-only': '' });
    const before = drawnElements(element).length;

    await clickOn(element, 'Task_review');
    await userEvent.keyboard('{Control>}c{/Control}');
    await moveTo(element, 450, 420);
    await userEvent.keyboard('{Control>}v{/Control}');

    expect(drawnElements(element)).toHaveLength(before);
  });
});

describe('événement selection : toute la sélection', () => {

  it('donne le premier élément, la liste dans l\'ordre de la sélection et le nombre', async () => {
    const element = await loaded();
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    await clickOn(element, 'Task_review');
    await clickOn(element, 'Gateway_valid', { shift: true });

    expect(selection).toHaveBeenLastCalledWith({
      cle: undefined,
      elementId: 'Task_review',
      type: 'bpmn:UserTask',
      elements: [
        { cle: undefined, elementId: 'Task_review', type: 'bpmn:UserTask' },
        { cle: undefined, elementId: 'Gateway_valid', type: 'bpmn:ExclusiveGateway' }
      ],
      count: 2
    });
  });

  it('une étiquette compte pour son élément, une seule fois', async () => {
    const element = await loaded();
    const diagram = diagramOf(element);
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    const flow = shape(element, 'Flow_ship');

    diagram.get('selection').select([ flow.label ]);

    expect(selection).toHaveBeenLastCalledWith(expect.objectContaining({
      elementId: 'Flow_ship',
      elements: [ { cle: undefined, elementId: 'Flow_ship', type: 'bpmn:SequenceFlow' } ],
      count: 1
    }));

    diagram.get('selection').select([ flow, flow.label ]);

    expect(selection).toHaveBeenLastCalledWith(expect.objectContaining({ count: 1 }));
  });

  it('en lecture seule aussi, avec le lasso', async () => {
    const element = await loaded(orderProcessXml, { 'read-only': '' });
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    await drag(element, { x: 250, y: 115 }, { x: 500, y: 235 }, { shift: true });

    const detail = selection.mock.calls.at(-1)[0];

    expect(detail.elements.map((entry) => entry.elementId)).toEqual(
      expect.arrayContaining([ 'Task_review', 'Gateway_valid', 'Flow_decide' ]));
    expect(detail.count).toBe(detail.elements.length);
    expect(new Set(detail.elements.map((entry) => entry.elementId)).size).toBe(detail.count);
  });

  it('vidée : aucun élément', async () => {
    const element = await loaded();
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    await clickOn(element, 'Task_review');
    diagramOf(element).get('selection').select(null);

    expect(selection).toHaveBeenLastCalledWith({
      cle: undefined,
      elementId: undefined,
      type: null,
      elements: [],
      count: 0
    });
  });
});

describe('copy(), paste(position?), canPaste()', () => {

  function select(element, ...ids) {
    diagramOf(element).get('selection').select(ids.map((id) => shape(element, id)));
  }

  it('copy() retient la sélection, rend le nombre d\'objets copiés et émet copy', async () => {
    const element = await loaded();
    const copied = vi.fn();

    element.addEventListener('copy', (event) => copied(event.detail));

    expect(element.canPaste()).toBe(false);

    // the flow between two copied elements comes along
    select(element, 'Task_review', 'Gateway_valid');

    expect(element.copy()).toBe(3);
    expect(copied).toHaveBeenCalledTimes(1);
    expect(copied).toHaveBeenCalledWith({ count: 3 });
    expect(element.canPaste()).toBe(true);

    // nothing selected: 0, no event, the copy stays
    select(element);

    expect(element.copy()).toBe(0);
    expect(copied).toHaveBeenCalledTimes(1);
    expect(element.canPaste()).toBe(true);
  });

  it('paste(position) pose le coin haut gauche du groupe à la position, en une modification', async () => {
    const element = await loaded();
    const before = drawnElements(element).length;

    select(element, 'Task_review', 'Gateway_valid');
    element.copy();

    const changed = vi.fn();
    const pastes = vi.fn();
    element.addEventListener('changed', changed);
    element.addEventListener('paste', (event) => pastes(event.detail));

    const report = await element.paste({ x: 300, y: 400 });

    const copies = pasted(element);
    const task = copies.find((copy) => copy.businessObject.$type === 'bpmn:UserTask');
    const gateway = copies.find((copy) => copy.businessObject.$type === 'bpmn:ExclusiveGateway');
    const flow = copies.find((copy) => copy.waypoints);

    expect(drawnElements(element)).toHaveLength(before + 3);
    expect(changed).toHaveBeenCalledTimes(1);

    // the task is the top-left element of the group; the gateway
    // label (above the gateway) sets the top
    const label = shape(element, 'Gateway_valid').label;
    const top = Math.min(shape(element, 'Task_review').y, label.y);

    expect(task.x).toBeCloseTo(300, 0);
    expect(task.y).toBeCloseTo(400 + shape(element, 'Task_review').y - top, 0);
    expect(gateway.x - task.x).toBe(shape(element, 'Gateway_valid').x - shape(element, 'Task_review').x);

    expect(report).toEqual({ placed: expect.any(Array), notes: 0, frames: 0 });
    expect([ ...report.placed ].sort()).toEqual([ task.id, gateway.id, flow.id ].sort());
    expect(pastes).toHaveBeenCalledWith(report);

    // one undo removes the whole paste
    diagramOf(element).get('commandStack').undo();
    expect(drawnElements(element)).toHaveLength(before);
  });

  it('le compte rendu donne les clés comme search() : clé de l\'hôte, sinon nouvel identifiant ; notes et cadres à part', async () => {
    const element = await loaded(rechercheXml);

    // 5 shapes, and the 3 links between them: Flow_2, the association
    // to the note, the data association
    select(element, 'Task_verifier', 'Task_payer', 'Note_delai', 'Group_ventes', 'Data_commande_1');
    expect(element.copy()).toBe(8);

    const report = await element.paste({ x: 560, y: 60 });
    const copies = pasted(element);

    const newId = (type) => copies.find((copy) => copy.businessObject.$type === type).id;

    // attached elements give their host key; the association to the
    // note belongs to the note, as in search()
    expect([ ...report.placed ].sort()).toEqual([
      'application/APP-BOUTIQUE',
      'donnee/OBJ-COMMANDE',
      newId('bpmn:UserTask'),
      newId('bpmn:SequenceFlow'),
      newId('bpmn:DataOutputAssociation')
    ].sort());
    expect(copies.some((copy) => copy.businessObject.$type === 'bpmn:Association')).toBe(true);
    expect(report.notes).toBe(1);
    expect(report.frames).toBe(1);
  });

  it('une copie est un instantané, et survit au chargement d\'un autre processus', async () => {
    const element = await loaded();

    select(element, 'Task_review');
    element.copy();

    diagramOf(element).get('modeling').updateProperties(shape(element, 'Task_review'), { name: 'Contrôler' });

    await element.loadXml(rechercheXml);
    expect(element.canPaste()).toBe(true);

    const report = await element.paste({ x: 820, y: 60 });
    const [ copy ] = pasted(element);

    expect(report.placed).toEqual([ copy.id ]);
    expect(copy.businessObject.name).toBe('Vérifier la commande');
    expect(copy.parent.id).toBe('Participant_vente');
  });

  it('refus : rien n\'est posé, le compte rendu dit pourquoi', async () => {
    const element = await loaded(rechercheXml);
    const before = drawnElements(element).length;
    const changed = vi.fn();

    element.addEventListener('changed', changed);

    select(element, 'Task_verifier');
    element.copy();

    const report = await element.paste({ x: 560, y: 370 });

    expect(report).toEqual({ placed: [], notes: 0, frames: 0, refusal: expect.stringContaining('Impossible de coller ici') });
    expect(drawnElements(element)).toHaveLength(before);
    expect(changed).not.toHaveBeenCalled();
    expect(banner(element)).not.toBeNull();
  });

  it('rien de copié, lecture seule, élément hors de la page : null, 0 et false', async () => {
    const element = await loaded();

    expect(await element.paste()).toBeNull();
    expect(await element.paste({ x: 10, y: 10 })).toBeNull();

    const readOnly = await loaded(orderProcessXml, { 'read-only': '' });

    readOnly.editor.getDiagram().get('selection').select(
      readOnly.editor.getDiagram().get('elementRegistry').get('Task_review'));

    expect(readOnly.copy()).toBe(0);
    expect(readOnly.canPaste()).toBe(false);
    expect(await readOnly.paste()).toBeNull();

    const detached = document.createElement('urban-bpmn');

    expect(detached.copy()).toBe(0);
    expect(detached.canPaste()).toBe(false);
    expect(await detached.paste()).toBeNull();
  });

  it('une position qui n\'est pas un point { x, y } est refusée', async () => {
    const element = await loaded();

    select(element, 'Task_review');
    element.copy();

    for (const position of [ null, 'ici', { x: 10 }, { x: Number.NaN, y: 0 }, { x: 0, y: Infinity } ]) {
      await expect(element.paste(position)).rejects.toThrow(TypeError);
      await expect(element.editor.paste(position)).rejects.toThrow(TypeError);
    }
  });
});
