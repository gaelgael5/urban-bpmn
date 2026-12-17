import { describe, it, expect, beforeAll } from 'vitest';

import mermaid11 from 'mermaid';
import mermaid10 from 'mermaid10';

import { exportDocument } from '../../src/index.ts';
import { readGraph } from '../../src/export/graph.ts';
import { backEdges } from '../../src/export/plantuml.ts';

import drawnXml from '../fixtures/export-reference.bpmn?raw';

import {
  EXCLUSIVE,
  JUMP,
  PARALLEL_AND_LOOP,
  REFERENCE,
  TRICKY,
  WHILE,
  bpmn
} from '../fixtures/export-cases.js';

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
