/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * `<urban-bpmn>` : the component as a custom element, usable without
 * any framework and from React.
 *
 * - styles are isolated from the host page (shadow DOM);
 * - the theme follows the host through CSS variables (`--ub-*`), which
 *   pierce the shadow boundary: `--ub-police` (font), `--ub-texte`,
 *   `--ub-fond`, `--ub-bordure`, `--ub-accent`;
 * - same contract as the `UrbanBpmnEditor` facade: `delegates`,
 *   `loadXml`, `save`, `exportSvg`, `attach` / `detach`, `drop`,
 *   `fit`, `search` / `select` (and the `search` delegate),
 *   `copy` / `paste` / `canPaste`, and the `changed` / `selection` /
 *   `import-done` / `copy` / `paste` events (CustomEvent, payload in
 *   `detail`);
 * - the urban-* export standard: `getExportCapabilities()` and
 *   `exportDiagram()`, independent of the display.
 */

import diagramCss from 'bpmn-js/dist/assets/diagram-js.css?inline';
import bpmnCss from 'bpmn-js/dist/assets/bpmn-js.css?inline';
import bpmnFontCss from 'bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css?inline';

import type {
  Delegates,
  FitOptions,
  LoadOptions,
  ObjectId,
  ObjectMatch,
  PaletteChoice,
  PasteReport,
  ReferencedObject,
  SaveResult
} from '../contract/types.ts';

import { INITIAL_XML, UrbanBpmnEditor } from '../editor/UrbanBpmnEditor.ts';

import { exportCapabilities, resolveRequest } from '../export/capabilities.ts';
import { saveDetached } from '../export/drawing.ts';
import { exportDocument } from '../export/exportDocument.ts';

import type { LayoutReport } from '../layout/autoLayout.ts';

import {
  ExportError,
  type ExportCapabilities,
  type ExportRequest,
  type ExportResult
} from '../export/types.ts';

/**
 * Browsers do not register `@font-face` rules declared inside a
 * shadow root: the bpmn icon font must be installed once at document
 * level, or every palette and context pad icon renders as an empty
 * square. The icon *classes* stay in the shadow styles.
 */
function installBpmnFont(): void {
  if (typeof document === 'undefined' ||
      document.getElementById('urban-bpmn-font')) {
    return;
  }

  // the bundler may turn the inline CSS into a lazy concatenation:
  // settle it into a plain string before matching anything on it
  const css = String(bpmnFontCss);

  // keep only the embedded (data URI) source: the other blocks are
  // IE / old-iOS fallbacks pointing at relative files that are not
  // served next to the host page
  const matches = css.match(/@font-face[^{]*\{[^}]*\}/g);
  const fontFaces: string[] = [];

  for (const rule of matches || []) {
    if (rule.indexOf('data:') !== -1) {
      fontFaces.push(rule);
    }
  }

  if (!fontFaces.length) {
    return;
  }

  const style = document.createElement('style');
  style.id = 'urban-bpmn-font';
  style.textContent = fontFaces.join('\n');

  document.head.appendChild(style);
}

const COMPONENT_CSS = `
:host {
  display: block;
  width: 100%;
  height: 100%;
  font-family: var(--ub-police, system-ui, sans-serif);
  color: var(--ub-texte, #333);
  background: var(--ub-fond, #fff);
}

.ub-racine {
  width: 100%;
  height: 100%;
}
`;

export class UrbanBpmnElement extends HTMLElement {

  static get observedAttributes(): string[] {
    return [ 'read-only', 'palette' ];
  }

  private _editor: UrbanBpmnEditor | null = null;
  private _root: HTMLElement | null = null;
  private _delegates: Delegates = {};

  /** The last document loaded (input XML and load options). */
  private _document: { xml: string; options: LoadOptions } | null = null;

  /** Whether the editor holds the document (false: loaded while detached). */
  private _inEditor = false;

  /** Set while replaying a load the host already got `import-done` for. */
  private _quiet = false;

  connectedCallback(): void {
    if (!this.shadowRoot) {
      installBpmnFont();

      const shadow = this.attachShadow({ mode: 'open' });

      const style = document.createElement('style');
      style.textContent = [ diagramCss, bpmnCss, bpmnFontCss, COMPONENT_CSS ].join('\n');
      shadow.appendChild(style);

      this._root = document.createElement('div');
      this._root.className = 'ub-racine';
      shadow.appendChild(this._root);
    }

    if (!this._editor) {
      this._createEditor();

      // a document loaded before the element joined the page
      if (this._document) {
        this._replay(this._document.xml);
      }
    }
  }

