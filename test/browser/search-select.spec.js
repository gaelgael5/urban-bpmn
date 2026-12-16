import { describe, it, expect, afterEach, vi } from 'vitest';

import { UrbanBpmnEditor } from '../../src/index.ts';

import orderProcessXml from '../fixtures/order-process.bpmn?raw';
import rechercheXml from '../fixtures/recherche.bpmn?raw';

const cleanups = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

async function loaded(xml = rechercheXml, { attributes = {}, delegates } = {}) {
  const element = document.createElement('urban-bpmn');
  element.style.cssText = 'display: block; width: 1000px; height: 600px';

  for (const [ name, value ] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }

  if (delegates) {
    element.delegates = delegates;
  }

  document.body.appendChild(element);
  cleanups.push(() => element.remove());

  await element.loadXml(xml);

  return element;
}

function diagramOf(element) {
  return element.editor.getDiagram();
}

function selectedIds(element) {
  return diagramOf(element).get('selection').get().map((shape) => shape.id);
}

/** Every object placed in recherche.bpmn, in alphabetical order of the label. */
const ALL = [
  { cle: 'Sub_archiver', libelle: 'Archiver' },
  { cle: 'application/APP-PAIEMENT', libelle: 'Banque' },
  { cle: 'application/APP-GED', libelle: 'Classer le dossier' },
  { cle: 'donnee/OBJ-COMMANDE', libelle: 'Commande' },
  { cle: 'Start_recue', libelle: 'Commande reçue' },
  { cle: 'Data_ecrit', libelle: 'Data_ecrit' },
  { cle: 'Message_paiement', libelle: 'Demande de paiement' },
  { cle: 'End_fin', libelle: 'End_fin' },
  { cle: 'Flow_1', libelle: 'Flow_1' },
  { cle: 'Flow_3', libelle: 'Flow_3' },
  { cle: 'Flow_4', libelle: 'Flow_4' },
  { cle: 'application/APP-BOUTIQUE', libelle: 'Payer la commande' },
  { cle: 'Flow_2', libelle: 'valide' },
  { cle: 'processus/PROC-VENTE', libelle: 'Vente en ligne' },
  { cle: 'Task_verifier', libelle: 'Vérifier la commande' }
];

/** What search('commande') returns without delegate. */
const COMMANDE = [
  { cle: 'donnee/OBJ-COMMANDE', libelle: 'Commande' },
  { cle: 'Start_recue', libelle: 'Commande reçue' },
  { cle: 'application/APP-BOUTIQUE', libelle: 'Payer la commande' },
  { cle: 'Task_verifier', libelle: 'Vérifier la commande' }
];

