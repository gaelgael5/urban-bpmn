import { describe, it, expect, afterEach } from 'vitest';

import { UrbanBpmnEditor } from '../../src/index.ts';

// The host stores the tags of a process in its extension elements; the
// editor neither shows nor edits them, but must give them back on save().
const TAGGED_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:urban="https://github.com/gaelgael5/urban-bpmn/schema/1.0"
                  id="Definitions_tags"
                  targetNamespace="http://example.com/bpmn">
  <bpmn:process id="Process_tags" isExecutable="false">
    <bpmn:extensionElements>
      <urban:tags><urban:tag>finance</urban:tag><urban:tag>commande</urban:tag></urban:tags>
    </bpmn:extensionElements>
    <bpmn:startEvent id="Start_tags" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_tags">
    <bpmndi:BPMNPlane id="BPMNPlane_tags" bpmnElement="Process_tags">
      <bpmndi:BPMNShape id="Start_tags_di" bpmnElement="Start_tags">
        <dc:Bounds x="200" y="100" width="36" height="36" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

describe('tags de l\'hôte', () => {

  let container, editor;

  afterEach(() => {
    editor.destroy();
    container.remove();
  });

  it('les garde à l\'ouverture et les rend au save()', async () => {
    container = document.createElement('div');
    container.style.width = '800px';
    container.style.height = '400px';
    document.body.appendChild(container);

    editor = new UrbanBpmnEditor({ container });

    const { warnings } = await editor.load(TAGGED_XML);

    expect(warnings).toEqual([]);

    const { xml } = await editor.save();

    expect(xml).toContain('<urban:tag>finance</urban:tag>');
    expect(xml).toContain('<urban:tag>commande</urban:tag>');
  });

});
