/**
 * Public contract of the urban-bpmn component.
 *
 * The component receives a standard BPMN 2.0 XML (diagram interchange
 * included) and the list of host objects the process references; it
 * renders and edits the process and hands a standard BPMN 2.0 XML
 * back. The host reads and writes the files and stays the only source
 * of the objects. The component never touches the disk and does not
 * know Ossie-studio: it only knows an XML and delegates.
 *
 * The API names (options, methods, events, delegates) are shared with
 * urban-archimate: `container` / `delegates` / `readOnly`, `load` /
 * `save`, `on` / `off`, the `changed` / `selection` / `import.done` /
 * `copy` / `paste` events, the `toolbox` / `drop` / `search` delegates,
 * the `search` / `select` / `copy` / `paste` / `canPaste` methods, the
 * `cle` / `libelle` / `icone` / `nom` field names. Shared names, not
 * shared behaviour: a BPMN paste creates new BPMN elements, and the
 * clipboard belongs to each editor.
 */

// ---------------------------------------------------------------------------
// Keys and references
// ---------------------------------------------------------------------------

/**
 * Functional key of a host object: uppercase letters, digits and
 * dashes, unique in the host space (e.g. `APP-BOUTIQUE`).
 */
export type ObjectKey = string;

/** Pattern every {@link ObjectKey} must match. */
export const OBJECT_KEY_PATTERN = /^[A-Z0-9][A-Z0-9-]*$/;

/**
 * Identifier of an object of the process, wherever the component
 * designates one (`search`, `select`, the `selection` and `paste`
 * events, the `search` and `attach` delegates):
 *
 * - `type/CLÉ` for an element attached to a host object — its host type
 *   slug and its key, e.g. `application/CRM`: two host objects of the
 *   same key and different types (`application/CRM`, `acteur/CRM`)
 *   stay two objects;
 * - the key alone when the reference carries no type (an older file
 *   that the `references` passed at load could not complete);
 * - otherwise the id of the BPMN element (`Task_1`).
 *
 * Neither a key nor an element id contains a `/`: a `/` always
 * separates the type from the key.
 */
export type ObjectId = string;

/**
 * A host object referenced by the process: what the host passes at
 * load so the component displays up-to-date names, and what the
 * `attach` delegate returns. It is designated by its type and its key
 * together (identifier `type/CLÉ`, see {@link ObjectId}).
 */
export interface ReferencedObject {

  /** Functional key, unique in the host space for its type. */
  cle: ObjectKey;

  /** Up-to-date display name. */
  nom: string;

  /**
   * Host space type slug. Without it, the object is designated by its
   * key alone — which confuses objects of the same key.
   */
  type?: string;
}

/**
 * An object of the process as the `search` delegate receives it, in
 * the shape urban-archimate gives its cartography objects. Relations
 * (sequence flows, message flows, associations) are objects too, with
 * `source` and `cible` in addition.
 */
export interface CartographyObject {

  /** Identifier of the object, as `search()` returns it (see {@link ObjectId}). */
  cle: ObjectId;

  /**
   * Host space type slug of the attached host object; the BPMN type
   * (e.g. `bpmn:UserTask`) when the element is not attached or its
   * reference carries no type.
   */
  type: string;

  /** Name as the diagram draws it; absent when the object has none. */
  nom?: string;

  /** Documentation of the element (`bpmn:documentation`), when not empty. */
  documentation?: string;

  /** Identifier of the source object (relations only). */
  source?: ObjectId;

  /** Identifier of the target object (relations only). */
  cible?: ObjectId;

  /**
   * Added properties of the host object. urban-bpmn does not hold
   * them — the host keeps them and finds them by key — so the field is
   * always absent here; it keeps the urban-archimate shape.
   */
  proprietes?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

/** Palette to display: the workshop subset or the full bpmn-js palette. */
export type PaletteChoice = 'atelier' | 'complete';

/** Options accepted by {@link ../editor/UrbanBpmnEditor.UrbanBpmnEditor}. */
export interface EditorOptions {

  /** DOM element the diagram is rendered into. */
  container: HTMLElement;

  /** Functions provided by the host (toolbox, drop, action, attach, search). */
  delegates?: Delegates;

  /**
   * Read-only mode: the diagram can be explored (zoom, pan,
   * selection, Shift + click, lasso) but not modified — no copy or
   * paste — and no modification event is emitted.
   */
  readOnly?: boolean;

  /** Palette choice; defaults to `'atelier'`. */
  palette?: PaletteChoice;
}

/** Options of `fit()`: the zoom stays between `minZoom` and `maxZoom`. */
export interface FitOptions {

  /**
   * Readability floor (default 0.7): a large process is not shrunk
   * below it — it stays readable, centred, and is scrolled to see the rest.
   */
  minZoom?: number;