describe('search() sans délégué', () => {

  it('rend { cle, libelle } : libellés qui commencent par le texte, puis les autres, par ordre alphabétique', async () => {
    expect(await (await loaded()).search('commande')).toEqual(COMMANDE);

    expect(await (await loaded(orderProcessXml)).search('commande')).toEqual([
      { cle: 'EndEvent_shipped', libelle: 'Commande expédiée' },
      { cle: 'StartEvent_received', libelle: 'Commande reçue' },
      { cle: 'EndEvent_rejected', libelle: 'Commande rejetée' },
      { cle: 'Gateway_valid', libelle: 'Commande valide ?' },
      { cle: 'Task_ship', libelle: 'Expédier la commande' },
      { cle: 'Task_review', libelle: 'Vérifier la commande' }
    ]);
  });

  it('clé de l\'objet de l\'hôte pour un élément rattaché, identifiant sinon ; un objet placé plusieurs fois est rendu une fois', async () => {
    const element = await loaded();

    // APP-BOUTIQUE is placed on the main diagram and in the sub-process
    expect(await element.search('payer')).toEqual([ { cle: 'application/APP-BOUTIQUE', libelle: 'Payer la commande' } ]);
    expect(await element.search('commande reçue')).toEqual([ { cle: 'Start_recue', libelle: 'Commande reçue' } ]);
  });

  it('texte vide : tous les objets placés, sur toutes les vues ; libellé = clé sans nom ; ni notes ni cadres', async () => {
    const element = await loaded();

    expect(await element.search('')).toEqual(ALL);
    expect(await element.search('   ')).toEqual(ALL);
    expect(await element.search('flow_')).toEqual([
      { cle: 'Flow_1', libelle: 'Flow_1' },
      { cle: 'Flow_3', libelle: 'Flow_3' },
      { cle: 'Flow_4', libelle: 'Flow_4' }
    ]);

    // the note and the frame mention « commande », the association leads to the note
    expect(await element.search('48 h')).toEqual([]);
    expect(await element.search('cadre')).toEqual([]);
    expect(await element.search('association')).toEqual([]);
  });

  it('ignore la casse, les accents et les espaces répétés', async () => {
    const element = await loaded();

    expect(await element.search('VERIFIER')).toEqual([ { cle: 'Task_verifier', libelle: 'Vérifier la commande' } ]);
    expect((await element.search('  commande   REÇUE ')).map((m) => m.cle)).toEqual([ 'Start_recue' ]);
    expect(await element.search('facture')).toEqual([]);
  });

  it('suit l\'état vivant : élément renommé, élément posé dans la session', async () => {
    const element = await loaded();
    const diagram = diagramOf(element);
    const modeling = diagram.get('modeling');
    const registry = diagram.get('elementRegistry');

    modeling.updateLabel(registry.get('Task_verifier'), 'Contrôler la commande');

    const task = modeling.createShape(
      { type: 'bpmn:Task' },
      { x: 800, y: 180 },
      registry.get('Participant_vente')
    );

    modeling.updateLabel(task, 'Emballer le colis');

    expect(await element.search('contrôler')).toEqual([ { cle: 'Task_verifier', libelle: 'Contrôler la commande' } ]);
    expect(await element.search('emballer')).toEqual([ { cle: task.id, libelle: 'Emballer le colis' } ]);
  });

  it('un texte qui n\'est pas une chaîne fait rejeter la promesse avec une TypeError', async () => {
    const element = await loaded();

    for (const texte of [ undefined, null, 42, [ 'commande' ] ]) {
      await expect(element.search(texte)).rejects.toBeInstanceOf(TypeError);
      await expect(element.editor.search(texte)).rejects.toBeInstanceOf(TypeError);
    }

    await expect(document.createElement('urban-bpmn').search(42)).rejects.toBeInstanceOf(TypeError);
  });

  it('aucun processus affiché : liste vide', async () => {
    expect(await document.createElement('urban-bpmn').search('commande')).toEqual([]);

    const container = document.createElement('div');
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    const editor = new UrbanBpmnEditor({ container });
    cleanups.push(() => editor.destroy());

    expect(await editor.search('')).toEqual([]);
  });

  it('lecture seule : rien ne change sur le diagramme, aucun événement', async () => {
    const element = await loaded();
    const diagram = diagramOf(element);

    await element.select('Task_verifier');

    const viewbox = { ...diagram.get('canvas').viewbox() };
    const before = (await element.save()).xml;
    const events = vi.fn();

    element.addEventListener('changed', events);
    element.addEventListener('selection', events);

    await element.search('commande');
    await element.search('');

    expect(events).not.toHaveBeenCalled();
    expect(selectedIds(element)).toEqual([ 'Task_verifier' ]);
    expect(diagram.get('canvas').viewbox()).toEqual(viewbox);
    expect((await element.save()).xml).toBe(before);
  });
});

