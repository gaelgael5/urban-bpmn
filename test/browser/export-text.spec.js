import { describe, it, expect, beforeAll } from 'vitest';

import mermaid11 from 'mermaid';
import mermaid10 from 'mermaid10';

import { exportDocument } from '../../src/index.ts';
import { readGraph } from '../../src/export/graph.ts';
import { backEdges } from '../../src/export/plantuml.ts';

import drawnXml from '../fixtures/export-reference.bpmn?raw';

// ---------------------------------------------------------------------------
// The cases of Ossie-studio's own tests (test_cartographie_bpmn_export.py):
// the component must translate them to the same text.
// ---------------------------------------------------------------------------

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D1">\n';

const bpmn = (body, extra = '') =>
  `${ HEAD }<process id="P1" name="Commande">\n${ body }\n</process>\n${ extra }</definitions>\n`;

const EXCLUSIVE = bpmn(`
  <laneSet><lane id="L1" name="Vente"><flowNodeRef>S</flowNodeRef><flowNodeRef>T1</flowNodeRef>
    <flowNodeRef>G1</flowNodeRef><flowNodeRef>G2</flowNodeRef><flowNodeRef>E</flowNodeRef></lane>
  <lane id="L2" name="Stock"><flowNodeRef>T2</flowNodeRef><flowNodeRef>T3</flowNodeRef></lane>
  </laneSet>
  <startEvent id="S" name="Commande reçue"/>
  <userTask id="T1" name="Vérifier la commande"/>
  <exclusiveGateway id="G1" name="En stock ?"/>
  <serviceTask id="T2" name="Réserver"/>
  <task id="T3" name="Commander au fournisseur"/>
  <exclusiveGateway id="G2"/>
  <endEvent id="E" name="Fin"/>
  <sequenceFlow id="F1" sourceRef="S" targetRef="T1"/>
  <sequenceFlow id="F2" sourceRef="T1" targetRef="G1"/>
  <sequenceFlow id="F3" sourceRef="G1" targetRef="T2" name="oui"/>
  <sequenceFlow id="F4" sourceRef="G1" targetRef="T3">
    <conditionExpression>stock = 0</conditionExpression></sequenceFlow>
  <sequenceFlow id="F5" sourceRef="T2" targetRef="G2"/>
  <sequenceFlow id="F6" sourceRef="T3" targetRef="G2"/>
  <sequenceFlow id="F7" sourceRef="G2" targetRef="E"/>
`);

const PARALLEL_AND_LOOP = bpmn(`
  <startEvent id="S"/>
  <task id="A" name="Saisir"/>
  <exclusiveGateway id="OK" name="Valide ?"/>
  <task id="FIX" name="Corriger"/>
  <parallelGateway id="PS"/>
  <task id="B" name="Facturer"/>
  <task id="C" name="Livrer"/>
  <parallelGateway id="PJ"/>
  <endEvent id="E"/>
  <boundaryEvent id="TIMER" attachedToRef="C" name="Délai"/>
  <sequenceFlow id="1" sourceRef="S" targetRef="A"/>
  <sequenceFlow id="2" sourceRef="A" targetRef="OK"/>
  <sequenceFlow id="3" sourceRef="OK" targetRef="PS" name="oui"/>
  <sequenceFlow id="4" sourceRef="OK" targetRef="FIX" name="non"/>
  <sequenceFlow id="5" sourceRef="FIX" targetRef="A"/>
  <sequenceFlow id="6" sourceRef="PS" targetRef="B"/>
  <sequenceFlow id="7" sourceRef="PS" targetRef="C"/>
  <sequenceFlow id="8" sourceRef="B" targetRef="PJ"/>
  <sequenceFlow id="9" sourceRef="C" targetRef="PJ"/>
  <sequenceFlow id="10" sourceRef="PJ" targetRef="E"/>
`, '<collaboration id="C1"><messageFlow id="M1" sourceRef="B" targetRef="C"/></collaboration>\n');

const WHILE = bpmn(`
  <startEvent id="S"/>
  <exclusiveGateway id="W" name="Reste-t-il des lignes ?"/>
  <task id="L" name="Traiter une ligne"/>
  <endEvent id="E"/>
  <sequenceFlow id="1" sourceRef="S" targetRef="W"/>
  <sequenceFlow id="2" sourceRef="W" targetRef="L" name="oui"/>
  <sequenceFlow id="3" sourceRef="L" targetRef="W"/>
  <sequenceFlow id="4" sourceRef="W" targetRef="E" name="non"/>
`);