  /** Ceiling (default 1.5): a small process is enlarged, not blown up. */
  maxZoom?: number;

  /** Free space kept around the drawing, in screen pixels (default 40). */
  padding?: number;
}

/**
 * One result of `search(texte)`: an object placed in the views of the
 * process, as `select(cle)` takes it. The views are the main diagram
 * and the plane of each collapsed sub-process; the objects are the
 * elements and relations drawn there — notes (text annotations) and
 * frames (groups) without a host key are left out.
 */
export interface ObjectMatch {

  /**
   * Identifier of the object (see {@link ObjectId}): `type/CLÉ` of the
   * host object the element is attached to (`urban:reference`),
   * otherwise the id of the BPMN element. A host object attached to
   * several elements is one object placed several times.
   */
  cle: ObjectId;

  /**
   * Label of the object: its name as the diagram draws it, or its key
   * when it has no name.
   */
  libelle: string;
}

/** Options accepted by `load`. */
export interface LoadOptions {

  /**
   * Host objects referenced by the process (key, up-to-date name,
   * type). An element attached to one of them — same type and key —
   * displays and exports this name, even when the XML carries an
   * older one. When the reference in the XML, or the object passed,
   * has no type, the key alone is enough provided it designates only
   * one of the objects passed; a reference without type then takes
   * the type of that object.
   */
  references?: ReferencedObject[];
}

// ---------------------------------------------------------------------------
// Delegates (functions provided by the host)
// ---------------------------------------------------------------------------

/** One tool of the toolbox. */
export interface Tool {

  /**
   * Key passed back to the drop delegate (and to the action
   * delegate). It may be the identifier `type/CLÉ` of the host object
   * (recommended when two host objects share a key): the element is
   * then attached to the key `CLÉ`, with that type unless the drop
   * result gives one.
   */
  cle: string;

  libelle: string;

  /** Icon provided by the host: an URL or inline SVG markup. */
  icone?: string;

  /** Description shown when hovering the tool. */
  description?: string;
}

/** A group of tools. */
export interface ToolGroup {
  id: string;
  libelle?: string;
  outils: Tool[];
}

/** Context passed to the toolbox delegate. */
export interface ToolboxContext {

  /** Palette currently displayed. */
  palette?: PaletteChoice;
}

/**
 * Kind of BPMN element the host asks the component to create when a
 * tool is dropped.
 */
export type DropGenre =
  | 'participant'
  | 'couloir'
  | 'objet-donnees'
  | 'stockage-donnees'
  | 'collaboration';

/** A warning the host may attach to a drop, with an optional action. */
export interface Avertissement {

  /** Human message displayed by the component. */
  message: string;

  /** Action offered with the warning. */
  action?: {

    /** Identifier passed back to the action delegate. */
    id: string;

    libelle: string;
  };
}

/**
 * A member the host proposes with a collaboration: a host object plus
 * the kind of BPMN element to create for it.
 */
export interface CollaborationMembre extends ReferencedObject {

  /** Kind of BPMN element to create for this member. */
  genre: DropGenre;
}

/** What the host returns when a tool is dropped. */
export interface DropResult {

  /** Display name of the object. */
  nom: string;

  /**
   * Host space type slug (kept in the XML extension); without it, the
   * type of the tool key when that key is an identifier `type/CLÉ`.
   * Without either, objects of different types sharing the key are
   * confused.
   */
  type?: string;

  /** Kind of BPMN element to create. */
  genre: DropGenre;

  /**
   * Members to propose when `genre` is `'collaboration'`: the
   * component shows them as checkboxes (already-placed members are
   * skipped) and creates the checked ones as if dropped one by one.
   */
  membres?: CollaborationMembre[];

  /** Warning displayed by the component, with an optional action. */
  avertissement?: Avertissement;
}

/** Context passed to the attach delegate. */
export interface AttachContext {

  /** Id of the BPMN element to attach. */
  elementId: string;

  /** BPMN type of the element (e.g. `bpmn:Participant`). */
  type: string;

  /** Identifier (`type/CLÉ`) of the host object currently attached, if any. */
  cle?: ObjectId;
}

/** An object proposed to the `search` delegate. */
export interface SearchCandidate extends ObjectMatch {

  /** Verdict of the component's own search: its label contains the text. */
  trouve: boolean;

  /**
   * Live data of the object: the state of the diagram at the time of
   * the call — names applied from `references` or changed in the
   * panel, elements and flows drawn in the session, saved or not. A
   * relation carries `source` and `cible`.
   */
  objet: CartographyObject;
}

/**
 * The delegates the host provides. The component never invents what a
 * delegate should have answered: a missing delegate disables the
 * corresponding interaction — except `search`, without which the
 * component searches alone.
 */
export interface Delegates {

