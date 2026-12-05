import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';

import '../../src/index.ts';

import declared from '../../src/export/capabilities.json';
import pkg from '../../package.json';

import referenceXml from '../fixtures/export-reference.bpmn?raw';

const EMPTY_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  id="Definitions_vide" targetNamespace="https://github.com/gaelgael5/urban-bpmn/schema/1.0">
  <bpmn:process id="Process_vide" name="Processus sans rien" isExecutable="false" />
  <bpmndi:BPMNDiagram id="BPMNDiagram_vide">
    <bpmndi:BPMNPlane id="BPMNPlane_vide" bpmnElement="Process_vide" />
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

// a task without diagram interchange (as a generator may produce)
const UNDRAWN_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  id="Definitions_sans_di" targetNamespace="https://github.com/gaelgael5/urban-bpmn/schema/1.0">
  <bpmn:process id="Process_sans_di" isExecutable="false">
    <bpmn:startEvent id="Start_1" />
    <bpmn:task id="Task_sans_dessin" name="Sans dessin" />
    <bpmn:dataObjectReference id="Data_seul" name="Isolé" dataObjectRef="DataObject_seul" />
    <bpmn:dataObject id="DataObject_seul" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_sans_di">
    <bpmndi:BPMNPlane id="BPMNPlane_sans_di" bpmnElement="Process_sans_di">
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1">
        <dc:Bounds x="100" y="100" width="36" height="36" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const VISIBLE = 'display: block; width: 900px; height: 500px';

const cleanups = [];

function attached(style = VISIBLE) {
  const element = document.createElement('urban-bpmn');
  element.style.cssText = style;
  document.body.appendChild(element);
  cleanups.push(() => element.remove());

  return element;
}

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }

  throw new Error('la promesse aurait dû être rejetée');
}

function parseSvg(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');

  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);

  return doc;
}

function pngSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  return { width: view.getUint32(16), height: view.getUint32(20), colorType: bytes[25] };
}

