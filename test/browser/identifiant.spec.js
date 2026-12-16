import { describe, it, expect, afterEach, vi } from 'vitest';

import { UrbanBpmnEditor, referenceId, referenceOf } from '../../src/index.ts';

const NS = `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:urban="https://github.com/gaelgael5/urban-bpmn/schema/1.0"`;

/** A process whose tasks are attached to the given references. */
function processXml(tasks) {
  const flowElements = tasks.map(({ id, name, ref }) => `
    <bpmn:task id="${ id }" name="${ name }">
      <bpmn:extensionElements>
        <urban:reference cle="${ ref.cle }"${ ref.type ? ` type="${ ref.type }"` : '' } />
      </bpmn:extensionElements>
    </bpmn:task>`).join('');

  const shapes = tasks.map(({ id }, index) => `
      <bpmndi:BPMNShape id="${ id }_di" bpmnElement="${ id }">
        <dc:Bounds x="${ 100 + index * 160 }" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>`).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${ NS }
                  id="Definitions_identifiant"
                  targetNamespace="https://github.com/gaelgael5/urban-bpmn/schema/1.0">
  <bpmn:process id="Process_identifiant" isExecutable="false">${ flowElements }
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_identifiant">
    <bpmndi:BPMNPlane id="BPMNPlane_identifiant" bpmnElement="Process_identifiant">${ shapes }
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
}

// two host objects of different types sharing the key CRM
const HOMONYMES_XML = processXml([
  { id: 'Task_logiciel', name: 'Logiciel', ref: { cle: 'CRM', type: 'application' } },
  { id: 'Task_personne', name: 'Personne', ref: { cle: 'CRM', type: 'acteur' } }
]);

const REFERENCES = [
  { cle: 'CRM', type: 'application', nom: 'Gestion de la relation client' },
  { cle: 'CRM', type: 'acteur', nom: 'Chargé de relation client' }
];

// a file written before the type was kept: the key alone
const ANCIEN_XML = processXml([
  { id: 'Task_ancien', name: 'Ancien nom', ref: { cle: 'ERP' } }
]);

// a collaboration whose participant is the application CRM
const COLLABORATION_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions ${ NS }
                  id="Definitions_collab"
                  targetNamespace="https://github.com/gaelgael5/urban-bpmn/schema/1.0">
  <bpmn:collaboration id="Collaboration_vente">
    <bpmn:participant id="Participant_logiciel" name="Logiciel">
      <bpmn:extensionElements>
        <urban:reference cle="CRM" type="application" />
      </bpmn:extensionElements>
    </bpmn:participant>
  </bpmn:collaboration>
  <bpmndi:BPMNDiagram id="BPMNDiagram_collab">
    <bpmndi:BPMNPlane id="BPMNPlane_collab" bpmnElement="Collaboration_vente">
      <bpmndi:BPMNShape id="Participant_logiciel_di" bpmnElement="Participant_logiciel" isHorizontal="true">
        <dc:Bounds x="100" y="60" width="400" height="60" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const cleanups = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

async function loaded(xml, options = {}, delegates = {}) {
  const container = document.createElement('div');
  container.style.cssText = 'width: 1000px; height: 600px';
  document.body.appendChild(container);

  const editor = new UrbanBpmnEditor({ container, delegates });

  cleanups.push(() => {
    editor.destroy();
    container.remove();
  });

  await editor.load(xml, options);

  return { editor, container };
}

function element(editor, id) {
  return editor.getDiagram().get('elementRegistry').get(id);
}

function selectedIds(editor) {
  return editor.getDiagram().get('selection').get().map((shape) => shape.id);
}

