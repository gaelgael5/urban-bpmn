/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Search and selection of the objects placed in the views of the
 * process (`search(texte)` and `select(cle)` of the facade and the
 * element), with the `search` delegate. Same rules as the
 * object-search of urban-archimate.
 *
 * A view is a plane of bpmn-js: the main diagram, and the plane of
 * each collapsed sub-process (opened by drill-down). An object is an
 * element or a relation drawn in a view; its key is the identifier
 * `type/CLÉ` of the host object it is attached to (`urban:reference`),
 * otherwise the id of the BPMN element. Notes (text annotations) and
 * frames (groups) without a host key are left out, with the links that
 * lead to them.
 *
 * Read-only: nothing here changes the process or the drawing.
 */

import type {
  CartographyObject,
  ObjectId,
  ObjectMatch,
  SearchCandidate
} from '../contract/types.ts';

import { referenceId, referenceOf } from '../references/reference.ts';

import { rootOf } from '../export/drawing.ts';

/** An object placed in at least one view of the process. */
export interface PlacedObject extends ObjectMatch {

  /**
   * The shapes and connections that place it (not their labels),
   * first view first, then in diagram order.
   */
  places: any[];

  /** Live data of the object, from its first place. */
  objet: CartographyObject;
}

/**
 * Every object placed in the views of the process, by key, first view
 * first (the main diagram, then the sub-process planes), then in
 * diagram order.
 */
export function placedObjects(viewer: any): Map<ObjectId, PlacedObject> {
  const views: any[] = viewer.get('canvas').getRootElements();
  const viewOrder = new Map(views.map((view, index) => [ view, index ]));

  // labels and view roots are not objects
  const drawn: any[] = viewer.get('elementRegistry').filter((element: any) =>
    element.parent &&
    !element.labelTarget &&
    element.businessObject);

  const left = new Set<any>(drawn.filter((element) => isBareNote(element)));

  // a link to a note or a frame left out is part of it
  for (const element of drawn) {
    if (element.waypoints && (left.has(element.source) || left.has(element.target))) {
      left.add(element);
    }
  }

  const kept = drawn.filter((element) => !left.has(element));

  // a host object wins over an element id that would read the same
  const hostKeys = new Set<ObjectId>();

  for (const element of kept) {
    const reference = referenceOf(element.businessObject);

    if (reference) {
      hostKeys.add(referenceId(reference));
    }
  }

  const rank = (element: any) => viewOrder.get(rootOf(element)) ?? views.length;

  const ordered = kept
    .filter((element) => referenceOf(element.businessObject) || !hostKeys.has(element.id))
    .map((element, index) => ({ element, index }))
    .sort((a, b) => rank(a.element) - rank(b.element) || a.index - b.index)
    .map(({ element }) => element);

  const objects = new Map<ObjectId, PlacedObject>();

  for (const element of ordered) {
    const cle = keyOf(element);
    const known = objects.get(cle);

    if (known) {
      known.places.push(element);
      continue;
    }

    const libelle = labelOf(element.businessObject);

    objects.set(cle, {
      cle,
      libelle: libelle || cle,
      places: [ element ],
      objet: objectOf(element, cle, libelle)
    });
  }

  return objects;
}

/**
 * Comparable form of a text: no accents, lower case, single spaces,
 * no leading or trailing space.
 */
export function searchForm(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('fr')
    .replace(/\s+/g, ' ')
    .trim();
}

const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

/** Alphabetical order of the label, then of the key. */
function byLabel(a: ObjectMatch, b: ObjectMatch): number {
  return collator.compare(a.libelle, b.libelle) ||
    (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0);
}

/**
 * The objects whose label contains the text, ignoring case and accents.
 * Labels that start with the text come first, then the others; each
 * group in alphabetical order of the label, then of the key. An empty
 * text matches every object.
 */