const JUMP = bpmn(`
  <startEvent id="S"/><task id="A" name="A"/><exclusiveGateway id="G"/>
  <task id="B" name="B"/><task id="C" name="C"/><endEvent id="E"/>
  <sequenceFlow id="1" sourceRef="S" targetRef="A"/>
  <sequenceFlow id="2" sourceRef="A" targetRef="G"/>
  <sequenceFlow id="3" sourceRef="G" targetRef="B"/>
  <sequenceFlow id="4" sourceRef="G" targetRef="C"/>
  <sequenceFlow id="5" sourceRef="B" targetRef="E"/>
  <sequenceFlow id="6" sourceRef="C" targetRef="B"/>
`);

// The ticket's reference process: lanes, exclusive gateway with
// conditions, expanded sub-process, boundary event, data object.
const REFERENCE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="D_ref">
  <bpmn:process id="P_ref" name="Instruire une demande">
    <bpmn:laneSet>
      <bpmn:lane id="L_accueil" name="Accueil">
        <bpmn:flowNodeRef>S</bpmn:flowNodeRef><bpmn:flowNodeRef>T_saisir</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>G_complet</bpmn:flowNodeRef><bpmn:flowNodeRef>E_rejet</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="L_instruction" name="Instruction">
        <bpmn:flowNodeRef>SP_instruire</bpmn:flowNodeRef><bpmn:flowNodeRef>B_delai</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>T_relancer</bpmn:flowNodeRef><bpmn:flowNodeRef>E_fin</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="S" name="Demande reçue"/>
    <bpmn:userTask id="T_saisir" name="Saisir la demande"/>
    <bpmn:exclusiveGateway id="G_complet" name="Dossier complet ?"/>
    <bpmn:subProcess id="SP_instruire" name="Instruire">
      <bpmn:startEvent id="SP_s"/><bpmn:task id="SP_t" name="Analyser"/><bpmn:endEvent id="SP_e"/>
      <bpmn:sequenceFlow id="SP_f1" sourceRef="SP_s" targetRef="SP_t"/>
      <bpmn:sequenceFlow id="SP_f2" sourceRef="SP_t" targetRef="SP_e"/>
    </bpmn:subProcess>
    <bpmn:boundaryEvent id="B_delai" name="15 jours" attachedToRef="SP_instruire"/>
    <bpmn:task id="T_relancer" name="Relancer"/>
    <bpmn:endEvent id="E_fin" name="Demande instruite"/>
    <bpmn:endEvent id="E_rejet" name="Demande rejetée"/>
    <bpmn:dataObjectReference id="D_dossier" name="Dossier" dataObjectRef="DO_dossier"/>
    <bpmn:dataObject id="DO_dossier"/>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="T_saisir"/>
    <bpmn:sequenceFlow id="F2" sourceRef="T_saisir" targetRef="G_complet"/>
    <bpmn:sequenceFlow id="F3" sourceRef="G_complet" targetRef="SP_instruire" name="oui">
      <bpmn:conditionExpression>complet = vrai</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="F4" sourceRef="G_complet" targetRef="E_rejet">
      <bpmn:conditionExpression>complet = faux</bpmn:conditionExpression>
    </bpmn:sequenceFlow>
    <bpmn:sequenceFlow id="F5" sourceRef="SP_instruire" targetRef="E_fin"/>
    <bpmn:sequenceFlow id="F6" sourceRef="B_delai" targetRef="T_relancer"/>
    <bpmn:sequenceFlow id="F7" sourceRef="T_relancer" targetRef="E_fin"/>
  </bpmn:process>
</bpmn:definitions>
`;

// labels that are hard on both syntaxes
const TRICKY = bpmn(`
  <startEvent id="S" name="Début « spécial »"/>
  <task id="T" name='Valider "le" [devis]
    — étape (2); très #urgent'/>
  <exclusiveGateway id="G" name="Montant > 1 000 € ?"/>
  <endEvent id="E1" name="Fin [ok]"/>
  <endEvent id="E2" name='Fin "refus"'/>
  <sequenceFlow id="1" sourceRef="S" targetRef="T"/>
  <sequenceFlow id="2" sourceRef="T" targetRef="G"/>
  <sequenceFlow id="3" sourceRef="G" targetRef="E1" name='oui (> 1 000 "€")'/>
  <sequenceFlow id="4" sourceRef="G" targetRef="E2" name="non; voir [annexe]"/>
