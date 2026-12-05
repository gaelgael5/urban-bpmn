/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The pure export function of the urban-* export standard (§2.5): a
 * BPMN 2.0 XML in, an export out — no element, no display. The
 * `<urban-bpmn>` element's `exportDiagram()` calls it with the XML its
 * `save()` returns.
 */

import { resolveRequest } from './capabilities.ts';

import {
  countByCategory,
  drawingSvg,
  drawnElements,
  importDetached,
  rasterize
} from './drawing.ts';

import { readGraph } from './graph.ts';
import { processToMermaid } from './mermaid.ts';
import { processToPlantuml } from './plantuml.ts';

import {
  ExportError,
  type ExportRequest,
  type ExportResult,
  type ExportWarning
} from './types.ts';

const BPMN_NS = 'http://www.omg.org/spec/BPMN/20100524/MODEL';

/** Export category of each counted BPMN element, by local name. */
const CATEGORY: Record<string, string> = {
  task: 'task', userTask: 'task', serviceTask: 'task', sendTask: 'task',
  receiveTask: 'task', manualTask: 'task', businessRuleTask: 'task',
  scriptTask: 'task', callActivity: 'task', subProcess: 'task',
  transaction: 'task', adHocSubProcess: 'task',
  exclusiveGateway: 'gateway', inclusiveGateway: 'gateway', parallelGateway: 'gateway',
  complexGateway: 'gateway', eventBasedGateway: 'gateway',
  startEvent: 'event', endEvent: 'event', intermediateCatchEvent: 'event',
  intermediateThrowEvent: 'event', boundaryEvent: 'event',
  sequenceFlow: 'flow',
  messageFlow: 'message',
  participant: 'participant',
  lane: 'lane',
  dataObjectReference: 'data', dataStoreReference: 'data',
  textAnnotation: 'annotation', group: 'annotation',
  association: 'association', dataInputAssociation: 'association',
  dataOutputAssociation: 'association'
};

/** What makes a document non-empty. */
const CONTENT = new Set([ 'task', 'gateway', 'event', 'participant', 'data', 'annotation' ]);

/** Exports a BPMN 2.0 XML according to the standard request. */
export async function exportDocument(xml: string, request: ExportRequest): Promise<ExportResult> {
  const { format, genre, version, options } = resolveRequest(request);

  if (typeof xml !== 'string' || !xml.trim()) {
    throw new ExportError('EXPORT_NO_DOCUMENT', 'aucun processus à exporter');
  }

  const doc = parse(xml);
  const semantic = semanticCounts(doc);
  const empty = ![ ...CONTENT ].some((category) => semantic[category]);
  const warnings: ExportWarning[] = [];

  if (empty) {
    warnings.push({ code: 'EXPORT_EMPTY', message: 'le processus est vide' });
  }

  const result = (content: string | Uint8Array, counts: ExportResult['counts']): ExportResult => ({
    format: format.id,
    genre,
    version,
    mediaType: format.mediaType,
    filename: `${ slug(documentName(doc)) }.${ format.extension }`,
    content,
    counts,
    warnings
  });

  if (format.id === 'mermaid' || format.id === 'plantuml') {
    const graph = readGraph(xml);
    const out = format.id === 'mermaid'
      ? processToMermaid(graph)
      : processToPlantuml(graph, documentName(doc));

    for (const [ construct, n ] of Object.entries(out.losses)) {
      warnings.push(lossWarning(format.id, construct, n));
    }

    return result(out.text, { exported: out.exported, skipped: out.losses });
  }

  let viewer: any;

  try {
    viewer = await importDetached(xml);
  } catch (cause: any) {
    throw new ExportError('EXPORT_FAILED',
      `XML BPMN illisible : ${ cause?.message || cause }`, undefined, cause);
  }

  try {
    if (format.id === 'bpmn') {
      return result(xml, { exported: semantic, skipped: {} });
    }

    // svg and png: the drawing of the main diagram
    const drawn = drawnElements(viewer);
    const exported = countByCategory(drawn);
    const skipped: Record<string, number> = {};

    const total = (counts: Record<string, number>) =>
      Object.values(counts).reduce((sum, n) => sum + n, 0);

    const imported = total(countByCategory(viewer.get('elementRegistry').getAll()));
    const collapsed = imported - total(exported);
    const undrawn = total(semantic) - imported;

    if (collapsed > 0) {
      skipped.collapsedContent = collapsed;
      warnings.push({
        code: 'EXPORT_OMITTED',
        message: `${ collapsed } élément(s) de sous-processus repliés ne sont pas dessinés ` +
          '(chaque sous-processus replié a sa propre vue)'
      });
    }

    if (undrawn > 0) {
      skipped.undrawn = undrawn;
      warnings.push({
        code: 'EXPORT_OMITTED',
        message: `${ undrawn } élément(s) sans dessin dans le fichier (bpmndi) ne sont pas représentés`
      });
    }

    const drawing = drawingSvg(viewer, {
      margin: options.margin as number,
      background: options.background as string
    });

    if (format.id === 'svg') {
      return result(drawing.svg, { exported, skipped });
    }

    const png = await rasterize(drawing.svg, drawing.width, drawing.height, options.scale as number);

    return result(png, { exported, skipped });
  } finally {
    viewer.destroy();
  }
}

