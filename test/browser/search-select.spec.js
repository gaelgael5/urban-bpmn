import { describe, it, expect, afterEach, vi } from 'vitest';

import '../../src/index.ts';

import orderProcessXml from '../fixtures/order-process.bpmn?raw';

const cleanups = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

async function loaded(attributes = {}) {
  const element = document.createElement('urban-bpmn');
  element.style.cssText = 'display: block; width: 1000px; height: 600px';

  for (const [ name, value ] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }

  document.body.appendChild(element);
  cleanups.push(() => element.remove());

  await element.loadXml(orderProcessXml);

  return element;
}

describe('search()', () => {

  it('renvoie le slug et le label, noms exacts puis commençant par, puis contenant', async () => {
    const element = await loaded();

    expect(element.search('commande')).toEqual([
      { slug: 'StartEvent_received', label: 'Commande reçue' },
      { slug: 'Gateway_valid', label: 'Commande valide ?' },
      { slug: 'EndEvent_shipped', label: 'Commande expédiée' },
      { slug: 'EndEvent_rejected', label: 'Commande rejetée' },
      { slug: 'Task_review', label: 'Vérifier la commande' },
      { slug: 'Task_ship', label: 'Expédier la commande' }
    ]);

    expect(element.search('Commande reçue')).toEqual([
      { slug: 'StartEvent_received', label: 'Commande reçue' }
    ]);
  });

  it('ignore la casse, les accents et les espaces superflus', async () => {
    const element = await loaded();

    expect(element.search('verifier').map((r) => r.slug)).toEqual([ 'Task_review' ]);
    expect(element.search('  EXPÉDIER   la ').map((r) => r.slug)).toEqual([ 'Task_ship' ]);
  });

  it('trouve aussi les flux nommés ; rien pour un texte vide ou sans correspondance', async () => {
    const element = await loaded();

    expect(element.search('oui')).toEqual([ { slug: 'Flow_ship', label: 'oui' } ]);
    expect(element.search('')).toEqual([]);
    expect(element.search('   ')).toEqual([]);
    expect(element.search('facture')).toEqual([]);
  });

  it('aucun changement sur le diagramme', async () => {
    const element = await loaded();
    const diagram = element.editor.getDiagram();
    const viewbox = { ...diagram.get('canvas').viewbox() };
    const before = (await element.save()).xml;
    const events = vi.fn();

    element.addEventListener('changed', events);
    element.addEventListener('selection', events);

    element.search('commande');

    expect(events).not.toHaveBeenCalled();
    expect(diagram.get('selection').get()).toEqual([]);
    expect(diagram.get('canvas').viewbox().x).toBe(viewbox.x);
    expect((await element.save()).xml).toBe(before);
  });

  it('avant tout document affiché : liste vide', () => {
    expect(document.createElement('urban-bpmn').search('commande')).toEqual([]);
  });
});

describe('select()', () => {

  it('sélectionne l\'objet du slug et émet selection comme un clic', async () => {
    const element = await loaded();
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    expect(element.select('Task_review')).toBe(true);
    expect(element.editor.getDiagram().get('selection').get().map((e) => e.id)).toEqual([ 'Task_review' ]);
    expect(selection).toHaveBeenLastCalledWith({ cle: undefined, elementId: 'Task_review', type: 'bpmn:UserTask' });
  });

  it('un slug rendu par search() se sélectionne', async () => {
    const element = await loaded();
    const [ first ] = element.search('expédier');

    expect(element.select(first.slug)).toBe(true);
    expect(element.editor.getDiagram().get('selection').get()[0].id).toBe('Task_ship');
  });

  it('slug inconnu : false, sélection inchangée ; null efface la sélection', async () => {
    const element = await loaded();
    const diagram = element.editor.getDiagram();

    element.select('Task_review');

    expect(element.select('Inconnu')).toBe(false);
    expect(diagram.get('selection').get().map((e) => e.id)).toEqual([ 'Task_review' ]);

    expect(element.select(null)).toBe(true);
    expect(diagram.get('selection').get()).toEqual([]);
  });

  it('rend visible un objet hors écran, sans changer le zoom', async () => {
    const element = await loaded();
    const canvas = element.editor.getDiagram().get('canvas');

    canvas.zoom(2);
    canvas.scroll({ dx: 3000, dy: 3000 });

    const scale = canvas.viewbox().scale;

    element.select('EndEvent_rejected');

    const viewbox = canvas.viewbox();
    const shape = element.editor.getDiagram().get('elementRegistry').get('EndEvent_rejected');

    expect(viewbox.scale).toBe(scale);
    expect(shape.x).toBeGreaterThanOrEqual(viewbox.x);
    expect(shape.y).toBeGreaterThanOrEqual(viewbox.y);
    expect(shape.x + shape.width).toBeLessThanOrEqual(viewbox.x + viewbox.width);
    expect(shape.y + shape.height).toBeLessThanOrEqual(viewbox.y + viewbox.height);
  });

  it('ne modifie pas le document', async () => {
    const element = await loaded();
    const before = (await element.save()).xml;
    const changed = vi.fn();

    element.addEventListener('changed', changed);
    element.select('Task_review');

    expect(changed).not.toHaveBeenCalled();
    expect((await element.save()).xml).toBe(before);
  });

  it('en lecture seule aussi : recherche, sélection et événement', async () => {
    const element = await loaded({ 'read-only': '' });
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    expect(element.search('vérifier')).toEqual([ { slug: 'Task_review', label: 'Vérifier la commande' } ]);
    expect(element.select('Task_review')).toBe(true);
    expect(selection).toHaveBeenLastCalledWith(expect.objectContaining({ elementId: 'Task_review' }));
    expect(element.editor.getDiagram().get('modeling', false)).toBeFalsy();
  });

  it('avant tout document affiché : false', () => {
    expect(document.createElement('urban-bpmn').select('Task_review')).toBe(false);
  });
});
