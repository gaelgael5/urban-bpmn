/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The reference extension: attaches a BPMN element to a host object.
 *
 * It travels inside `bpmn:extensionElements`, as an
 * `<urban:reference cle="…" type="…" />` element under the namespace
 * `https://github.com/gaelgael5/urban-bpmn/schema/1.0` — a BPMN tool
 * that does not know the extension ignores it without breaking the
 * file. One reference at most per element.
 *
 * A host object is designated by its type AND its key: the host may
 * have `application/CRM` and `acteur/CRM`, two objects with the same
 * key. Its identifier is `type/CLÉ` ({@link referenceId}). A reference
 * without type (an older file) is matched by its key alone, when that
 * key designates one object only.
 */

import type { ObjectId, ObjectKey, ReferencedObject } from '../contract/types.ts';

export interface Reference {

  /** Functional key of the host object. */
  cle: ObjectKey;

  /** Host space type slug. */
  type?: string;
}

const REFERENCE_TYPE = 'urban:Reference';

/** The reference carried by a business object, if any. */
export function referenceOf(bo: any): Reference | null {
  const found = bo ? rawReferenceOf(bo) : null;

  return found
    ? { cle: found.cle, type: found.type || undefined }
    : null;
}

/**
 * Identifier of the host object a reference designates: `type/CLÉ`
 * (e.g. `application/CRM`), or the key alone when the reference
 * carries no type.
 */
export function referenceId(ref: { cle: ObjectKey, type?: string }): ObjectId {
  return ref.type ? `${ ref.type }/${ ref.cle }` : ref.cle;
}

/**
 * The parts of an identifier `type/CLÉ`; null for a text that is not
 * one (a key alone, an element id — neither contains a `/`).
 */
export function splitReferenceId(text: string): { type: string, cle: ObjectKey } | null {
  const slash = text.indexOf('/');

  if (slash <= 0 || slash === text.length - 1) {
    return null;
  }

  return { type: text.slice(0, slash), cle: text.slice(slash + 1) };
}

/**
 * Whether two references designate the same host object: same key,
 * and same type unless one of them has none.
 */
export function sameObject(a: Reference, b: Reference): boolean {
  return a.cle === b.cle && (!a.type || !b.type || a.type === b.type);
}

/**
 * Finds the host object a reference designates among `references`:
 * the one of the same type and key; when the reference, or the host
 * object, has no type, the one of the same key — provided the key
 * designates only one of them.
 */
export function findReferenced(
    references: ReferencedObject[],
    ref: Reference
): ReferencedObject | undefined {
  const sameKey = references.filter((candidate) => candidate.cle === ref.cle);

  if (ref.type) {
    const exact = sameKey.find((candidate) => candidate.type === ref.type);

    if (exact) {
      return exact;
    }
  }

  if (sameKey.length !== 1) {
    return undefined;
  }

  const [ only ] = sameKey;

  return !ref.type || !only.type ? only : undefined;
}

/**
 * Applies the up-to-date names of the referenced host objects: every
 * element attached to one of them (see {@link findReferenced}) takes
 * the name the host passed; a reference without type takes the type
 * of the object it was matched with. Done in place, outside any
 * command stack; returns the elements whose name changed, for the
 * caller to redraw.
 */
export function applyReferenceNames(elementRegistry: any, references: ReferencedObject[]): any[] {
  if (!references.length) {
    return [];
  }

  const changed: any[] = [];

  for (const element of elementRegistry.getAll()) {
    const bo = element.businessObject;
    const raw = bo && rawReferenceOf(bo);

    if (!raw || element.labelTarget) {
      continue;
    }

    const ref = findReferenced(references, { cle: raw.cle, type: raw.type || undefined });

    if (!ref) {
      continue;
    }

    // an older file: the reference learns its type
    if (!raw.type && ref.type) {
      raw.type = ref.type;
    }

    if (bo.name !== ref.nom) {
      bo.name = ref.nom;
      changed.push(element);
    }
  }

  return changed;
}

/** The `urban:reference` element of a business object, as stored. */
function rawReferenceOf(bo: any): any {
  const values = (bo.extensionElements && bo.extensionElements.values) || [];

  return values.find((value: any) => value.$type === REFERENCE_TYPE) || null;
}

/**
 * Sets the reference on a business object in place — for elements
 * being built, before they enter the command stack.
 */
export function setReferenceOn(bo: any, ref: Reference, factory: any): void {
  const extensionElements =
    bo.extensionElements || factory.create('bpmn:ExtensionElements', { values: [] });

  extensionElements.$parent = bo;
  extensionElements.values = (extensionElements.values || []).filter(
    (value: any) => value.$type !== REFERENCE_TYPE
  );

  const reference = factory.create(REFERENCE_TYPE, {
    cle: ref.cle,
    ...(ref.type ? { type: ref.type } : {})
  });

  reference.$parent = extensionElements;
  extensionElements.values.push(reference);

  bo.extensionElements = extensionElements;
}

/**
 * A fresh `bpmn:ExtensionElements` carrying `ref` in place of any
 * current reference — ready for `modeling.updateProperties`. With a
 * null `ref`, the reference is removed; the result is `undefined`
 * when nothing else remains.
 */
export function extensionWith(bo: any, ref: Reference | null, factory: any): any {
  const kept = ((bo.extensionElements && bo.extensionElements.values) || []).filter(
    (value: any) => value.$type !== REFERENCE_TYPE
  );

  const values = [ ...kept ];

  if (ref) {
    values.push(factory.create(REFERENCE_TYPE, {
      cle: ref.cle,
      ...(ref.type ? { type: ref.type } : {})
    }));
  }

  if (!values.length) {
    return undefined;
  }

  const extensionElements = factory.create('bpmn:ExtensionElements', { values });

  for (const value of values) {
    value.$parent = extensionElements;
  }

  return extensionElements;
}