export function searchObjects(
    objects: Iterable<ObjectMatch>,
    texte: string
): ObjectMatch[] {

  const wanted = searchForm(texte);

  const matches: { match: ObjectMatch, rank: number }[] = [];

  for (const { cle, libelle } of objects) {
    const position = searchForm(libelle).indexOf(wanted);

    if (position !== -1) {
      matches.push({ match: { cle, libelle }, rank: position === 0 ? 0 : 1 });
    }
  }

  matches.sort((a, b) => a.rank - b.rank || byLabel(a.match, b.match));

  return matches.map(({ match }) => match);
}

/**
 * What the `search` delegate receives: every placed object, those the
 * component finds first (`trouve: true`, in the order `searchObjects`
 * gives), then the others in alphabetical order of the label, then of
 * the key. Fresh objects: the delegate may keep or change them without
 * touching the component.
 */
export function searchCandidates(
    objects: Map<ObjectId, PlacedObject>,
    texte: string
): SearchCandidate[] {

  const found = searchObjects(objects.values(), texte);
  const foundKeys = new Set(found.map((match) => match.cle));

  const others = [ ...objects.values() ]
    .filter((object) => !foundKeys.has(object.cle))
    .sort(byLabel);

  const candidate = (cle: ObjectId, trouve: boolean): SearchCandidate => {
    const { libelle, objet } = objects.get(cle)!;

    return { cle, libelle, trouve, objet: { ...objet } };
  };

  return [
    ...found.map((match) => candidate(match.cle, true)),
    ...others.map((object) => candidate(object.cle, false))
  ];
}

/**
 * The result of `search` from the answer of the delegate: the keys to
 * keep, in its order, as `{ cle, libelle }` of the objects placed at
 * the time of the call. A key that names no placed object is ignored;
 * a repeated key counts once, at its first place. Anything but an
 * array of strings is refused: the component never guesses what the
 * delegate meant.
 */
export function delegatedMatches(
    objects: Map<ObjectId, PlacedObject>,
    answer: unknown
): ObjectMatch[] {

  if (!Array.isArray(answer) || !answer.every((cle) => typeof cle === 'string')) {
    throw new TypeError(
      'délégué search : la réponse doit être un tableau de clés (chaînes)'
    );
  }

  const matches: ObjectMatch[] = [];
  const seen = new Set<ObjectId>();

  for (const cle of answer as ObjectId[]) {
    const object = objects.get(cle);

    if (object && !seen.has(cle)) {
      seen.add(cle);
      matches.push({ cle, libelle: object.libelle });
    }
  }

  return matches;
}

/**
 * Identifier of a drawn element: `type/CLÉ` of its host object,
 * otherwise its id.
 */
export function keyOf(element: any): ObjectId {
  const reference = referenceOf(element.businessObject);

  return reference ? referenceId(reference) : element.id;
}

/** A note or a frame that carries no host key. */
export function isBareNote(element: any): boolean {
  const bo = element.businessObject;

  return (bo.$type === 'bpmn:TextAnnotation' || bo.$type === 'bpmn:Group') &&
    !referenceOf(bo);
}

/**
 * The name the diagram draws: the name of the element, the text of a
 * note, the category value of a frame. Empty when there is none.
 */
function labelOf(bo: any): string {
  const label = bo.$type === 'bpmn:TextAnnotation'
    ? bo.text
    : bo.$type === 'bpmn:Group'
      ? bo.categoryValueRef && bo.categoryValueRef.value
      : bo.name;

  return typeof label === 'string' ? label.trim() : '';
}

/** Live data of a placed object, as the `search` delegate receives it. */
function objectOf(element: any, cle: ObjectId, libelle: string): CartographyObject {
  const bo = element.businessObject;
  const reference = referenceOf(bo);
  const documentation = bo.documentation && bo.documentation[0] && bo.documentation[0].text;

  const objet: CartographyObject = {
    cle,
    type: (reference && reference.type) || bo.$type
  };

  if (libelle) {
    objet.nom = libelle;
  }

  if (typeof documentation === 'string' && documentation.trim()) {
    objet.documentation = documentation;
  }

  if (element.waypoints) {
    if (element.source) {
      objet.source = keyOf(element.source);
    }

    if (element.target) {
      objet.cible = keyOf(element.target);
    }
  }

  return objet;
}
