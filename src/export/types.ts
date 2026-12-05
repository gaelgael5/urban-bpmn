/**
 * Types of the export standard of the urban-* web components
 * (docflow `globals`, « STANDARD — Export des composants web urban-* »,
 * version 1): `getExportCapabilities()` says what the component can
 * export, `exportDiagram(request)` produces it.
 */

/** What the component can export. Does not depend on the loaded document. */
export interface ExportCapabilities {

  /** Major version of the standard implemented. */
  standard: '1';

  /** Package name and version of the component. */
  component: { name: string; version: string };

  /** At least one format; presentation order, the first is the default. */
  formats: ExportFormat[];
}

export interface ExportFormat {

  /** Stable identifier from the common vocabulary (`svg`, `png`, `bpmn`…). */
  id: string;

  label: string;

  /** Media type of the produced content. */
  mediaType: string;

  /** File extension, without the dot. */
  extension: string;

  /** 'text': content is a string; 'binary': content is a Uint8Array. */
  output: 'text' | 'binary';

  /** Diagram genres in this format; the first is the default. */
  genres: { id: string; label: string }[];

  /** Versions of the target syntax; the first is the default. */
  versions: { id: string; label: string }[];

  /** 'document': the whole document in one file. */
  scope: 'view' | 'document';

  /** Options of the format, described so that a host can display them. */
  options: ExportOptionSpec[];
}

export interface ExportOptionSpec {
  id: string;
  label: string;
  type: 'boolean' | 'number' | 'string' | 'enum';
  default: boolean | number | string;

  /** For 'enum': allowed values. */
  values?: { id: string; label: string }[];

  /** For 'number': accepted bounds. */
  min?: number;
  max?: number;
}

export interface ExportRequest {
  format: string;

  /** Absent: first genre of the format. */
  genre?: string;

  /** Absent: first version of the format. */
  version?: string;

  /** 'view' formats only; urban-bpmn formats are all 'document'. */
  view?: string;

  /** Option values; an absent option takes its default. */
  options?: Record<string, boolean | number | string>;
}

export interface ExportResult {

  /** What was actually produced (defaults resolved). */
  format: string;
  genre: string;
  version: string;
  mediaType: string;

  /** Proposed file name: slug of the process name, extension included. */
  filename: string;

  /** string for a 'text' format, Uint8Array for a 'binary' one. */
  content: string | Uint8Array;

  view?: { id: string; label: string };
  views?: { id: string; label: string }[];

  /** What was exported and what was not, per category. Always present. */
  counts: { exported: Record<string, number>; skipped: Record<string, number> };

  /** Losses and approximations; hosts rely on the codes. */
  warnings: ExportWarning[];
}

export interface ExportWarning {
  code: string;
  message: string;
  itemId?: string;
}

export type ExportErrorCode =
  | 'EXPORT_FORMAT_UNKNOWN'
  | 'EXPORT_GENRE_UNKNOWN'
  | 'EXPORT_VERSION_UNKNOWN'
  | 'EXPORT_OPTION_INVALID'
  | 'EXPORT_VIEW_UNKNOWN'
  | 'EXPORT_NO_DOCUMENT'
  | 'EXPORT_FAILED';

/**
 * The rejection of `exportDiagram()`. Hosts test `err.name === 'ExportError'`
 * or `err.code`, never `instanceof` (the class may come from another package).
 */
export class ExportError extends Error {

  readonly name = 'ExportError' as const;

  readonly code: ExportErrorCode;

  readonly detail?: { requested?: string; accepted?: string[] };

  constructor(
      code: ExportErrorCode,
      message: string,
      detail?: { requested?: string; accepted?: string[] },
      cause?: unknown
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.code = code;

    if (detail) {
      this.detail = detail;
    }
  }
}