/**
 * The warning that goes with a counted loss of a text format: what was
 * rendered approximately (EXPORT_APPROXIMATED) or left out (EXPORT_OMITTED).
 */
function lossWarning(format: string, construct: string, n: number): ExportWarning {
  const approximated = (message: string) => ({ code: 'EXPORT_APPROXIMATED', message });
  const omitted = (message: string) => ({ code: 'EXPORT_OMITTED', message });

  switch (construct) {

    case 'boundary':
      return format === 'mermaid'
        ? approximated(`${ n } événement(s) de bord rendus en cercle relié en pointillé à leur activité`)
        : omitted(`${ n } événement(s) de bord absents`);

    case 'subprocess':
      return approximated(`${ n } sous-processus déplié(s) montré(s) replié(s), sans leur contenu`);

    case 'messages':
      return format === 'mermaid'
        ? approximated(`${ n } flux de message : en flèche pointillée entre deux nœuds, absents sinon`)
        : omitted(`${ n } flux de message absents`);

    case 'artifacts':
      return omitted(`${ n } objet(s) de données, stockage(s), annotation(s) ou groupe(s) absents`);

    case 'jumps':
      return approximated(`${ n } saut(s) non structuré(s) rendu(s) par un renvoi « → nom »`);

    case 'unreached':
      return omitted(`${ n } nœud(s) qu'aucun événement de début n'atteint`);

    default:
      return omitted(`${ n } × ${ construct }`);
  }
}

function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');

  if (doc.getElementsByTagName('parsererror').length) {
    throw new ExportError('EXPORT_FAILED', 'XML BPMN illisible');
  }

  return doc;
}

/** Counts of the BPMN elements of the file, per export category. */
function semanticCounts(doc: Document): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const element of Array.from(doc.getElementsByTagNameNS(BPMN_NS, '*'))) {
    const category = CATEGORY[element.localName];

    if (category) {
      counts[category] = (counts[category] || 0) + 1;
    }
  }

  return counts;
}

/**
 * The name the file is named after: the first named process, else the
 * collaboration's name, else the process (or collaboration) id.
 */
export function documentName(doc: Document): string {
  const children = Array.from(doc.documentElement.children)
    .filter((child) => child.namespaceURI === BPMN_NS);

  const processes = children.filter((child) => child.localName === 'process');
  const collaboration = children.find((child) => child.localName === 'collaboration');

  const named = processes.find((p) => (p.getAttribute('name') || '').trim());

  return (named && named.getAttribute('name')!.trim()) ||
    (collaboration?.getAttribute('name') || '').trim() ||
    processes[0]?.getAttribute('id') ||
    collaboration?.getAttribute('id') ||
    '';
}

/** [a-z0-9-] only, accents folded; « processus » when nothing is left. */
export function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'processus';
}