describe('délégué search', () => {

  it('appelé une fois avec le texte et tous les objets placés : trouvés d\'abord, dans l\'ordre par défaut, puis les autres par ordre alphabétique', async () => {
    const search = vi.fn(() => []);
    const element = await loaded(rechercheXml, { delegates: { search } });

    expect(await element.search('commande')).toEqual([]);
    expect(search).toHaveBeenCalledTimes(1);

    const [ texte, candidats ] = search.mock.calls[0];
    const found = COMMANDE.map((match) => match.cle);

    expect(texte).toBe('commande');
    expect(candidats.map((c) => [ c.cle, c.libelle, c.trouve ])).toEqual([
      ...COMMANDE.map((m) => [ m.cle, m.libelle, true ]),
      ...ALL.filter((m) => !found.includes(m.cle)).map((m) => [ m.cle, m.libelle, false ])
    ]);

    // the found candidates give the default result back
    element.delegates = {};

    expect(candidats.filter((c) => c.trouve).map(({ cle, libelle }) => ({ cle, libelle })))
      .toEqual(await element.search('commande'));
  });

  it('texte vide : tous les candidats ont trouve: true', async () => {
    const search = vi.fn(() => []);
    const element = await loaded(rechercheXml, { delegates: { search } });

    await element.search('');

    const candidats = search.mock.calls[0][1];

    expect(candidats.map(({ cle, libelle }) => ({ cle, libelle }))).toEqual(ALL);
    expect(candidats.every((c) => c.trouve === true)).toBe(true);
  });

  it('chaque candidat porte les données vivantes de l\'objet ; une relation porte source et cible', async () => {
    const search = vi.fn(() => []);
    const element = await loaded(rechercheXml, { delegates: { search } });
    const diagram = diagramOf(element);
    const modeling = diagram.get('modeling');
    const registry = diagram.get('elementRegistry');

    modeling.updateLabel(registry.get('Start_recue'), 'Commande passée');

    const drawn = modeling.connect(registry.get('Task_verifier'), registry.get('End_fin'));

    await element.search('');

    const objet = (cle) => search.mock.calls[0][1].find((c) => c.cle === cle).objet;

    expect(objet('application/APP-BOUTIQUE')).toEqual({ cle: 'application/APP-BOUTIQUE', type: 'application', nom: 'Payer la commande' });
    expect(objet('Start_recue')).toEqual({ cle: 'Start_recue', type: 'bpmn:StartEvent', nom: 'Commande passée' });
    expect(objet('End_fin')).toEqual({ cle: 'End_fin', type: 'bpmn:EndEvent' });
    expect(objet('Task_verifier')).toEqual({
      cle: 'Task_verifier',
      type: 'bpmn:UserTask',
      nom: 'Vérifier la commande',
      documentation: 'Contrôle du stock et de l\'adresse'
    });

    // relations: their ends by key — host key for an attached element
    expect(objet('Message_paiement')).toEqual({
      cle: 'Message_paiement',
      type: 'bpmn:MessageFlow',
      nom: 'Demande de paiement',
      source: 'application/APP-BOUTIQUE',
      cible: 'application/APP-PAIEMENT'
    });
    expect(objet('Data_ecrit')).toMatchObject({ source: 'application/APP-BOUTIQUE', cible: 'donnee/OBJ-COMMANDE' });
    expect(objet(drawn.id)).toEqual({
      cle: drawn.id,
      type: 'bpmn:SequenceFlow',
      source: 'Task_verifier',
      cible: 'End_fin'
    });
  });

  it('l\'exemple côté hôte : filtrer sur les objets reliés', async () => {
    const element = await loaded(rechercheXml, {
      delegates: {
        search(texte, candidats) {
          const parCle = new Map(candidats.map((c) => [ c.cle, c.objet ]));
          const banque = (cle) => parCle.get(cle)?.type === 'application' && cle === 'application/APP-PAIEMENT';
          const relieABanque = (cle) => candidats.some(({ objet: r }) =>
            r.source && r.cible &&
            ((r.source === cle && banque(r.cible)) || (r.cible === cle && banque(r.source))));

          return candidats.filter((c) => c.trouve && relieABanque(c.cle)).map((c) => c.cle);
        }
      }
    });

    expect(await element.search('commande')).toEqual([ { cle: 'application/APP-BOUTIQUE', libelle: 'Payer la commande' } ]);
  });

  it('l\'ordre rendu par le délégué est respecté ; une réponse asynchrone est attendue', async () => {
    const element = await loaded(rechercheXml, {
      delegates: { search: () => [ 'Task_verifier', 'donnee/OBJ-COMMANDE', 'Flow_2' ] }
    });

    const expected = [
      { cle: 'Task_verifier', libelle: 'Vérifier la commande' },
      { cle: 'donnee/OBJ-COMMANDE', libelle: 'Commande' },
      { cle: 'Flow_2', libelle: 'valide' }
    ];

    expect(await element.search('zzz')).toEqual(expected);

    element.delegates = { search: async () => [ 'Task_verifier', 'donnee/OBJ-COMMANDE', 'Flow_2' ] };

    expect(await element.search('zzz')).toEqual(expected);
  });

  it('clés inconnues et doublons ignorés : la première place compte', async () => {
    const element = await loaded(rechercheXml, {
      delegates: {

        // Note_delai: a note left out; Task_payer: id of an element attached to APP-BOUTIQUE
        search: () => [ 'INCONNUE', 'Flow_2', 'Note_delai', 'Task_payer', 'donnee/OBJ-COMMANDE', 'Flow_2', 'donnee/OBJ-COMMANDE' ]
      }
    });

    expect(await element.search('')).toEqual([
      { cle: 'Flow_2', libelle: 'valide' },
      { cle: 'donnee/OBJ-COMMANDE', libelle: 'Commande' }
    ]);
  });

  it('le rejet du délégué est transmis tel quel', async () => {
    const error = new Error('base des objets indisponible');
    const element = await loaded(rechercheXml, { delegates: { search: () => Promise.reject(error) } });

    await expect(element.search('commande')).rejects.toBe(error);

    element.delegates = {
      search: () => {
        throw error;
      }
    };

    await expect(element.search('commande')).rejects.toBe(error);
  });

  it('une réponse qui n\'est pas un tableau de chaînes : TypeError qui nomme le délégué search', async () => {
    const element = await loaded();

    for (const answer of [ undefined, null, 'Flow_2', { cle: 'Flow_2' }, [ 'Flow_2', 3 ], [ { cle: 'Flow_2' } ] ]) {
      element.delegates = { search: () => answer };

      const outcome = element.search('commande');

      await expect(outcome).rejects.toBeInstanceOf(TypeError);
      await expect(outcome).rejects.toThrow(/délégué search/);
    }

    element.delegates = { search: async () => 'Flow_2' };

    await expect(element.search('commande')).rejects.toBeInstanceOf(TypeError);
  });

  it('les libellés rendus sont ceux du moment de l\'appel', async () => {
    let answer;
    const element = await loaded(rechercheXml, {
      delegates: { search: () => new Promise((resolve) => { answer = resolve; }) }
    });
    const diagram = diagramOf(element);

    const outcome = element.search('vérifier');

    diagram.get('modeling').updateLabel(diagram.get('elementRegistry').get('Task_verifier'), 'Contrôler');
    answer([ 'Task_verifier' ]);

    expect(await outcome).toEqual([ { cle: 'Task_verifier', libelle: 'Vérifier la commande' } ]);
  });

  it('aucun processus chargé : [] sans appeler le délégué', async () => {
    const search = vi.fn(() => [ 'Task_verifier' ]);

    // element never put in the page
    const detached = document.createElement('urban-bpmn');
    detached.delegates = { search };

    expect(await detached.search('')).toEqual([]);

    // loaded while out of the page: nothing is shown yet
    await detached.loadXml(rechercheXml);

    expect(await detached.search('')).toEqual([]);

    // facade before any load
    const container = document.createElement('div');
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    const editor = new UrbanBpmnEditor({ container, delegates: { search } });
    cleanups.push(() => editor.destroy());

    expect(await editor.search('vérifier')).toEqual([]);
    expect(search).not.toHaveBeenCalled();
  });

  it('aucun événement, rien ne change sur le diagramme ; select() ne passe pas par le délégué', async () => {
    const search = vi.fn(() => [ 'Flow_2', 'application/APP-GED' ]);
    const element = await loaded(rechercheXml, { delegates: { search } });
    const diagram = diagramOf(element);

    await element.select('Task_verifier');

    const root = diagram.get('canvas').getRootElement();
    const viewbox = { ...diagram.get('canvas').viewbox() };
    const before = (await element.save()).xml;
    const events = vi.fn();

    element.addEventListener('changed', events);
    element.addEventListener('selection', events);

    expect((await element.search('commande')).map((m) => m.cle)).toEqual([ 'Flow_2', 'application/APP-GED' ]);

    expect(events).not.toHaveBeenCalled();
    expect(selectedIds(element)).toEqual([ 'Task_verifier' ]);
    expect(diagram.get('canvas').getRootElement()).toBe(root);
    expect(diagram.get('canvas').viewbox()).toEqual(viewbox);
    expect((await element.save()).xml).toBe(before);

    search.mockClear();

    expect(await element.select('donnee/OBJ-COMMANDE')).toBe(true);
    expect(search).not.toHaveBeenCalled();
  });

  it('sur la façade aussi', async () => {
    const container = document.createElement('div');
    container.style.cssText = 'width: 1000px; height: 600px';
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    const editor = new UrbanBpmnEditor({
      container,
      delegates: { search: (texte, candidats) => candidats.filter((c) => !c.trouve).slice(0, 2).map((c) => c.cle) }
    });
    cleanups.push(() => editor.destroy());

    await editor.load(rechercheXml);

    expect(await editor.search('commande')).toEqual([
      { cle: 'Sub_archiver', libelle: 'Archiver' },
      { cle: 'application/APP-PAIEMENT', libelle: 'Banque' }
    ]);
  });
});