  disconnectedCallback(): void {

    // the editor is kept: an element moved in the page keeps its
    // document and its edits, and a removed element still exports
  }

  attributeChangedCallback(): void {
    if (!this.shadowRoot || !this._editor) {
      return;
    }

    // the mode and the palette shape the editing surface: rebuild it,
    // carrying over the current document, edits included
    const previous = this._editor;
    const current = this._inEditor ? previous.save().then((saved) => saved.xml) : null;

    this._createEditor();

    if (current) {
      current
        .then((xml) => this._replay(xml))
        .catch((error) => this._dispatch('error', { message: String(error.message || error) }));
    } else if (this._document) {
      this._replay(this._document.xml);
    }
  }

  /** Loads an XML in the (new) editor without a second `import-done`. */
  private _replay(xml: string): void {
    if (!this._editor || !this._document) {
      return;
    }

    this._quiet = true;
    this._inEditor = false;

    this._editor.load(xml, this._document.options)
      .then(() => {
        this._inEditor = true;
      })
      .catch((error) => this._dispatch('error', { message: String(error.message || error) }))
      .finally(() => {
        this._quiet = false;
      });
  }

  /** The host delegates (toolbox, drop, action, attach, search). */
  get delegates(): Delegates {
    return this._delegates;
  }

  set delegates(delegates: Delegates) {
    this._delegates = delegates || {};

    if (this._editor) {
      this._editor.delegates = this._delegates;
    }
  }

  get readOnly(): boolean {
    return this.hasAttribute('read-only');
  }

  set readOnly(value: boolean) {
    if (value) {
      this.setAttribute('read-only', '');
    } else {
      this.removeAttribute('read-only');
    }
  }

  get palette(): PaletteChoice {
    return this.getAttribute('palette') === 'complete' ? 'complete' : 'atelier';
  }

  set palette(value: PaletteChoice) {
    this.setAttribute('palette', value);
  }

  /** The underlying editor facade. */
  get editor(): UrbanBpmnEditor | null {
    return this._editor;
  }

  /** The referenced host objects as currently known. */
  get references(): ReferencedObject[] {
    return this._editor ? this._editor.references : [];
  }

  /**
   * Loads a BPMN 2.0 XML (empty: a new process with a start event).
   * Works before the element joins the page: the document is checked
   * and kept, then shown when the element is attached.
   */
  async loadXml(
      xml?: string | null,
      options: LoadOptions = {}
  ): Promise<{ warnings: unknown[]; layout: LayoutReport }> {
    const input = xml && xml.trim() ? xml : INITIAL_XML;

    if (this._editor) {
      const loaded = await this._editor.load(input, options);

      this._document = { xml: input, options };
      this._inEditor = true;

      return loaded;
    }

    // not attached: check the document the way the editor would
    const { warnings, layout } = await saveDetached(input, options.references);

    this._document = { xml: input, options };
    this._inEditor = false;
    this._dispatch('import-done', { warnings, layout });

    return { warnings, layout };
  }

  /** The current process as standard BPMN 2.0 XML. */
  async save(): Promise<SaveResult> {
    if (this._editor && this._inEditor) {
      return this._editor.save();
    }

    if (!this._document) {
      throw new Error('aucun processus chargé');
    }

    const { xml } = await saveDetached(this._document.xml, this._document.options.references);

    return { xml };
  }

  /**
   * The current diagram as a standalone SVG: shortcut for
   * `exportDiagram({ format: 'svg' })`.
   */
  async exportSvg(): Promise<string> {
    const result = await this.exportDiagram({ format: 'svg' });

    return result.content as string;
  }

  /**
   * What the component can export (urban-* export standard). Static:
   * available before any load, attached to the page or not.
   */
  async getExportCapabilities(): Promise<ExportCapabilities> {
    return exportCapabilities();
  }

  /**
   * Produces an export of the loaded process (urban-* export standard).
   * Independent of the display: the same content whether the element is
   * visible, hidden, off screen or never attached; no side effect.
   */
  async exportDiagram(request: ExportRequest): Promise<ExportResult> {

    // an unknown format, genre, version or option is refused first
    resolveRequest(request);

    if (!this._document) {
      throw new ExportError('EXPORT_NO_DOCUMENT', 'aucun processus chargé');
    }

    let xml: string;

    try {
      xml = (await this.save()).xml;
    } catch (cause: any) {
      throw new ExportError('EXPORT_FAILED',
        `le processus n'a pas pu être lu : ${ cause?.message || cause }`, undefined, cause);
    }

    return exportDocument(xml, request);
  }

