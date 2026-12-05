import { describe, it, expect, afterEach } from 'vitest';

import { completeLayout } from '../../src/index.ts';

import referenceXml from '../fixtures/export-reference.bpmn?raw';

const NS = {
  bpmn: 'http://www.omg.org/spec/BPMN/20100524/MODEL',
  bpmndi: 'http://www.omg.org/spec/BPMN/20100524/DI',
  dc: 'http://www.omg.org/spec/DD/20100524/DC',
  di: 'http://www.omg.org/spec/DD/20100524/DI'
};

const HEAD = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${ NS.bpmn }" xmlns:bpmndi="${ NS.bpmndi }" xmlns:dc="${ NS.dc }" xmlns:di="${ NS.di }"
                  id="Definitions_1" targetNamespace="https://github.com/gaelgael5/urban-bpmn/schema/1.0">`;

const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');

/** Shape bounds by semantic id. */
function shapes(xml) {
  const result = {};

  for (const shape of Array.from(parse(xml).getElementsByTagNameNS(NS.bpmndi, 'BPMNShape'))) {
    const b = shape.getElementsByTagNameNS(NS.dc, 'Bounds')[0];

    result[shape.getAttribute('bpmnElement')] = {
      x: Number(b.getAttribute('x')),
      y: Number(b.getAttribute('y')),
      width: Number(b.getAttribute('width')),
      height: Number(b.getAttribute('height'))
    };
  }

  return result;
}

/** Edge waypoints by semantic id. */
function edges(xml) {
  const result = {};

  for (const edge of Array.from(parse(xml).getElementsByTagNameNS(NS.bpmndi, 'BPMNEdge'))) {
    result[edge.getAttribute('bpmnElement')] = Array.from(edge.getElementsByTagNameNS(NS.di, 'waypoint'))
      .map((p) => ({ x: Number(p.getAttribute('x')), y: Number(p.getAttribute('y')) }));
  }

  return result;
}

/** The logic: every BPMN element with its id, type and references. */
function semantic(xml) {
  return Array.from(parse(xml).getElementsByTagNameNS(NS.bpmn, '*'))
    .map((e) => [ e.localName, e.getAttribute('id'), e.getAttribute('sourceRef'), e.getAttribute('targetRef'),
      e.getAttribute('name'), e.localName === 'flowNodeRef' ? e.textContent : null ].join('|'))
    .sort();
}

const centre = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

const inside = (inner, outer) => inner.x >= outer.x && inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// a process written without any drawing, as an AI would produce it
const LANES = `${ HEAD }
  <bpmn:collaboration id="Collab"><bpmn:participant id="Pool" name="Vente" processRef="Process" /></bpmn:collaboration>
  <bpmn:process id="Process" name="Traiter une commande">
    <bpmn:laneSet id="LaneSet">
      <bpmn:lane id="Lane_client" name="Client">
        <bpmn:flowNodeRef>Start</bpmn:flowNodeRef><bpmn:flowNodeRef>Order</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_rejected</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_sales" name="Ventes">
        <bpmn:flowNodeRef>Check</bpmn:flowNodeRef><bpmn:flowNodeRef>Valid</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Fix</bpmn:flowNodeRef><bpmn:flowNodeRef>Ship</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>Late</bpmn:flowNodeRef><bpmn:flowNodeRef>Remind</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>End_shipped</bpmn:flowNodeRef>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="Start" name="Commande reçue" />
    <bpmn:userTask id="Order" name="Passer la commande" />
    <bpmn:serviceTask id="Check" name="Vérifier">
      <bpmn:dataOutputAssociation id="Assoc_out"><bpmn:targetRef>Data_order</bpmn:targetRef></bpmn:dataOutputAssociation>
    </bpmn:serviceTask>
    <bpmn:exclusiveGateway id="Valid" name="Valide ?" />
    <bpmn:task id="Fix" name="Corriger" />
    <bpmn:manualTask id="Ship" name="Expédier" />
    <bpmn:boundaryEvent id="Late" name="48 h" attachedToRef="Ship" />
    <bpmn:task id="Remind" name="Relancer" />
    <bpmn:endEvent id="End_shipped" name="Expédiée" />
    <bpmn:endEvent id="End_rejected" name="Refusée" />
    <bpmn:dataObjectReference id="Data_order" name="Commande" dataObjectRef="DataObject_order" />
    <bpmn:dataObject id="DataObject_order" />
    <bpmn:sequenceFlow id="F1" sourceRef="Start" targetRef="Order" />
    <bpmn:sequenceFlow id="F2" sourceRef="Order" targetRef="Check" />
    <bpmn:sequenceFlow id="F3" sourceRef="Check" targetRef="Valid" />
    <bpmn:sequenceFlow id="F4" name="oui" sourceRef="Valid" targetRef="Ship" />
    <bpmn:sequenceFlow id="F5" name="non" sourceRef="Valid" targetRef="Fix" />
    <bpmn:sequenceFlow id="F6" sourceRef="Fix" targetRef="Check" />
    <bpmn:sequenceFlow id="F7" sourceRef="Ship" targetRef="End_shipped" />
    <bpmn:sequenceFlow id="F8" sourceRef="Late" targetRef="Remind" />
    <bpmn:sequenceFlow id="F9" sourceRef="Remind" targetRef="End_shipped" />
    <bpmn:sequenceFlow id="F10" sourceRef="Order" targetRef="End_rejected" />
  </bpmn:process>