describe('select()', () => {

  it('sélectionne l\'objet de la clé et émet selection une fois, comme un clic', async () => {
    const element = await loaded();
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    expect(await element.select('Task_verifier')).toBe(true);
    expect(selectedIds(element)).toEqual([ 'Task_verifier' ]);
    expect(selection).toHaveBeenCalledTimes(1);
    expect(selection).toHaveBeenCalledWith({
      cle: undefined,
      elementId: 'Task_verifier',
      type: 'bpmn:UserTask',
      elements: [ { cle: undefined, elementId: 'Task_verifier', type: 'bpmn:UserTask' } ],
      count: 1
    });
  });

  it('une clé de l\'hôte sélectionne toutes les places de l\'objet dans la vue affichée', async () => {
    const element = await loaded();
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    expect(await element.select('donnee/OBJ-COMMANDE')).toBe(true);
    expect(selectedIds(element)).toEqual([ 'Data_commande_1', 'Data_commande_2' ]);
    expect(selection).toHaveBeenCalledTimes(1);
    expect(selection).toHaveBeenCalledWith(expect.objectContaining({
      cle: 'donnee/OBJ-COMMANDE',
      elementId: 'Data_commande_1',
      count: 2,
      elements: [
        { cle: 'donnee/OBJ-COMMANDE', elementId: 'Data_commande_1', type: 'bpmn:DataObjectReference' },
        { cle: 'donnee/OBJ-COMMANDE', elementId: 'Data_commande_2', type: 'bpmn:DataObjectReference' }
      ]
    }));
  });

  it('une clé rendue par search() se sélectionne', async () => {
    const element = await loaded();
    const [ first ] = await element.search('banque');

    expect(await element.select(first.cle)).toBe(true);
    expect(selectedIds(element)).toEqual([ 'Participant_banque' ]);
  });

  it('vue affichée qui ne place pas l\'objet : la première vue qui le place est ouverte', async () => {
    const element = await loaded();
    const canvas = diagramOf(element).get('canvas');
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    expect(await element.select('application/APP-GED')).toBe(true);
    expect(canvas.getRootElement().id).toBe('Sub_archiver_plane');
    expect(selectedIds(element)).toEqual([ 'Task_classer' ]);

    // opening the view does not count as a selection
    expect(selection).toHaveBeenCalledTimes(1);
    expect(selection).toHaveBeenCalledWith(expect.objectContaining({ cle: 'application/APP-GED', elementId: 'Task_classer' }));

    expect(await element.select('Flow_1')).toBe(true);
    expect(canvas.getRootElement().id).toBe('Collaboration_vente');
    expect(selectedIds(element)).toEqual([ 'Flow_1' ]);
  });

  it('vue affichée qui place l\'objet : elle reste affichée', async () => {
    const element = await loaded();
    const canvas = diagramOf(element).get('canvas');

    expect(await element.select('application/APP-BOUTIQUE')).toBe(true);
    expect(canvas.getRootElement().id).toBe('Collaboration_vente');
    expect(selectedIds(element)).toEqual([ 'Task_payer' ]);

    await element.select('application/APP-GED');

    expect(await element.select('application/APP-BOUTIQUE')).toBe(true);
    expect(canvas.getRootElement().id).toBe('Sub_archiver_plane');
    expect(selectedIds(element)).toEqual([ 'Task_tracer' ]);
  });

  it('aucune vue ne place l\'objet : false, rien ne change', async () => {
    const element = await loaded();
    const events = vi.fn();

    await element.select('Task_verifier');

    element.addEventListener('selection', events);

    // a note without key, the id of an element attached to a host key
    for (const cle of [ 'INCONNUE', 'Note_delai', 'Group_ventes', 'Task_payer', '' ]) {
      expect(await element.select(cle)).toBe(false);
    }

    expect(events).not.toHaveBeenCalled();
    expect(selectedIds(element)).toEqual([ 'Task_verifier' ]);
  });

  it('une clé qui n\'est pas une chaîne fait rejeter la promesse avec une TypeError', async () => {
    const element = await loaded();

    for (const cle of [ undefined, null, 42 ]) {
      await expect(element.select(cle)).rejects.toBeInstanceOf(TypeError);
      await expect(element.editor.select(cle)).rejects.toBeInstanceOf(TypeError);
    }
  });

  it('aucun processus affiché : false', async () => {
    expect(await document.createElement('urban-bpmn').select('Task_verifier')).toBe(false);

    const container = document.createElement('div');
    document.body.appendChild(container);
    cleanups.push(() => container.remove());

    const editor = new UrbanBpmnEditor({ container });
    cleanups.push(() => editor.destroy());

    expect(await editor.select('Task_verifier')).toBe(false);
  });

  it('rend visible un objet hors écran, sans changer le zoom', async () => {
    const element = await loaded(orderProcessXml);
    const canvas = diagramOf(element).get('canvas');

    canvas.zoom(2);
    canvas.scroll({ dx: 3000, dy: 3000 });

    const scale = canvas.viewbox().scale;

    await element.select('EndEvent_rejected');

    const viewbox = canvas.viewbox();
    const shape = diagramOf(element).get('elementRegistry').get('EndEvent_rejected');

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

    await element.select('donnee/OBJ-COMMANDE');
    await element.select('application/APP-GED');

    expect(changed).not.toHaveBeenCalled();
    expect((await element.save()).xml).toBe(before);
  });

  it('en lecture seule aussi : recherche, sélection et événement', async () => {
    const element = await loaded(rechercheXml, { attributes: { 'read-only': '' } });
    const selection = vi.fn();

    element.addEventListener('selection', (event) => selection(event.detail));

    expect(await element.search('vérifier')).toEqual([ { cle: 'Task_verifier', libelle: 'Vérifier la commande' } ]);
    expect(await element.select('application/APP-GED')).toBe(true);
    expect(selectedIds(element)).toEqual([ 'Task_classer' ]);
    expect(selection).toHaveBeenCalledTimes(1);
    expect(diagramOf(element).get('modeling', false)).toBeFalsy();
  });
});