describe('objets désignés par type et clé', () => {

  it('referenceId : type/CLÉ, la clé seule sans type', () => {
    expect(referenceId({ cle: 'CRM', type: 'application' })).toBe('application/CRM');
    expect(referenceId({ cle: 'CRM' })).toBe('CRM');
  });

  it('deux objets de même clé et de types différents prennent chacun leur nom', async () => {
    const { editor } = await loaded(HOMONYMES_XML, { references: REFERENCES });

    expect(element(editor, 'Task_logiciel').businessObject.name).toBe('Gestion de la relation client');
    expect(element(editor, 'Task_personne').businessObject.name).toBe('Chargé de relation client');

    expect(editor.references.map((ref) => [ ref.cle, ref.type, ref.nom ])).toEqual(expect.arrayContaining([
      [ 'CRM', 'application', 'Gestion de la relation client' ],
      [ 'CRM', 'acteur', 'Chargé de relation client' ]
    ]));
    expect(editor.references).toHaveLength(2);
  });

  it('la recherche les distingue : deux candidats, deux identifiants', async () => {
    const search = vi.fn((texte, candidats) => candidats.filter((c) => c.trouve).map((c) => c.cle));
    const { editor } = await loaded(HOMONYMES_XML, { references: REFERENCES }, { search });

    expect(await editor.search('relation client')).toEqual([
      { cle: 'acteur/CRM', libelle: 'Chargé de relation client' },
      { cle: 'application/CRM', libelle: 'Gestion de la relation client' }
    ]);

    const candidats = search.mock.calls[0][1];

    expect(candidats.map((c) => [ c.cle, c.objet.type ])).toEqual([
      [ 'acteur/CRM', 'acteur' ],
      [ 'application/CRM', 'application' ]
    ]);
  });

  it('la sélection les distingue ; la clé seule, ambiguë, ne sélectionne rien', async () => {
    const { editor } = await loaded(HOMONYMES_XML, { references: REFERENCES });
    const selection = vi.fn();

    editor.on('selection', selection);

    expect(await editor.select('acteur/CRM')).toBe(true);
    expect(selectedIds(editor)).toEqual([ 'Task_personne' ]);
    expect(selection).toHaveBeenLastCalledWith(expect.objectContaining({
      cle: 'acteur/CRM',
      elementId: 'Task_personne'
    }));

    expect(await editor.select('application/CRM')).toBe(true);
    expect(selectedIds(editor)).toEqual([ 'Task_logiciel' ]);

    expect(await editor.select('CRM')).toBe(false);
    expect(selectedIds(editor)).toEqual([ 'Task_logiciel' ]);
  });

  it('le rattachement reçoit l\'identifiant de l\'objet rattaché', async () => {
    const attach = vi.fn(() => null);
    const { editor } = await loaded(HOMONYMES_XML, {}, { attach });

    await editor.attach('Task_personne');

    expect(attach).toHaveBeenCalledWith({ elementId: 'Task_personne', type: 'bpmn:Task', cle: 'acteur/CRM' });
  });

  it('l\'indicateur de rattachement montre l\'identifiant', async () => {
    const { container } = await loaded(HOMONYMES_XML);

    const titles = [ ...container.querySelectorAll('.ub-indicateur-reference') ].map((dot) => dot.title);

    expect(titles.sort()).toEqual([ 'acteur/CRM', 'application/CRM' ]);
  });
});

