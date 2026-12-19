import { describe, it, expect } from 'vitest';

import { BpmnModdle } from 'bpmn-moddle';

import urbanModdle from '../../src/moddle/urban.json';

// The host may store the governed tags of a process in its extension
// elements. Without the `urban:Tags` type, bpmn-moddle reported them as
// unparsable and dropped them, so the next save() lost them.
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:urban="https://github.com/gaelgael5/urban-bpmn/schema/1.0"
    id="Definitions_1" targetNamespace="http://example.com/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:extensionElements>
      <urban:reference cle="BOUTIQUE" type="application" />
      <urban:tags><urban:tag>finance</urban:tag><urban:tag>commande</urban:tag></urban:tags>
    </bpmn:extensionElements>
    <bpmn:startEvent id="Start_1" />
  </bpmn:process>
</bpmn:definitions>`;

describe('urban:tags', () => {

  it('reads the tags of a process and writes them back unchanged', async () => {
    const moddle = new BpmnModdle({ urban: urbanModdle });

    const { rootElement, warnings } = await moddle.fromXML(XML);

    expect(warnings).toEqual([]);

    const process = rootElement.rootElements[0];
    const tags = process.extensionElements.values.find((v) => v.$type === 'urban:Tags');

    expect(tags.tag).toEqual([ 'finance', 'commande' ]);

    const { xml } = await moddle.toXML(rootElement);

    expect(xml).toContain('<urban:tags><urban:tag>finance</urban:tag><urban:tag>commande</urban:tag></urban:tags>');
    expect(xml).toContain('<urban:reference cle="BOUTIQUE" type="application" />');
  });

  it('keeps an empty container, which means "no tags" for the host', async () => {
    const moddle = new BpmnModdle({ urban: urbanModdle });
    const empty = XML.replace(/<urban:tags>.*<\/urban:tags>/, '<urban:tags />');

    const { rootElement, warnings } = await moddle.fromXML(empty);

    expect(warnings).toEqual([]);

    const { xml } = await moddle.toXML(rootElement);

    expect(xml).toContain('<urban:tags />');
  });

});