  /**
   * Centres the drawing on the screen with a zoom large enough to read
   * it (see `FitOptions`). Returns the zoom applied, or null when the
   * element is not displayed.
   */
  fit(options: FitOptions = {}): number | null {
    return this._editor ? this._editor.fit(options) : null;
  }

  /**
   * Searches the objects placed in the views of the process by their
   * label (see `UrbanBpmnEditor.search`), or lets the `search` delegate
   * choose: their key and label. Empty list, without calling the
   * delegate, when no process is shown (nothing loaded, or the element
   * was never put in the page).
   */
  async search(texte: string): Promise<ObjectMatch[]> {
    if (typeof texte !== 'string') {
      throw new TypeError('search : le texte cherché doit être une chaîne');
    }

    return this._editor && this._inEditor ? this._editor.search(texte) : [];
  }

  /**
   * Selects the object of the given identifier on the diagram —
   * `type/CLÉ` for an attached element (see `UrbanBpmnEditor.select`).
   * Resolves to false, changing nothing, when no view places it or no
   * process is shown.
   */
  async select(cle: ObjectId): Promise<boolean> {
    if (typeof cle !== 'string') {
      throw new TypeError('select : la clé de l\'objet doit être une chaîne');
    }

    return this._editor && this._inEditor ? this._editor.select(cle) : false;
  }

  /**
   * Keeps the selection for a paste, like Ctrl + C (see
   * `UrbanBpmnEditor.copy`). Returns how many objects were copied and
   * emits `copy`; 0, without event, when nothing is selected, in
   * read-only mode or when no process is shown.
   */
  copy(): number {
    return this._editor && this._inEditor ? this._editor.copy() : 0;
  }

  /**
   * Pastes what is copied into the displayed view, like Ctrl + V (see
   * `UrbanBpmnEditor.paste`): `position` is where the top-left corner
   * of the group goes, in diagram coordinates. Resolves to the report,
   * also emitted as `paste`; to null when nothing would be pasted.
   */
  async paste(position?: { x: number, y: number }): Promise<PasteReport | null> {
    if (position !== undefined && (!position || typeof position !== 'object' ||
        !Number.isFinite(position.x) || !Number.isFinite(position.y))) {
      throw new TypeError('paste : la position doit être { x, y }, en coordonnées du dessin');
    }

    return this._editor && this._inEditor ? this._editor.paste(position) : null;
  }

  /** Whether `paste()` would paste (to grey out a host button). */
  canPaste(): boolean {
    return !!this._editor && this._inEditor && this._editor.canPaste();
  }

  /** Drops a host tool (see the drop delegate). */
  async drop(cle: string, position?: { x: number, y: number }): Promise<void> {
    return this._requireEditor().drop(cle, position);
  }

  /** Attaches an element (null: the diagram root) to a host object. */
  async attach(elementId: string | null = null): Promise<ReferencedObject | null> {
    return this._requireEditor().attach(elementId);
  }

  /** Removes the reference of an element (null: the diagram root). */
  detach(elementId: string | null = null): void {
    this._requireEditor().detach(elementId);
  }

  private _requireEditor(): UrbanBpmnEditor {
    if (!this._editor) {
      throw new Error('composant non attaché au document');
    }

    return this._editor;
  }

  private _createEditor(): void {
    this._editor?.destroy();

    if (!this._root) {
      return;
    }

    this._root.innerHTML = '';

    const container = document.createElement('div');
    container.style.width = '100%';
    container.style.height = '100%';
    this._root.appendChild(container);

    this._editor = new UrbanBpmnEditor({
      container,
      delegates: this._delegates,
      readOnly: this.readOnly,
      palette: this.palette
    });

    this._editor.on('changed', (detail) => this._dispatch('changed', detail));
    this._editor.on('selection', (detail) => this._dispatch('selection', detail));
    this._editor.on('copy', (detail) => this._dispatch('copy', detail));
    this._editor.on('paste', (detail) => this._dispatch('paste', detail));
    this._editor.on('import.done', (detail) => {
      if (!this._quiet) {
        this._dispatch('import-done', detail);
      }
    });
  }

  private _dispatch(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));
  }
}

/** Registers `<urban-bpmn>` (idempotent). */
export function register(): void {
  if (typeof customElements !== 'undefined' &&
      !customElements.get('urban-bpmn')) {
    customElements.define('urban-bpmn', UrbanBpmnElement);
  }
}