</bpmn:definitions>`;

const BLACK_BOX = `${ HEAD }
  <bpmn:collaboration id="Collab">
    <bpmn:participant id="Pool_shop" name="Boutique" processRef="Process" />
    <bpmn:participant id="Pool_customer" name="Client" />
    <bpmn:messageFlow id="M1" name="commande" sourceRef="Pool_customer" targetRef="Receive" />
  </bpmn:collaboration>
  <bpmn:process id="Process">
    <bpmn:startEvent id="Receive" />
    <bpmn:task id="Handle" name="Traiter" />
    <bpmn:endEvent id="Done" />
    <bpmn:sequenceFlow id="F1" sourceRef="Receive" targetRef="Handle" />
    <bpmn:sequenceFlow id="F2" sourceRef="Handle" targetRef="Done" />
  </bpmn:process>
</bpmn:definitions>`;

/** A drawn A and C (centres 100,100 and 400,300) with undrawn elements between them. */
function partial(between, extraFlows = '') {
  const middle = between.map((id) => `<bpmn:task id="${ id }" name="${ id }" />`).join('');
  const chain = [ 'A', ...between, 'C' ];
  const flows = chain.slice(1).map((id, i) =>
    `<bpmn:sequenceFlow id="F_${ chain[i] }_${ id }" sourceRef="${ chain[i] }" targetRef="${ id }" />`).join('');

  return `${ HEAD }
  <bpmn:process id="P">
    <bpmn:task id="A" name="A" />${ middle }<bpmn:task id="C" name="C" />
    ${ flows }${ extraFlows }
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="P">
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="50" y="60" width="100" height="80" /></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="C_di" bpmnElement="C"><dc:Bounds x="350" y="260" width="100" height="80" /></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

const cleanups = [];

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

function attached() {
  const element = document.createElement('urban-bpmn');
  element.style.cssText = 'display: block; width: 1000px; height: 600px';
  document.body.appendChild(element);
  cleanups.push(() => element.remove());

  return element;
}