async function pixels(bytes) {
  const bitmap = await createImageBitmap(new Blob([ bytes ], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');

  context.drawImage(bitmap, 0, 0);

  return context.getImageData(0, 0, bitmap.width, bitmap.height);
}

/** Serialization of a node, without the namespace noise and the random ids. */
function normalized(node) {
  return new XMLSerializer().serializeToString(node)
    .replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '')
    .replace(/ id="[^"]*"/g, '')
    .replace(/url\((&quot;|['"])?#[^)]*\)/g, 'url(#)');
}

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

describe('getExportCapabilities', () => {

  it('répond avant tout chargement, sans être attaché, comme le fichier du paquet', async () => {
    const element = document.createElement('urban-bpmn');

    const capabilities = await element.getExportCapabilities();

    expect(capabilities).toEqual({
      standard: declared.standard,
      component: { name: pkg.name, version: pkg.version },
      formats: declared.formats
    });

    expect(capabilities.standard).toBe('1');
    expect(capabilities.formats.map((f) => f.id)).toEqual(expect.arrayContaining([ 'svg', 'png', 'bpmn' ]));

    // une copie : la modifier ne change pas la suivante
    capabilities.formats.length = 0;
    expect((await element.getExportCapabilities()).formats.length).toBeGreaterThan(0);
  });
});

describe('export du processus de référence', () => {

  let element, svgResult, svgText;

  beforeAll(async () => {
    element = document.createElement('urban-bpmn');
    element.style.cssText = VISIBLE;
    document.body.appendChild(element);

    await element.loadXml(referenceXml);

    svgResult = await element.exportDiagram({ format: 'svg' });
    svgText = svgResult.content;
  });

  afterAll(() => element.remove());

  it('SVG autonome : en-tête, dimensions du modèle, styles en ligne, aucune référence externe', () => {
    expect(svgResult).toMatchObject({
      format: 'svg',
      genre: 'bpmn',
      version: '1.1',
      mediaType: 'image/svg+xml',
      filename: 'traiter-une-commande-en-ligne.svg'
    });

    expect(svgText.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg')).toBe(true);

    const root = parseSvg(svgText).documentElement;
    const width = Number(root.getAttribute('width'));
    const height = Number(root.getAttribute('height'));
    const viewBox = root.getAttribute('viewBox').split(' ').map(Number);

    expect(root.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(root.getAttribute('version')).toBe('1.1');

    // le dessin va de la piscine (100,60 → 1000,360) plus la marge de 20
    expect([ width, height ]).toEqual([ 940, 340 ]);
    expect(viewBox).toEqual([ 80, 40, 940, 340 ]);

    expect(svgText).not.toContain('var(--');
    expect(svgText).not.toMatch(/href="(?!#)/);
    expect(svgText).not.toMatch(/url\((?!#)/);

    for (const family of svgText.matchAll(/font-family:\s*([^;"]+)/g)) {
      expect(family[1].trim()).toMatch(/(sans-serif|serif|monospace)$/);
    }

    expect(svgText).not.toMatch(/font-family:[^;"]*bpmn/);

    // les libellés sont découpés en lignes (<tspan>)
    const text = Array.from(parseSvg(svgText).querySelectorAll('text'))
      .map((node) => node.textContent).join(' ');

    expect(text).toContain('Passer la');
    expect(text).toContain('montant > 0');
  });

  it('SVG sans artefact d\'interaction, identifiants valides et tous résolus', () => {
    const doc = parseSvg(svgText);

    expect(doc.querySelector('.djs-hit, .djs-outline, .djs-dragger, .djs-resizer')).toBeNull();

    const ids = Array.from(doc.querySelectorAll('[id]')).map((node) => node.id);

    expect(ids.length).toBeGreaterThan(0);

    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z_][\w.-]*$/);
    }

    for (const reference of svgText.matchAll(/url\(#([^)]+)\)/g)) {
      expect(ids).toContain(reference[1]);
    }

    // marqueurs (flèches) présents dans le fichier
    expect(doc.querySelectorAll('marker').length).toBeGreaterThan(0);
  });

  it('SVG identique à l\'écran : chaque élément dessiné comme dans l\'éditeur', () => {
    const diagram = element.editor.getDiagram();
    const registry = diagram.get('elementRegistry');
    const root = diagram.get('canvas').getRootElement();
    const doc = parseSvg(svgText);

    const onScreen = registry.filter((e) => e !== root);
    const exportedIds = new Set(Array.from(doc.querySelectorAll('[data-element-id]'))
      .map((node) => node.getAttribute('data-element-id')));

    // les éléments, et la racine que porte le calque
    expect(exportedIds).toEqual(new Set([ root.id, ...onScreen.map((e) => e.id) ]));

    for (const shape of onScreen) {
      const screenVisual = registry.getGraphics(shape).querySelector('.djs-visual');
      const exportVisual = doc.querySelector(`[data-element-id="${ shape.id }"] > .djs-visual`);

      expect(normalized(exportVisual), shape.id).toBe(normalized(screenVisual));
    }
  });

  it('SVG qui s\'ouvre seul, à sa taille', async () => {
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);

    await image.decode();

    expect([ image.naturalWidth, image.naturalHeight ]).toEqual([ 940, 340 ]);
  });

  it('comptes : ce qui est dessiné, par catégorie', () => {
    expect(svgResult.counts).toEqual({
      exported: { participant: 1, lane: 2, task: 3, gateway: 1, event: 3, flow: 6 },
      skipped: {}
    });
    expect(svgResult.warnings).toEqual([]);
  });

  it('PNG : image valide, dimensions = dessin × densité, fond blanc par défaut', async () => {
    const result = await element.exportDiagram({ format: 'png' });

    expect(result).toMatchObject({
      format: 'png',
      genre: 'bpmn',
      version: '1.2',
      mediaType: 'image/png',
      filename: 'traiter-une-commande-en-ligne.png'
    });

    const bytes = result.content;

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes.slice(0, 8))).toEqual([ 137, 80, 78, 71, 13, 10, 26, 10 ]);
    expect(pngSize(bytes)).toMatchObject({ width: 940 * 2, height: 340 * 2 });

    const image = await pixels(bytes);

    // coin : fond blanc opaque
    expect(Array.from(image.data.slice(0, 4))).toEqual([ 255, 255, 255, 255 ]);

    // le dessin est là (traits sombres)
    let dark = 0;

    for (let i = 0; i < image.data.length; i += 4) {
      if (image.data[i] < 100 && image.data[i + 3] > 200) {
        dark++;
      }
    }

    expect(dark).toBeGreaterThan(1000);

    const triple = await element.exportDiagram({ format: 'png', options: { scale: 3 } });

    expect(pngSize(triple.content)).toMatchObject({ width: 940 * 3, height: 340 * 3 });
  });

  it('PNG transparent : canal alpha', async () => {
    const result = await element.exportDiagram({ format: 'png', options: { background: 'transparent' } });

    expect([ 4, 6 ]).toContain(pngSize(result.content).colorType);

    const image = await pixels(result.content);

    expect(image.data[3]).toBe(0);
  });

  it('PNG et SVG déterministes : deux appels, mêmes octets', async () => {
    const first = await element.exportDiagram({ format: 'png' });
    const second = await element.exportDiagram({ format: 'png' });

    expect(Array.from(second.content)).toEqual(Array.from(first.content));
    expect((await element.exportDiagram({ format: 'svg' })).content).toBe(svgText);
  });

  it('densité hors bornes refusée', async () => {
    for (const scale of [ 0.5, 5 ]) {
      const error = await rejection(element.exportDiagram({ format: 'png', options: { scale } }));

      expect(error.name).toBe('ExportError');
      expect(error.code).toBe('EXPORT_OPTION_INVALID');
    }
  });

  it('BPMN : le XML de save(), relu sans perte', async () => {
    const result = await element.exportDiagram({ format: 'bpmn' });
    const saved = await element.save();

    expect(result).toMatchObject({
      format: 'bpmn',
      genre: 'process',
      version: '2.0',
      mediaType: 'application/xml',
      filename: 'traiter-une-commande-en-ligne.bpmn'
    });
    expect(result.content).toBe(saved.xml);

    const reread = attached();

    await reread.loadXml(result.content);

    expect((await reread.exportDiagram({ format: 'bpmn' })).content).toBe(result.content);
    expect((await reread.exportDiagram({ format: 'svg' })).content).toBe(svgText);
  });

  it('même SVG et même PNG : jamais attaché, masqué, display:none, hors écran', async () => {
    const png = (await element.exportDiagram({ format: 'png' })).content;

    const never = document.createElement('urban-bpmn');
    await never.loadXml(referenceXml);

    const hidden = attached(`${ VISIBLE }; visibility: hidden`);
    await hidden.loadXml(referenceXml);

    const none = attached('display: none');
    await none.loadXml(referenceXml);

    const offscreen = attached('position: fixed; left: -20000px; top: 0; width: 1200px; height: 800px');
    await offscreen.loadXml(referenceXml);

    for (const other of [ never, hidden, none, offscreen ]) {
      expect((await other.exportDiagram({ format: 'svg' })).content).toBe(svgText);
      expect(Array.from((await other.exportDiagram({ format: 'png' })).content)).toEqual(Array.from(png));
      expect((await other.exportDiagram({ format: 'bpmn' })).content).toBe((await element.save()).xml);
    }

    // le document chargé hors page s'affiche quand l'élément y entre
    document.body.appendChild(never);
    cleanups.push(() => never.remove());

    await vi.waitFor(() => {
      if (!never.shadowRoot?.querySelector('[data-element-id="Task_passer"]')) {
        throw new Error('pas encore affiché');
      }
    });
  });

  it('aucun effet de bord : sélection, zoom, défilement, aucun événement changed', async () => {
    const diagram = element.editor.getDiagram();
    const canvas = diagram.get('canvas');
    const selection = diagram.get('selection');

    selection.select(diagram.get('elementRegistry').get('Task_stock'));
    canvas.zoom(1.3);
    canvas.scroll({ dx: -40, dy: 25 });

    const viewbox = { ...canvas.viewbox() };
    const changed = vi.fn();
    element.addEventListener('changed', changed);

    for (const format of [ 'svg', 'png', 'bpmn' ]) {
      await element.exportDiagram({ format });
    }

    element.removeEventListener('changed', changed);

    expect(changed).not.toHaveBeenCalled();
    expect(selection.get().map((e) => e.id)).toEqual([ 'Task_stock' ]);

    const after = canvas.viewbox();

    expect([ after.x, after.y, after.scale ]).toEqual([ viewbox.x, viewbox.y, viewbox.scale ]);
  });

  it('exportSvg() est le raccourci de exportDiagram({ format: \'svg\' })', async () => {
    expect(await element.exportSvg()).toBe(svgText);
  });
});

describe('export — cas limites', () => {

  it('processus vide : fichiers valides, compteurs à zéro, EXPORT_EMPTY', async () => {
    const element = attached();

    await element.loadXml(EMPTY_XML);

    const svg = await element.exportDiagram({ format: 'svg' });

    expect(svg.content).toContain('Processus vide');
    expect(svg.counts).toEqual({ exported: {}, skipped: {} });
    expect(svg.warnings.map((w) => w.code)).toEqual([ 'EXPORT_EMPTY' ]);
    expect(svg.filename).toBe('processus-sans-rien.svg');

    const root = parseSvg(svg.content).documentElement;

    expect(Number(root.getAttribute('width'))).toBeGreaterThan(0);

    const png = await element.exportDiagram({ format: 'png' });

    expect(Array.from(png.content.slice(0, 4))).toEqual([ 137, 80, 78, 71 ]);
    expect(png.warnings.map((w) => w.code)).toEqual([ 'EXPORT_EMPTY' ]);

    const bpmn = await element.exportDiagram({ format: 'bpmn' });

    expect(bpmn.content).toContain('Process_vide');
    expect(bpmn.warnings.map((w) => w.code)).toEqual([ 'EXPORT_EMPTY' ]);
  });

  it('aucun processus chargé : EXPORT_NO_DOCUMENT, attaché ou non', async () => {
    for (const element of [ attached(), document.createElement('urban-bpmn') ]) {
      const error = await rejection(element.exportDiagram({ format: 'svg' }));

      expect(error.name).toBe('ExportError');
      expect(error.code).toBe('EXPORT_NO_DOCUMENT');
    }
  });

  it('format, genre, version ou option inconnus : refusés, jamais remplacés', async () => {
    const element = document.createElement('urban-bpmn');

    await element.loadXml(referenceXml);

    const cases = [
      [ { format: 'gif' }, 'EXPORT_FORMAT_UNKNOWN', [ 'svg', 'png', 'bpmn', 'mermaid', 'plantuml' ] ],
      [ { format: 'svg', genre: 'archimate' }, 'EXPORT_GENRE_UNKNOWN', [ 'bpmn' ] ],
      [ { format: 'bpmn', version: '1.0' }, 'EXPORT_VERSION_UNKNOWN', [ '2.0' ] ],
      [ { format: 'svg', options: { scale: 2 } }, 'EXPORT_OPTION_INVALID', [ 'margin', 'background' ] ],
      [ { format: 'svg', options: { margin: '20' } }, 'EXPORT_OPTION_INVALID' ],
      [ { format: 'png', options: { background: 'pas-une-couleur' } }, 'EXPORT_OPTION_INVALID' ]
    ];

    for (const [ request, code, accepted ] of cases) {
      const error = await rejection(element.exportDiagram(request));

      expect(error.name, JSON.stringify(request)).toBe('ExportError');
      expect(error.code, JSON.stringify(request)).toBe(code);

      if (accepted) {
        expect(error.detail.accepted).toEqual(expect.arrayContaining(accepted));
      }
    }
  });

  it('nom de fichier : slug du nom du processus, sinon de son identifiant', async () => {
    const element = document.createElement('urban-bpmn');

    await element.loadXml();

    const result = await element.exportDiagram({ format: 'bpmn' });

    expect(result.filename).toBe('process-nouveau.bpmn');
  });

  it('élément sans dessin : placé par la mise en page, sinon compté et signalé', async () => {
    const element = document.createElement('urban-bpmn');

    const { layout } = await element.loadXml(UNDRAWN_XML);

    // la tâche sans dessin est placée ; l'objet de données isolé ne l'est pas
    expect(layout).toEqual({ mode: 'partial', placed: [ 'Task_sans_dessin' ] });

    const result = await element.exportDiagram({ format: 'svg' });

    expect(result.counts.exported).toEqual({ event: 1, task: 1 });
    expect(result.counts.skipped).toEqual({ undrawn: 1 });
    expect(result.warnings.map((w) => w.code)).toEqual([ 'EXPORT_OMITTED' ]);
  });
});