describe('fichier qui ne porte que la clé', () => {

  it('reste lisible : la clé unique prend le nom et le type de l\'objet', async () => {
    const { editor } = await loaded(ANCIEN_XML, {
      references: [ { cle: 'ERP', type: 'application', nom: 'Progiciel de gestion' } ]
    });

    const bo = element(editor, 'Task_ancien').businessObject;

    expect(bo.name).toBe('Progiciel de gestion');
    expect(referenceOf(bo)).toEqual({ cle: 'ERP', type: 'application' });

    expect(await editor.select('application/ERP')).toBe(true);
    expect(selectedIds(editor)).toEqual([ 'Task_ancien' ]);

    const { xml } = await editor.save();

    expect(xml).toContain('<urban:reference cle="ERP" type="application" />');
  });

  it('sans type connu, l\'identifiant est la clé seule', async () => {
    const { editor } = await loaded(ANCIEN_XML);

    expect(await editor.search('ancien')).toEqual([ { cle: 'ERP', libelle: 'Ancien nom' } ]);
    expect(await editor.select('ERP')).toBe(true);
    expect(selectedIds(editor)).toEqual([ 'Task_ancien' ]);
  });

  it('clé ambiguë parmi les objets de l\'hôte : ni nom ni type devinés', async () => {
    const ambigu = processXml([ { id: 'Task_ancien', name: 'Ancien nom', ref: { cle: 'CRM' } } ]);
    const { editor } = await loaded(ambigu, { references: REFERENCES });

    const bo = element(editor, 'Task_ancien').businessObject;

    expect(bo.name).toBe('Ancien nom');
    expect(referenceOf(bo)).toEqual({ cle: 'CRM', type: undefined });

    const { xml } = await editor.save();

    expect(xml).toContain('<urban:reference cle="CRM" />');
  });

  it('select() accepte la clé seule quand un seul objet placé la porte', async () => {
    const xml = processXml([
      { id: 'Task_crm', name: 'CRM', ref: { cle: 'CRM', type: 'application' } },
      { id: 'Task_erp', name: 'ERP', ref: { cle: 'ERP', type: 'application' } }
    ]);
    const { editor } = await loaded(xml);

    expect(await editor.select('ERP')).toBe(true);
    expect(selectedIds(editor)).toEqual([ 'Task_erp' ]);
    expect(await editor.select('INCONNUE')).toBe(false);
  });
});

describe('outils désignés par type et clé', () => {

  it('la clé d\'outil type/CLÉ rattache à la clé, avec le type', async () => {
    const drop = vi.fn(() => ({ nom: 'Fichier clients', genre: 'objet-donnees' }));
    const { editor } = await loaded(HOMONYMES_XML, {}, { drop });

    await editor.drop('donnee/CRM', { x: 300, y: 300 });

    expect(drop).toHaveBeenCalledWith('donnee/CRM');

    const { xml } = await editor.save();

    expect(xml).toContain('<urban:reference cle="CRM" type="donnee" />');
    expect(await editor.select('donnee/CRM')).toBe(true);
  });

  it('le type rendu par l\'hôte l\'emporte sur celui de la clé d\'outil', async () => {
    const drop = vi.fn(() => ({ nom: 'Client', type: 'donnee-reference', genre: 'objet-donnees' }));
    const { editor } = await loaded(HOMONYMES_XML, {}, { drop });

    await editor.drop('donnee/CLIENT', { x: 300, y: 300 });

    const { xml } = await editor.save();

    expect(xml).toContain('<urban:reference cle="CLIENT" type="donnee-reference" />');
  });

  it('la collaboration ne propose que les membres absents, par type et clé', async () => {
    const drop = () => ({
      nom: 'Relation client',
      type: 'collaboration',
      genre: 'collaboration',
      membres: [
        { cle: 'CRM', nom: 'Logiciel CRM', type: 'application', genre: 'participant' },
        { cle: 'CRM', nom: 'Chargé CRM', type: 'acteur', genre: 'participant' }
      ]
    });
    const { editor, container } = await loaded(COLLABORATION_XML, {}, { drop });

    const pending = editor.drop('collaboration/REL-CLIENT');

    await vi.waitFor(() => {
      if (!container.querySelector('.ub-dialogue')) {
        throw new Error('dialogue absent');
      }
    });

    const boxes = [ ...container.querySelectorAll('.ub-membre input') ];

    expect(boxes.map((box) => box.dataset.cle)).toEqual([ 'acteur/CRM' ]);

    container.querySelector('.ub-membres-poser').click();

    await pending;

    expect(await editor.select('acteur/CRM')).toBe(true);
    expect(editor.getDiagram().get('selection').get()[0].businessObject.$type).toBe('bpmn:Participant');

    const rootRef = referenceOf(editor.getDiagram().get('canvas').getRootElement().businessObject);

    expect(rootRef).toEqual({ cle: 'REL-CLIENT', type: 'collaboration' });
  });
});