  /** Content of the host toolbox. */
  toolbox?: (context: ToolboxContext) => Promise<ToolGroup[]> | ToolGroup[];

  /** Called once, with the tool key, when a tool is dropped. */
  drop?: (cle: string) => Promise<DropResult> | DropResult;

  /**
   * Called once, with the key and the action id, when the person
   * clicks the action of a warning.
   */
  action?: (cle: string, action: string) => Promise<void> | void;

  /**
   * Called when the person asks to attach an existing element to a
   * host object; returns the object, or `null` when the person
   * cancelled on the host side.
   */
  attach?: (
    context: AttachContext
  ) => Promise<ReferencedObject | null> | ReferencedObject | null;

  /**
   * Takes over `search(texte)`, e.g. to filter on the properties of
   * the host objects, related objects included. Called once per
   * search, with EVERY placed object (not only those found): those the
   * component finds first (`trouve: true`, in the order it would
   * return them), then the others in alphabetical order of the label,
   * then of the key — so `candidats.filter(c => c.trouve)` gives the
   * default result back. An empty text finds every object. Not called
   * when no process is loaded.
   *
   * Returns the identifiers to keep, in the order wanted: `search`
   * returns their `{ cle, libelle }` in that order. An identifier that
   * names no placed object is ignored; a repeated one counts once, at
   * its first place.
   * A rejection is passed on as is; an answer that is not an array of
   * strings makes `search` reject with a `TypeError`.
   */
  search?: (
    texte: string,
    candidats: SearchCandidate[]
  ) => Promise<ObjectId[]> | ObjectId[];
}

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------

/** What the save method returns; the host writes the file. */
export interface SaveResult {

  /**
   * The current process as standard BPMN 2.0 XML, diagram interchange
   * and references (`urban:cle` / `urban:type` extension attributes)
   * included.
   */
  xml: string;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Emitted on every modification (for the host "modified" indicator). */
export interface ChangedEvent {

  /** What changed; always `'model'` for urban-bpmn. */
  scope: string;
}

/** One selected element, as the `selection` event lists it. */
export interface SelectionElement {

  /** Identifier (`type/CLÉ`) of the attached host object, if the element carries one. */
  cle?: ObjectId;

  /** Id of the BPMN element (a selected label counts as its element). */
  elementId: string;

  /** BPMN type (e.g. `bpmn:UserTask`). */
  type: string;
}

/**
 * Emitted when the selection changes (or is cleared): the first
 * selected element — the one the property panel shows —, and the
 * whole selection (Shift + click, lasso, paste).
 */
export interface SelectionEvent {

  /** Identifier (`type/CLÉ`) of the host object the FIRST selected element is attached to. */
  cle?: ObjectId;

  /** Id of the FIRST selected BPMN element; `undefined` when cleared. */
  elementId?: string;

  /** BPMN type of the FIRST selected element; `null` when cleared. */
  type?: string | null;

  /**
   * Every selected element, in selection order; a selected label
   * counts as its element, once.
   */
  elements: SelectionElement[];

  /** How many elements are selected (`elements.length`). */
  count: number;
}

/** Emitted when a copy keeps the selection for a paste. */
export interface CopyEvent {

  /**
   * How many objects were copied: elements, relations, notes and
   * frames, with what is drawn inside them (not their labels).
   */
  count: number;
}

/**
 * What a paste did: returned by `paste()` and carried by the `paste`
 * event. A paste creates NEW BPMN elements; an element attached to a
 * host object stays attached to it, so that object is placed once more.
 */
export interface PasteReport {

  /**
   * Identifiers of the elements and relations pasted, in pasting
   * order, each once — as `search()` gives them: `type/CLÉ` of the
   * host object for an attached element, otherwise the id of the new
   * BPMN element.
   */
  placed: ObjectId[];

  /** How many notes (text annotations) and frames (groups) were pasted. */
  notes: number;
  frames: number;

  /**
   * Set when nothing was pasted because no shape under the paste
   * position can receive the copied elements (outside any pool of a
   * collaboration, for instance): the message the component shows.
   */
  refusal?: string;
}

/** Emitted once per import, with the bpmn-js warnings. */
export interface ImportDoneEvent {
  warnings: unknown[];

  /**
   * Drawing the component added because the file lacked it (automatic
   * layout): `mode` is 'none' when nothing was missing. The host decides
   * whether to save the completed drawing; no `changed` event is emitted.
   */
  layout?: { mode: 'none' | 'full' | 'partial'; placed: string[] };
}

/** Event names used by the component. */
export type EventName = 'changed' | 'selection' | 'import.done' | 'copy' | 'paste';