`);

const mermaidText = async (xml, version = '11') =>
  (await exportDocument(xml, { format: 'mermaid', version })).content;

const plantumlText = async (xml) =>
  (await exportDocument(xml, { format: 'plantuml' })).content;

/**
 * Strict structural check of a PlantUML activity diagram: every block
 * closes, every line belongs to the activity syntax, lanes are declared
 * outside blocks. (A stand-in for running PlantUML itself.)
 */
function checkPlantuml(text) {
  const lines = text.split('\n');

  expect(lines.at(-1)).toBe('');
  lines.pop();

  expect(lines[0]).toBe('@startuml');
  expect(lines.at(-1)).toBe('@enduml');

  const stack = [];
  const label = '(\\([^()]*\\))';

  for (const raw of lines.slice(1, -1)) {
    const line = raw.trim();
    const top = stack.at(-1);

    if (/^\|[^|]+\|$/.test(raw)) {
      expect(raw, 'couloir déclaré hors bloc, sans retrait').toBe(line);
    } else if (/^title [^\n]+$/.test(line) || [ 'start', 'stop', 'detach' ].includes(line)) {
      // ok
    } else if (/^:[^;]*;$/.test(line)) {
      // activity
    } else if (new RegExp(`^if \\([^()]*\\) then( ${ label })?$`).test(line)) {
      stack.push('if');
    } else if (new RegExp(`^elseif \\([^()]*\\) then( ${ label })?$`).test(line)) {
      expect(top, line).toBe('if');
    } else if (new RegExp(`^else( ${ label })?$`).test(line)) {
      expect(top, line).toBe('if');
    } else if (line === 'endif') {
      expect(stack.pop(), line).toBe('if');
    } else if (line === 'fork') {
      stack.push('fork');
    } else if (line === 'fork again') {
      expect(top, line).toBe('fork');
    } else if (line === 'end fork') {
      expect(stack.pop(), line).toBe('fork');
    } else if (line === 'repeat') {
      stack.push('repeat');
    } else if (/^backward :[^;]*;$/.test(line)) {
      expect(top, line).toBe('repeat');
    } else if (new RegExp(`^repeat while \\([^()]*\\)( is ${ label })?( not ${ label })?$`).test(line)) {
      expect(stack.pop(), line).toBe('repeat');
    } else if (new RegExp(`^while \\([^()]*\\)( is ${ label })?$`).test(line)) {
      stack.push('while');
    } else if (new RegExp(`^endwhile( ${ label })?$`).test(line)) {
      expect(stack.pop(), line).toBe('while');
    } else {
      throw new Error(`ligne PlantUML inattendue : ${ raw }`);
    }
  }

  expect(stack, 'blocs non refermés').toEqual([]);
}

beforeAll(() => {
  mermaid11.initialize({ startOnLoad: false });
  mermaid10.initialize({ startOnLoad: false });
});

describe('parité avec les traducteurs d\'Ossie-studio', () => {

  it('Mermaid : formes, couloirs et conditions', async () => {
    const result = await exportDocument(EXCLUSIVE, { format: 'mermaid' });
    const lines = result.content.split('\n');

    expect(lines[0]).toBe('flowchart LR');
    expect(lines).toContain('  subgraph lane_0_0["Vente"]');
    expect(lines).toContain('    n_S(("Commande reçue"))');
    expect(lines).toContain('    n_T1("Vérifier la commande")');
    expect(lines).toContain('    n_G1{"En stock ?"}');
    expect(lines).toContain('    n_G2{"×"}');
    expect(lines).toContain('    n_E((("Fin")))');
    expect(lines).toContain('  n_G1 -->|"oui"| n_T2');
    expect(lines).toContain('  n_G1 -->|"stock = 0"| n_T3');

    expect(result.counts).toEqual({
      exported: { lane: 2, event: 2, task: 3, gateway: 2, flow: 7 },
      skipped: {}
    });
    expect(result.warnings).toEqual([]);

    expect(await mermaidText(EXCLUSIVE, '10')).toBe(result.content);
  });

  it('PlantUML : passerelle exclusive et couloirs dans l\'ordre', async () => {
    const result = await exportDocument(EXCLUSIVE, { format: 'plantuml' });

    expect(result.content.split('\n').slice(0, -1)).toEqual([
      '@startuml',
      'title Commande',
      '|Vente|',
      'start',
      ':Vérifier la commande;',
      'if (En stock ?) then (oui)',
      '|Stock|',
      '  :Réserver;',
      'else (stock = 0)',
      '  :Commander au fournisseur;',
      'endif',
      '|Vente|',
      'stop',
      '@enduml'
    ]);
    expect(result.counts.skipped).toEqual({});
  });

  it('PlantUML : boucle en repeat, parallèle en fork, bord et message comptés', async () => {
    const result = await exportDocument(PARALLEL_AND_LOOP, { format: 'plantuml' });

    expect(result.content.split('\n').slice(0, -1)).toEqual([
      '@startuml',
      'title Commande',
      'start',
      'repeat',
      ':Saisir;',
      'backward :Corriger;',
      'repeat while (Valide ?) is (non) not (oui)',
      'fork',
      '  :Facturer;',
      'fork again',
      '  :Livrer;',
      'end fork',
      'stop',
      '@enduml'
    ]);
    expect(result.counts.skipped).toEqual({ boundary: 1, messages: 1 });
    expect(result.warnings.map((w) => w.code)).toEqual([ 'EXPORT_OMITTED', 'EXPORT_OMITTED' ]);
    expect(backEdges(readGraph(PARALLEL_AND_LOOP))).toEqual(new Set([ 'FIX\u0000A' ]));
  });

  it('Mermaid : événement de bord et message approchés et comptés', async () => {
    const result = await exportDocument(PARALLEL_AND_LOOP, { format: 'mermaid' });

    expect(result.content).toContain('  n_C -.- n_TIMER');
    expect(result.content).toContain('  n_B -.-> n_C');
    expect(result.counts.skipped).toEqual({ boundary: 1, messages: 1 });
    expect(result.warnings.map((w) => w.code)).toEqual([ 'EXPORT_APPROXIMATED', 'EXPORT_APPROXIMATED' ]);
  });

  it('PlantUML : la passerelle qui décide en tête devient while', async () => {
    const lines = (await plantumlText(WHILE)).split('\n').slice(0, -1);

    expect(lines.slice(2, -1)).toEqual([
      'start',
      'while (Reste-t-il des lignes ?) is (oui)',
      '  :Traiter une ligne;',
      'endwhile (non)',
      'stop'
    ]);
  });

  it('PlantUML : un nœud rejoint par deux branches n\'est écrit qu\'une fois', async () => {
    const text = await plantumlText(JUMP);

    expect(text).toContain('endif\n:B;\nstop');
    expect(text.split(':B;').length - 1).toBe(1);
  });

  it('un fichier qui n\'est pas du BPMN est refusé', async () => {
    const error = await exportDocument('<pas/>', { format: 'mermaid' }).catch((e) => e);

    expect(error.name).toBe('ExportError');
    expect(error.code).toBe('EXPORT_FAILED');
  });
});

describe('processus de référence et libellés difficiles', () => {

  it('Mermaid rendu sans erreur par Mermaid 11 et Mermaid 10', async () => {
    for (const xml of [ REFERENCE, TRICKY, EXCLUSIVE, PARALLEL_AND_LOOP, WHILE, JUMP ]) {
      const v11 = await mermaidText(xml, '11');
      const v10 = await mermaidText(xml, '10');

      await expect(mermaid11.parse(v11)).resolves.toBeTruthy();
      await expect(mermaid10.parse(v10)).resolves.toBeTruthy();
    }
  });

  it('PlantUML structurellement valide', async () => {
    for (const xml of [ REFERENCE, TRICKY, EXCLUSIVE, PARALLEL_AND_LOOP, WHILE, JUMP ]) {
      checkPlantuml(await plantumlText(xml));
    }
  });

  it('pertes du processus de référence comptées et expliquées', async () => {
    const mermaid = await exportDocument(REFERENCE, { format: 'mermaid' });

    expect(mermaid.counts.skipped).toEqual({ boundary: 1, subprocess: 1, artifacts: 2 });
    expect(mermaid.content).toContain('n_SP_instruire[["Instruire"]]');
    expect(mermaid.content).toContain('n_SP_instruire -.- n_B_delai');
    expect(mermaid.content).toContain('-->|"oui"|');
    expect(mermaid.content).toContain('-->|"complet = faux"|');
    expect(mermaid.warnings.map((w) => w.code).sort())
      .toEqual([ 'EXPORT_APPROXIMATED', 'EXPORT_APPROXIMATED', 'EXPORT_OMITTED' ]);

    const plantuml = await exportDocument(REFERENCE, { format: 'plantuml' });

    expect(plantuml.counts.skipped).toEqual({ subprocess: 1, boundary: 1, unreached: 1, artifacts: 2 });

    for (const warning of [ ...mermaid.warnings, ...plantuml.warnings ]) {
      expect(warning.message.length).toBeGreaterThan(10);
    }
  });

  it('libellés : guillemets, crochets, retours à la ligne et accents rendus en texte valide', async () => {
    const mermaid = await mermaidText(TRICKY);

    expect(mermaid).toContain('n_T("Valider #quot;le#quot; [devis] — étape (2); très #urgent")');
    expect(mermaid.split('\n').every((line) => !line.includes('\r'))).toBe(true);

    const plantuml = await plantumlText(TRICKY);

    expect(plantuml).toContain(':Valider "le" [devis] — étape [2], très #urgent;');
    expect(plantuml).toContain('if (Montant > 1 000 € ?) then (oui [> 1 000 "€"])');
  });

  it('version ou genre inconnus : refusés avec le code du standard', async () => {
    const cases = [
      [ { format: 'mermaid', version: '9' }, 'EXPORT_VERSION_UNKNOWN', [ '11', '10' ] ],
      [ { format: 'mermaid', genre: 'sequenceDiagram' }, 'EXPORT_GENRE_UNKNOWN', [ 'flowchart' ] ],
      [ { format: 'plantuml', version: '1.2022' }, 'EXPORT_VERSION_UNKNOWN', [ '1.2023+' ] ],
      [ { format: 'plantuml', genre: 'sequence' }, 'EXPORT_GENRE_UNKNOWN', [ 'activity' ] ]
    ];

    for (const [ request, code, accepted ] of cases) {
      const error = await exportDocument(EXCLUSIVE, request).catch((e) => e);

      expect(error.code, JSON.stringify(request)).toBe(code);
      expect(error.detail.accepted).toEqual(accepted);
    }
  });

  it('processus vide : en-tête seul et EXPORT_EMPTY', async () => {
    const empty = bpmn('');

    const mermaid = await exportDocument(empty, { format: 'mermaid' });
    const plantuml = await exportDocument(empty, { format: 'plantuml' });

    expect(mermaid.content).toBe('flowchart LR\n');
    expect(plantuml.content).toBe('@startuml\ntitle Commande\n@enduml\n');

    for (const result of [ mermaid, plantuml ]) {
      expect(result.warnings.map((w) => w.code)).toEqual([ 'EXPORT_EMPTY' ]);
      expect(result.counts).toEqual({ exported: {}, skipped: {} });
    }
  });
});

describe('sur l\'élément', () => {

  it('mermaid et plantuml depuis un élément jamais attaché, nommés .mmd et .puml', async () => {
    const element = document.createElement('urban-bpmn');

    // the editor needs a drawn process (bpmndi); the pure function does not
    await element.loadXml(drawnXml);

    const mermaid = await element.exportDiagram({ format: 'mermaid' });
    const plantuml = await element.exportDiagram({ format: 'plantuml' });

    expect(mermaid).toMatchObject({
      format: 'mermaid', genre: 'flowchart', version: '11',
      mediaType: 'text/plain', filename: 'traiter-une-commande-en-ligne.mmd'
    });
    expect(plantuml).toMatchObject({
      format: 'plantuml', genre: 'activity', version: '1.2023+',
      mediaType: 'text/plain', filename: 'traiter-une-commande-en-ligne.puml'
    });

    await expect(mermaid11.parse(mermaid.content)).resolves.toBeTruthy();
    checkPlantuml(plantuml.content);
  });
});
