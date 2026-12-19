import { describe, it, expect, afterEach } from 'vitest';

import { UrbanBpmnEditor } from '../../src/index.ts';

// A collaboration whose process is attached to a host object: the process
// is not a shape, so the panel shows its reference under the diagram.
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  xmlns:urban="https://github.com/gaelgael5/urban-bpmn/schema/1.0"
                  id="Definitions_collab"
                  targetNamespace="http://example.com/bpmn">
  <bpmn:collaboration id="Collab">
    <bpmn:participant id="Pool" name="Librairie" processRef="Process_vente" />
  </bpmn:collaboration>
  <bpmn:process id="Process_vente" name="Vente en ligne" isExecutable="false">
    <bpmn:extensionElements>
      <urban:reference cle="VENTE" type="processus-metier" />
    </bpmn:extensionElements>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane id="Plane" bpmnElement="Collab">
      <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="true">
        <dc:Bounds x="100" y="60" width="600" height="250" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

describe('référence du processus d\'une collaboration', () => {

  let container, editor;

  afterEach(() => {
    editor.destroy();
    container.remove();
  });

  it('est affichée sous « Diagramme » quand rien n\'est sélectionné', async () => {
    container = document.createElement('div');
    container.style.width = '1000px';
    container.style.height = '600px';
    document.body.appendChild(container);

    editor = new UrbanBpmnEditor({ container });
    await editor.load(XML);

    const value = container.querySelector('.ub-prop-processus-reference');

    expect(value).not.toBeNull();
    expect(value.textContent).toBe('VENTE (processus-metier)');
    expect(container.querySelector('.ub-prop-processus-bloc').textContent)
      .toContain('Processus « Vente en ligne »');
  });

});
