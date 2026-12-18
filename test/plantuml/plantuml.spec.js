import { describe, it, expect } from 'vitest';
import { commands } from 'vitest/browser';

import { exportDocument } from '../../src/index.ts';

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

/** Every process the export tests translate to PlantUML. */
const CASES = {
  'passerelle exclusive et couloirs (Ossie)': EXCLUSIVE,
  'boucle et parallèle (Ossie)': PARALLEL_AND_LOOP,
  'passerelle en tête : while (Ossie)': WHILE,
  'nœud rejoint par deux branches (Ossie)': JUMP,
  'processus de référence': REFERENCE,
  'libellés difficiles': TRICKY,
  'processus dessiné (export-reference.bpmn)': drawnXml
};

const plantumlText = async (xml) =>
  (await exportDocument(xml, { format: 'plantuml' })).content;

/** PlantUML's verdict, with the faulty line in the failure message. */
async function verdict(text) {
  const result = await commands.plantumlSyntax(text);

  if (!result.ok) {
    result.text = text;
  }

  return result;
}

describe('textes de l\'export PlantUML passés à PlantUML', () => {

  for (const [ name, xml ] of Object.entries(CASES)) {
    it(`${ name } : diagramme d'activité sans erreur`, async () => {
      expect(await verdict(await plantumlText(xml))).toEqual({ ok: true, type: 'ACTIVITY' });
    });
  }

  it('processus vide (titre seul) : sans erreur', async () => {
    const result = await verdict(await plantumlText(bpmn('')));

    expect(result.ok, JSON.stringify(result)).toBe(true);
  });
});

describe('le contrôle lui-même', () => {

  it('un texte cassé est refusé, avec sa ligne', async () => {
    const broken = '@startuml\nstart\n:Vérifier;\nendwhile\nstop\n@enduml\n';

    expect(await commands.plantumlSyntax(broken)).toEqual({
      ok: false,
      line: 4,
      source: 'endwhile',
      message: expect.stringContaining('while')
    });
  });

  it('un export dont une ligne est cassée est refusé', async () => {
    const text = (await plantumlText(EXCLUSIVE)).replace(/^endif$/m, 'endif endif');
    const result = await commands.plantumlSyntax(text);

    expect(result.ok).toBe(false);
    expect(result.source).toBe('endif endif');
  });
});