describe('mise en page complète d\'un processus sans dessin', () => {

  it('chaque élément dans la bande de son couloir, de gauche à droite, sans chevauchement', async () => {
    const { xml, layout } = await completeLayout(LANES);
    const s = shapes(xml);

    expect(layout.mode).toBe('full');

    for (const id of [ 'Start', 'Order', 'End_rejected' ]) {
      expect(inside(s[id], s.Lane_client), id).toBe(true);
    }

    for (const id of [ 'Check', 'Valid', 'Fix', 'Ship', 'Remind', 'End_shipped' ]) {
      expect(inside(s[id], s.Lane_sales), id).toBe(true);
    }

    for (const id of [ 'Lane_client', 'Lane_sales' ]) {
      expect(inside(s[id], s.Pool), id).toBe(true);
    }

    // le début à gauche, les fins à droite
    const xs = Object.entries(s).filter(([ id ]) => !/Lane|Pool|Data|Late/.test(id)).map(([ , b ]) => centre(b).x);

    expect(centre(s.Start).x).toBe(Math.min(...xs));
    expect(centre(s.End_shipped).x).toBe(Math.max(...xs));

    // aucune forme n'en chevauche une autre (l'événement de bord est sur son activité)
    const boxes = Object.entries(s).filter(([ id ]) => !/Lane|Pool|Late/.test(id));

    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(overlap(boxes[i][1], boxes[j][1]), `${ boxes[i][0]} / ${ boxes[j][0]}`).toBe(false);
      }
    }
  });

  it('passerelle, boucle et événement de bord lisibles', async () => {
    const { xml } = await completeLayout(LANES);
    const s = shapes(xml), e = edges(xml);

    // les deux branches de la passerelle sur deux lignes distinctes
    expect(centre(s.Ship).y).not.toBe(centre(s.Fix).y);

    // les flux en avant vont vers la droite : la boucle ne fait rien reculer
    for (const [ source, target ] of [ [ 'Start', 'Order' ], [ 'Order', 'Check' ], [ 'Check', 'Valid' ],
      [ 'Valid', 'Ship' ], [ 'Valid', 'Fix' ], [ 'Ship', 'End_shipped' ] ]) {
      expect(centre(s[target]).x, `${ source } → ${ target }`).toBeGreaterThan(centre(s[source]).x);
    }

    // la boucle Corriger → Vérifier est tracée
    expect(e.F6.length).toBeGreaterThanOrEqual(2);

    // l'événement de bord est centré sur le bord bas de son activité
    expect(centre(s.Late).y).toBe(s.Ship.y + s.Ship.height);
    expect(centre(s.Late).x).toBeGreaterThan(s.Ship.x);
    expect(centre(s.Late).x).toBeLessThan(s.Ship.x + s.Ship.width);

    // tous les flux de séquence sont tracés
    for (let i = 1; i <= 10; i++) {
      expect(e[`F${ i }`], `F${ i }`).toBeTruthy();
    }
  });

  it('objet de données posé près de sa tâche, association tracée', async () => {
    const { xml } = await completeLayout(LANES);
    const s = shapes(xml), e = edges(xml);

    expect(centre(s.Data_order).x).toBe(centre(s.Check).x);
    expect(s.Data_order.y).toBeGreaterThan(s.Check.y + s.Check.height);
    expect(s.Data_order.y - (s.Check.y + s.Check.height)).toBeLessThan(80);
    expect(e.Assoc_out.length).toBeGreaterThanOrEqual(2);
  });

  it('deux piscines dont une boîte noire, flux de message tracé', async () => {
    const { xml, layout } = await completeLayout(BLACK_BOX);
    const s = shapes(xml), e = edges(xml);

    expect(layout.mode).toBe('full');
    expect(s.Pool_shop).toBeTruthy();
    expect(s.Pool_customer).toBeTruthy();
    expect(overlap(s.Pool_shop, s.Pool_customer)).toBe(false);

    for (const id of [ 'Receive', 'Handle', 'Done' ]) {
      expect(inside(s[id], s.Pool_shop), id).toBe(true);
    }

    expect(e.M1.length).toBeGreaterThanOrEqual(2);
  });

  it('la logique est intacte : mêmes éléments, mêmes liens', async () => {
    for (const input of [ LANES, BLACK_BOX ]) {
      const { xml } = await completeLayout(input);

      expect(semantic(xml)).toEqual(semantic(input));
    }
  });

  it('déterministe : même fichier, même dessin', async () => {
    const first = await completeLayout(LANES);
    const second = await completeLayout(LANES);

    expect(second.xml).toBe(first.xml);
  });

  it('un fichier déjà dessiné est rendu inchangé, octet pour octet', async () => {
    const { xml, layout } = await completeLayout(referenceXml);

    expect(layout).toEqual({ mode: 'none', placed: [] });
    expect(xml).toBe(referenceXml);
  });

  it('s\'ouvre dans l\'éditeur ; l\'hôte est informé sans événement changed', async () => {
    const element = attached();
    const events = [];

    element.addEventListener('changed', () => events.push('changed'));
    element.addEventListener('import-done', (event) => events.push(event.detail.layout.mode));

    const { layout } = await element.loadXml(LANES);

    expect(layout.mode).toBe('full');
    expect(layout.placed).toEqual(expect.arrayContaining([ 'Pool', 'Lane_client', 'Start', 'F1', 'Assoc_out' ]));
    expect(events).toEqual([ 'full' ]);

    for (const id of [ 'Pool', 'Lane_sales', 'Ship', 'Late', 'Data_order', 'F8' ]) {
      expect(element.shadowRoot.querySelector(`[data-element-id="${ id }"]`), id).toBeTruthy();
    }

    // save() rend le XML avec le dessin ajouté
    const { xml } = await element.save();

    expect(Object.keys(shapes(xml))).toEqual(expect.arrayContaining([ 'Pool', 'Start', 'End_shipped' ]));
  });

  it('exports d\'un élément jamais attaché : le processus mis en page est dessiné', async () => {
    const element = document.createElement('urban-bpmn');

    await element.loadXml(LANES);

    const svg = await element.exportDiagram({ format: 'svg' });

    expect(svg.counts.skipped).toEqual({});
    expect(svg.counts.exported).toMatchObject({ participant: 1, lane: 2, task: 5, gateway: 1, event: 4, data: 1 });

    const visible = attached();

    await visible.loadXml(LANES);

    expect((await visible.exportDiagram({ format: 'svg' })).content).toBe(svg.content);
    expect((await visible.save()).xml).toBe((await element.save()).xml);
  });
});

