/**
 * The export capabilities of urban-bpmn, and the resolution of a request
 * against them. The description is static (it does not depend on the
 * loaded document) and is published identically in the Python package
 * as `static/export-capabilities.json`.
 */

import declared from './capabilities.json';

import {
  ExportError,
  type ExportCapabilities,
  type ExportFormat,
  type ExportOptionSpec,
  type ExportRequest
} from './types.ts';

export const COMPONENT_NAME = 'urban-bpmn';

/** The capabilities as `getExportCapabilities()` returns them (a fresh copy). */
export function exportCapabilities(): ExportCapabilities {
  return {
    standard: '1',
    component: { name: COMPONENT_NAME, version: __URBAN_BPMN_VERSION__ },
    formats: structuredClone(declared.formats) as ExportFormat[]
  };
}

/** A request with every default resolved and every value checked. */
export interface ResolvedRequest {
  format: ExportFormat;
  genre: string;
  version: string;
  options: Record<string, boolean | number | string>;
}

/**
 * Checks a request against the capabilities. Unknown values are refused,
 * never replaced by the default.
 */
export function resolveRequest(request: ExportRequest): ResolvedRequest {
  const formats = declared.formats as ExportFormat[];

  if (!request || typeof request !== 'object') {
    throw new ExportError('EXPORT_FORMAT_UNKNOWN', 'requête d\'export absente',
      { accepted: formats.map((f) => f.id) });
  }

  const format = formats.find((f) => f.id === request.format);

  if (!format) {
    throw new ExportError('EXPORT_FORMAT_UNKNOWN',
      `format d'export inconnu : ${ String(request.format) }`,
      { requested: String(request.format), accepted: formats.map((f) => f.id) });
  }

  const genre = request.genre ?? format.genres[0].id;

  if (!format.genres.some((g) => g.id === genre)) {
    throw new ExportError('EXPORT_GENRE_UNKNOWN',
      `genre inconnu pour le format ${ format.id } : ${ genre }`,
      { requested: genre, accepted: format.genres.map((g) => g.id) });
  }

  const version = request.version ?? format.versions[0].id;

  if (!format.versions.some((v) => v.id === version)) {
    throw new ExportError('EXPORT_VERSION_UNKNOWN',
      `version inconnue pour le format ${ format.id } : ${ version }`,
      { requested: version, accepted: format.versions.map((v) => v.id) });
  }

  const options: Record<string, boolean | number | string> = {};

  for (const spec of format.options) {
    options[spec.id] = spec.default;
  }

  for (const [ id, value ] of Object.entries(request.options || {})) {
    const spec = format.options.find((o) => o.id === id);

    if (!spec) {
      throw new ExportError('EXPORT_OPTION_INVALID',
        `option inconnue pour le format ${ format.id } : ${ id }`,
        { requested: id, accepted: format.options.map((o) => o.id) });
    }

    checkOption(spec, value);
    options[id] = value;
  }

  return { format, genre, version, options };
}

function checkOption(spec: ExportOptionSpec, value: unknown): void {
  const refuse = (reason: string) => {
    throw new ExportError('EXPORT_OPTION_INVALID',
      `option ${ spec.id } : ${ reason }`, { requested: String(value) });
  };

  switch (spec.type) {

    case 'boolean':
      if (typeof value !== 'boolean') {
        refuse('booléen attendu');
      }
      break;

    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        refuse('nombre attendu');
      }

      if ((spec.min !== undefined && (value as number) < spec.min) ||
          (spec.max !== undefined && (value as number) > spec.max)) {
        refuse(`hors bornes [${ spec.min } ; ${ spec.max }]`);
      }
      break;

    case 'enum':
      if (!spec.values?.some((v) => v.id === value)) {
        refuse('valeur hors liste');
      }
      break;

    case 'string':
      if (typeof value !== 'string') {
        refuse('texte attendu');
      }

      if (spec.id === 'background' && !isColor(value as string)) {
        refuse('couleur CSS ou « transparent » attendue');
      }
      break;
  }
}

function isColor(value: string): boolean {
  if (value === 'transparent') {
    return true;
  }

  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    return CSS.supports('color', value);
  }

  return /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);
}