describe('élément sans position au milieu de son prédécesseur et de son successeur', () => {

  it('une tâche entre A (100, 100) et C (400, 300) : centre en (250, 200), flux tracés', async () => {
    const { xml, layout } = await completeLayout(partial([ 'B' ]));
    const s = shapes(xml), e = edges(xml);

    expect(layout).toEqual({ mode: 'partial', placed: [ 'B', 'F_A_B', 'F_B_C' ] });
    expect(centre(s.B)).toEqual({ x: 250, y: 200 });
    expect(s.B).toEqual({ x: 200, y: 160, width: 100, height: 80 });
    expect(e.F_A_B).toBeTruthy();
    expect(e.F_B_C).toBeTruthy();
  });

  it('les éléments déjà dessinés ne bougent pas ; la logique est intacte', async () => {
    const input = partial([ 'B' ]);
    const { xml } = await completeLayout(input);
    const s = shapes(xml);

    expect(s.A).toEqual({ x: 50, y: 60, width: 100, height: 80 });
    expect(s.C).toEqual({ x: 350, y: 260, width: 100, height: 80 });
    expect(semantic(xml)).toEqual(semantic(input));
  });

  it('deux tâches consécutives : au tiers et aux deux tiers du segment', async () => {
    const { xml } = await completeLayout(partial([ 'B1', 'B2' ]));
    const s = shapes(xml);

    expect(centre(s.B1).x).toBe(200);
    expect(centre(s.B1).y).toBeCloseTo(100 + 200 / 3, 9);
    expect(centre(s.B2).x).toBe(300);
    expect(centre(s.B2).y).toBeCloseTo(100 + 400 / 3, 9);
  });

  it('un seul voisin dessiné : un pas après le prédécesseur, ou avant le successeur', async () => {
    const after = `${ HEAD }
  <bpmn:process id="P">
    <bpmn:task id="A" /><bpmn:endEvent id="End" />
    <bpmn:startEvent id="Start" /><bpmn:task id="C" />
    <bpmn:sequenceFlow id="F1" sourceRef="A" targetRef="End" />
    <bpmn:sequenceFlow id="F2" sourceRef="Start" targetRef="C" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="PL" bpmnElement="P">
    <bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="50" y="60" width="100" height="80" /></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="C_di" bpmnElement="C"><dc:Bounds x="350" y="260" width="100" height="80" /></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

    const s = shapes((await completeLayout(after)).xml);

    // la fin, un pas à droite de A, même hauteur
    expect(centre(s.End)).toEqual({ x: 100 + 150, y: 100 });

    // le début, un pas à gauche de C, même hauteur
    expect(centre(s.Start)).toEqual({ x: 400 - 150, y: 300 });
  });

  it('même résultat dans l\'éditeur, à l\'export et pour un élément jamais attaché', async () => {
    const input = partial([ 'B' ]);

    const visible = attached();
    await visible.loadXml(input);

    const shape = visible.editor.getDiagram().get('elementRegistry').get('B');

    expect([ shape.x, shape.y, shape.width, shape.height ]).toEqual([ 200, 160, 100, 80 ]);

    const never = document.createElement('urban-bpmn');
    await never.loadXml(input);

    expect((await never.save()).xml).toBe((await visible.save()).xml);
    expect((await never.exportDiagram({ format: 'svg' })).content)
      .toBe((await visible.exportDiagram({ format: 'svg' })).content);
  });
});
