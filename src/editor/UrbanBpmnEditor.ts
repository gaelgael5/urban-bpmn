/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The component facade: loads a standard BPMN 2.0 XML, renders it
 * through bpmn-js, reports selections and modifications, applies the
 * up-to-date names of the referenced host objects, and hands a
 * standard BPMN 2.0 XML back (references included, as `urban:cle` /
 * `urban:type` extension attributes).
 *
 * Same conventions as the `UrbanArchimateEditor` facade of
 * urban-archimate: `container` / `delegates` / `readOnly` options,
 * `load` / `save` methods, `on` / `off` listeners, `changed` /
 * `selection` / `import.done` events.
 */

import Modeler from 'bpmn-js/lib/Modeler';
import NavigatedViewer from 'bpmn-js/lib/NavigatedViewer';
import SelectionModule from 'diagram-js/lib/features/selection';
import LassoToolModule from 'diagram-js/lib/features/lasso-tool';

import urbanModdle from '../moddle/urban.json';

import AtelierPaletteModule from '../palette/AtelierPaletteModule.ts';

import ShadowHoverFixModule from './ShadowHoverFixModule.ts';
import ActivityLabelModule from './ActivityLabelModule.ts';
import { copiedCount, pasteAt, pasteReport, treeCount } from './clipboard.ts';

import { PropertyPanel } from '../properties/PropertyPanel.ts';

import { Toolbox, type ArmedTool } from '../toolbox/Toolbox.ts';

import {
  applyReferenceNames,
  extensionWith,
  referenceId,
  referenceOf,
  sameObject,
  setReferenceOn,
  splitReferenceId,
  type Reference
} from '../references/reference.ts';

import { exportDocument } from '../export/exportDocument.ts';
import { drawnElements, modelFrame, rootOf } from '../export/drawing.ts';

import { completeLayout, type LayoutReport } from '../layout/autoLayout.ts';

import type {
  Avertissement,
  CollaborationMembre,
  Delegates,
  DropResult,
  EditorOptions,
  FitOptions,
  LoadOptions,
  ObjectId,
  ObjectMatch,
  PaletteChoice,
  PasteReport,
  ReferencedObject,
  SaveResult,
  SelectionElement
} from '../contract/types.ts';

import {
  delegatedMatches,
  placedObjects,
  searchCandidates,
  searchObjects
} from './objectSearch.ts';

type Listener = (payload: unknown) => void;

interface Point {
  x: number;
  y: number;
}

/**
 * A new process: what an empty (or missing) XML loads — one process
 * with one start event, ready to edit.
 */
export const INITIAL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
                  id="Definitions_nouveau"
                  targetNamespace="https://github.com/gaelgael5/urban-bpmn/schema/1.0">
  <bpmn:process id="Process_nouveau" isExecutable="false">
    <bpmn:startEvent id="StartEvent_nouveau" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_nouveau">
    <bpmndi:BPMNPlane id="BPMNPlane_nouveau" bpmnElement="Process_nouveau">
      <bpmndi:BPMNShape id="StartEvent_nouveau_di" bpmnElement="StartEvent_nouveau">
        <dc:Bounds x="179" y="159" width="36" height="36" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

export class UrbanBpmnEditor {

  private _viewer: any;
  private _container: HTMLElement;
  private _delegates: Delegates;
  private _readOnly: boolean;
  private _palette: PaletteChoice;

  private _references: ReferencedObject[] = [];
  private _listeners = new Map<string, Set<Listener>>();
  private _importing = false;
  private _switchingView = false;
  private _banner: HTMLElement | null = null;
  private _canvasHost: HTMLElement;
  private _panel: PropertyPanel | null = null;
  private _toolbox: Toolbox | null = null;
  private _toolboxHost: HTMLElement | null = null;
  private _armedTool: ArmedTool | null = null;
  private _placing = false;

  /** Pointer over the drawing (viewport coordinates), for Ctrl + V. */
  private _pointer: Point | null = null;

  constructor(options: EditorOptions) {
    this._container = options.container;
    this._delegates = options.delegates || {};
    this._readOnly = !!options.readOnly;
    this._palette = options.palette || 'atelier';

    // layout: [ canvas | property panel ] inside the host container
    this._container.classList.add('ub-editeur');
    this._container.style.display = 'flex';

    if (!this._readOnly) {
      this._toolboxHost = document.createElement('div');
      this._toolboxHost.className = 'ub-toolbox-colonne';
      this._toolboxHost.style.cssText = [
        'flex: 0 0 200px',
        'box-sizing: border-box',
        'padding: 10px',
        'border-right: 1px solid var(--ub-bordure, #ddd)',
        'overflow: auto',
        'font: 13px/1.4 var(--ub-police, system-ui, sans-serif)',
        'display: none'
      ].join(';');
      this._container.appendChild(this._toolboxHost);

      this._toolbox = new Toolbox({
        container: this._toolboxHost,
        onArm: (tool) => {
          this._armedTool = tool;
        },
        onDrop: (tool, clientX, clientY) => {
          if (!tool.cle || this._placing) {
            return;
          }

          // released outside the working surface: cancelled
          const rect = this._canvasHost.getBoundingClientRect();

          if (clientX < rect.left || clientX > rect.right ||
              clientY < rect.top || clientY > rect.bottom) {
            return;
          }

          void this._performToolDrop(tool.cle, this._clientPosition(clientX, clientY));
        }
      });
    }

    this._canvasHost = document.createElement('div');
    this._canvasHost.className = 'ub-canvas';
    this._canvasHost.style.cssText = 'flex: 1 1 auto; min-width: 0; height: 100%; position: relative';
    this._container.appendChild(this._canvasHost);

    if (!this._readOnly) {
      this._canvasHost.addEventListener('click', (event) => {
        void this._onCanvasClick(event);
      });
    }

    const ViewerClass: any = this._readOnly ? NavigatedViewer : Modeler;

    this._viewer = new ViewerClass({
      container: this._canvasHost,
      additionalModules: this._readOnly

        // read-only: selection (click, Shift + click, lasso, select())
        // without any editing
        ? [ SelectionModule, LassoToolModule, ActivityLabelModule ]
        : [
          ...(this._palette === 'atelier' ? [ AtelierPaletteModule ] : []),
          ShadowHoverFixModule,
          ActivityLabelModule
        ],
      moddleExtensions: { urban: urbanModdle }
    });

    if (!this._readOnly) {

      // Ctrl + V pastes at once, under the pointer (see clipboard.ts)
      const editorActions = this._viewer.get('editorActions', false);

      if (editorActions && editorActions.isRegistered('paste')) {
        editorActions.unregister('paste');
        editorActions.register('paste', () => {
          void this.paste();
        });
      }

      // the pointer over the drawing (not over the palette)
      this._canvasHost.addEventListener('pointermove', (event) => {
        const overPalette = event.target instanceof Element && event.target.closest('.djs-palette');

        this._pointer = overPalette ? null : { x: event.clientX, y: event.clientY };
      });

      this._canvasHost.addEventListener('pointerleave', () => {
        this._pointer = null;
      });

      this._panel = new PropertyPanel({
        parent: this._container,
        getViewer: () => this._viewer,
        canAttach: () => !!this._delegates.attach,
        onAttach: (elementId) => this.attach(elementId),
        onDetach: (elementId) => this.detach(elementId)
      });
    }

    const eventBus = this._viewer.get('eventBus');

    // one modification = one command = one 'changed' event; nothing
    // is emitted while an import applies the reference names
    eventBus.on('commandStack.changed', () => {

      // the reference dots follow the elements: pasted, undone, redone
      this._refreshIndicators();

      if (!this._importing) {
        this._emit('changed', { scope: 'model' });
      }
    });

    eventBus.on('selection.changed', (event: any) => {

      // an import, or select() opening a view, clears the selection on
      // its way: not a selection
      if (this._importing || this._switchingView) {
        return;
      }

      const selection: any[] = event.newSelection || [];

      this._panel?.setElement(selection[0] || null);
      this._emitSelection(selection);
    });

    // Ctrl + C, Ctrl + X and copy() — not Ctrl + D, which duplicates
    // without the clipboard
    eventBus.on('copyPaste.elementsCopied', (event: any) => {
      const count = event.hints && event.hints.clip === false ? 0 : treeCount(event.tree);

      if (count) {
        this._emit('copy', { count });
      }
    });

    if (!this._readOnly) {
      eventBus.on('element.changed', (event: any) => {
        this._panel?.refresh(event.element);
      });
    }
  }

  /** The host delegates (toolbox, drop, action, attach, search). */
  get delegates(): Delegates {
    return this._delegates;
  }

  set delegates(delegates: Delegates) {
    this._delegates = delegates || {};

    void this._refreshToolbox();
  }

  get readOnly(): boolean {
    return this._readOnly;
  }

  /** Palette choice (`'atelier'` by default). */
  get palette(): PaletteChoice {
    return this._palette;
  }

  /** The underlying bpmn-js instance (escape hatch). */
  getDiagram(): any {
    return this._viewer;
  }

  /**
   * The referenced host objects as currently known: the objects (type
   * and key) found in the process, with the names being displayed.
   */
  get references(): ReferencedObject[] {
    const seen = new Map<ObjectId, ReferencedObject>();

    for (const element of this._viewer.get('elementRegistry').getAll()) {
      const bo = element.businessObject;
      const ref = bo && referenceOf(bo);

      if (ref && !seen.has(referenceId(ref))) {
        seen.set(referenceId(ref), {
          cle: ref.cle,
          nom: bo.name || '',
          type: ref.type
        });
      }
    }

    return [ ...seen.values() ];
  }

  /**
   * Loads a BPMN 2.0 XML. An empty (or missing) XML loads a new
   * process with a start event. An invalid XML is refused with the
   * bpmn-moddle message; import warnings are returned and emitted
   * through `import.done`.
   */
  async load(
      xml?: string | null,
      options: LoadOptions = {}
  ): Promise<{ warnings: unknown[]; layout: LayoutReport }> {
    this._references = [ ...(options.references || []) ];

    const effective = xml && xml.trim() ? xml : INITIAL_XML;

    this._importing = true;

    try {
      // a process without drawing (bpmndi) is laid out first: bpmn-js
      // only shows what is drawn
      const { xml: drawn, layout } = await completeLayout(effective);
      const { warnings } = await this._viewer.importXML(drawn);

      this._applyReferences();
      this._refreshIndicators();

      // centred and readable; a hidden editor (display:none, detached)
      // keeps the default zoom until the host calls fit() once shown
      this.fit();

      // a load starts without selection
      this._panel?.setElement(null);

      this._emit('import.done', { warnings, layout });

      await this._refreshToolbox();

      return { warnings, layout };
    } finally {
      this._importing = false;
    }
  }

  /**
   * Centres the drawing in the visible surface and adjusts the zoom so
   * that it is large enough to be read: the largest zoom that makes the
   * drawing fit, kept between `minZoom` (readability floor) and
   * `maxZoom`. Returns the zoom applied, or null when the surface is not
   * displayed (nothing to fit into). Display only: no `changed` event,
   * the selection and the document are untouched.
   */
  fit(options: FitOptions = {}): number | null {
    const minZoom = options.minZoom ?? 0.7;
    const maxZoom = options.maxZoom ?? 1.5;
    const padding = options.padding ?? 40;

    for (const [ name, value ] of Object.entries({ minZoom, maxZoom, padding })) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (name !== 'padding' && value === 0)) {
        throw new RangeError(`fit : ${ name } doit être un nombre positif`);
      }
    }

    if (minZoom > maxZoom) {
      throw new RangeError('fit : minZoom ne peut pas dépasser maxZoom');
    }

    const canvas = this._viewer.get('canvas');
    const { width, height } = canvas.getSize();

    if (!width || !height) {
      return null;
    }

    // the drawing's frame comes from the model, not from the rendered SVG
    const frame = modelFrame(drawnElements(this._viewer));

    const zoom = frame
      ? Math.min(maxZoom, Math.max(minZoom, Math.min(
        (width - 2 * padding) / Math.max(frame.width, 1),
        (height - 2 * padding) / Math.max(frame.height, 1))))
      : 1;

    const centre = frame
      ? { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
      : { x: width / 2, y: height / 2 };

    canvas.viewbox({
      x: centre.x - width / zoom / 2,
      y: centre.y - height / zoom / 2,
      width: width / zoom,
      height: height / zoom
    });

    return zoom;
  }

  /**
   * Searches the objects (elements and relations) placed in the views
   * of the process — the main diagram and the plane of each collapsed
   * sub-process: those whose label — the name drawn on the diagram, or
   * the key of an object without name — contains the text, case and
   * accents ignored. Resolves to their key and label; labels that start
   * with the text first, then the others, each group in alphabetical
   * order. An empty text lists every placed object; no process loaded
   * gives an empty list.
   *
   * With the `search` delegate, the host chooses the result from every
   * placed object (see `Delegates.search`).
   *
   * Read-only: nothing changes on the diagram, no event.
   */
  async search(texte: string): Promise<ObjectMatch[]> {
    if (typeof texte !== 'string') {
      throw new TypeError('search : le texte cherché doit être une chaîne');
    }

    if (!this._viewer.getDefinitions()) {
      return [];
    }

    // the objects and their labels at the time of the call
    const objects = placedObjects(this._viewer);
    const delegate = this._delegates.search;

    if (!delegate) {
      return searchObjects(objects.values(), texte);
    }

    const answer = await delegate(texte, searchCandidates(objects, texte));

    return delegatedMatches(objects, answer);
  }

  /**
   * Selects the object of the given identifier (as search() returns
   * it: `type/CLÉ` for an attached element, see ObjectId): every place
   * of it in the displayed view. When the displayed view does not
   * place it, the first view that does is opened first. The selection
   * is scrolled into sight when it is out of the screen, zoom
   * unchanged. Emits `selection`, like a click; the process and the
   * drawing do not change (works in read-only mode).
   *
   * A key alone (`CRM`) is accepted when it designates one placed host
   * object only. Resolves to false, changing nothing, when no process
   * is loaded or no view places the object — or a key alone designates
   * several.
   */
  async select(cle: ObjectId): Promise<boolean> {
    if (typeof cle !== 'string') {
      throw new TypeError('select : la clé de l\'objet doit être une chaîne');
    }

    if (!this._viewer.getDefinitions()) {
      return false;
    }

    const objects = placedObjects(this._viewer);
    let placed = objects.get(cle);

    // a key alone (an older host): accepted when it designates one
    // placed host object only
    if (!placed) {
      const sameKey = [ ...objects.values() ].filter((object) => {
        const ref = referenceOf(object.places[0].businessObject);

        return !!ref && ref.cle === cle;
      });

      placed = sameKey.length === 1 ? sameKey[0] : undefined;
    }

    if (!placed) {
      return false;
    }

    const canvas = this._viewer.get('canvas');
    const shown = canvas.getRootElement();

    const view = placed.places.some((place) => rootOf(place) === shown)
      ? shown
      : rootOf(placed.places[0]);

    if (view !== shown) {

      // opening a view clears the selection on its way: not a selection
      this._switchingView = true;

      try {
        canvas.setRootElement(view);
      } finally {
        this._switchingView = false;
      }
    }

    const places = placed.places.filter((place) => rootOf(place) === view);

    this._viewer.get('selection').select(places);

    // hidden component: no screen to scroll on
    const { width, height } = canvas.getSize();

    if (width && height) {
      canvas.scrollToElement(places, 80);
    }

    return true;
  }

  /**
   * Keeps the selection of the displayed view for a paste, like
   * Ctrl + C: the selected elements, relations, notes and frames, with
   * what is drawn inside them, and the relations between copied
   * elements. A snapshot: later changes to the originals do not reach
   * it. The clipboard belongs to this editor (not the system's) and
   * survives loading another process.
   *
   * Returns how many objects were copied and emits `copy`; 0, without
   * event, when nothing is selected (the previous copy stays), in
   * read-only mode or without process.
   */
  copy(): number {
    const copyPaste = this._viewer.get('copyPaste', false);

    if (!copyPaste || !this._viewer.getDefinitions()) {
      return 0;
    }

    const selected = this._viewer.get('selection').get();

    if (!selected.length) {
      return 0;
    }

    return treeCount(copyPaste.copy(selected));
  }

  /**
   * Whether `paste()` would paste: something is copied, a process is
   * loaded, and the editor is not read-only.
   */
  canPaste(): boolean {
    return !this._readOnly && !!this._viewer.getDefinitions() && copiedCount(this._viewer) > 0;
  }

  /**
   * Pastes what is copied into the displayed view, as NEW BPMN
   * elements, in ONE command (one undo, one `changed` event), like
   * Ctrl + V; the pasted elements become the selection. An attached
   * element stays attached: its host object is placed once more.
   *
   * `position`: where the top-left corner of the group goes, in
   * diagram coordinates. Without it, the group is centred under the
   * pointer when the pointer is over the drawing, otherwise in the
   * middle of the visible part. It goes into the deepest shape there
   * that may receive it under the BPMN rules (a lane, a pool, an
   * expanded sub-process…), else into one of its parents, else into
   * the view itself; links come along only between copied elements.
   *
   * Resolves to the report, also emitted as `paste`. When nothing can
   * receive the group (outside any pool of a collaboration), nothing
   * changes: the report says why in `refusal`, also shown in a banner.
   * Resolves to null, doing nothing, when nothing is copied, in
   * read-only mode, without process, or while a drop is under way.
   */
  async paste(position?: Point): Promise<PasteReport | null> {
    if (position !== undefined && (!position || typeof position !== 'object' ||
        !Number.isFinite(position.x) || !Number.isFinite(position.y))) {
      throw new TypeError('paste : la position doit être { x, y }, en coordonnées du dessin');
    }

    if (!this.canPaste() || this._placing) {
      return null;
    }

    const outcome = position
      ? pasteAt(this._viewer, position, { corner: true })
      : pasteAt(this._viewer, this._pointer
        ? this._clientPosition(this._pointer.x, this._pointer.y)
        : this._viewportCenter());

    if (!outcome) {
      return null;
    }

    let report: PasteReport;

    if ('refused' in outcome) {
      report = {
        placed: [],
        notes: 0,
        frames: 0,
        refusal: 'Impossible de coller ici : aucune forme ne peut recevoir ces éléments '
          + 'à cet endroit (placez-les dans une piscine, par exemple).'
      };

      this._showAvertissement('', { message: report.refusal! });
    } else {
      report = pasteReport(outcome.pasted);
    }

    this._emit('paste', report);

    return report;
  }

  /** The current process as standard BPMN 2.0 XML, diagram included. */
  async save(): Promise<SaveResult> {
    const { xml } = await this._viewer.saveXML({ format: true });

    if (!xml) {
      throw new Error('bpmn-js n\'a rendu aucun XML');
    }

    return { xml };
  }

  /**
   * The current diagram as a standalone SVG image — the `svg` export of
   * the urban-* export standard, with its default options. Independent
   * of the display (hidden or detached editors export the same image).
   */
  async exportSvg(): Promise<string> {
    const { xml } = await this.save();
    const result = await exportDocument(xml, { format: 'svg' });

    return result.content as string;
  }

  /**
   * Drops a host tool: calls the drop delegate once with the key,
   * then creates the BPMN element the host asked for, attached to the
   * key. Shows the warning returned by the host, if any.
   */
  async drop(cle: string, position?: Point): Promise<void> {
    if (this._readOnly) {
      throw new Error('lecture seule : pose impossible');
    }

    const drop = this._delegates.drop;

    if (!drop) {
      throw new Error('délégué de pose non fourni');
    }

    const result = await drop(cle);

    // a tool key `type/CLÉ` designates the host object: attached to
    // the key CLÉ, with that type unless the host gives one
    const identifier = splitReferenceId(cle);
    const key = identifier ? identifier.cle : cle;
    const type = result.type || (identifier ? identifier.type : undefined);

    await this._place(key, { ...result, type }, position || this._viewportCenter());

    this._refreshIndicators();

    if (result.avertissement) {
      this._showAvertissement(cle, result.avertissement);
    }
  }

  /**
   * Attaches an existing element (or, with `null`, the diagram root —
   * the collaboration, or the process it details) to a host object:
   * calls the attach delegate, which opens the host's own picker and
   * returns the chosen object, or `null` when the person cancelled.
   * The element takes the object's name; a collaboration already
   * attached is refused (remove the reference first, or drop the
   * collaboration tool again to replace it with confirmation).
   */
  async attach(elementId: string | null = null): Promise<ReferencedObject | null> {
    if (this._readOnly) {
      throw new Error('lecture seule : rattachement impossible');
    }

    const attach = this._delegates.attach;

    if (!attach) {
      throw new Error('délégué de rattachement non fourni');
    }

    const element = this._elementOrRoot(elementId);
    const bo = element.businessObject;
    const current = referenceOf(bo);

    if (bo.$type === 'bpmn:Collaboration' && current) {
      throw new Error(
        `la collaboration est déjà rattachée à « ${ referenceId(current) } » : ` +
        'retirez d\'abord la référence'
      );
    }

    const ref = await attach({
      elementId: element.id,
      type: bo.$type,
      cle: current ? referenceId(current) : undefined
    });

    if (!ref) {
      return null;
    }

    this._viewer.get('modeling').updateProperties(element, {
      name: ref.nom,
      extensionElements: extensionWith(
        bo,
        { cle: ref.cle, type: ref.type },
        this._viewer.get('bpmnFactory')
      )
    });

    this._refreshIndicators();

    return ref;
  }

  /** Removes the reference of an element (or of the diagram root). */
  detach(elementId: string | null = null): void {
    if (this._readOnly) {
      throw new Error('lecture seule : rattachement impossible');
    }

    const element = this._elementOrRoot(elementId);

    this._viewer.get('modeling').updateProperties(element, {
      extensionElements: extensionWith(
        element.businessObject,
        null,
        this._viewer.get('bpmnFactory')
      )
    });

    this._refreshIndicators();
  }

  on(event: string, listener: Listener): void {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }

    this._listeners.get(event)!.add(listener);
  }

  off(event: string, listener: Listener): void {
    this._listeners.get(event)?.delete(listener);
  }

  destroy(): void {
    this._banner?.remove();
    this._banner = null;
    this._listeners.clear();
    this._panel?.destroy();
    this._panel = null;
    this._toolbox?.destroy();
    this._toolbox = null;
    this._toolboxHost?.remove();
    this._toolboxHost = null;
    this._viewer.destroy();
    this._canvasHost.remove();
  }

  // -------------------------------------------------------------------------
  // internals
  // -------------------------------------------------------------------------

  /**
   * Applies the up-to-date names of the referenced objects: an
   * element attached to a key displays the name the host passed, even
   * when the XML carries an older one. Applied at import, outside the
   * command stack: no 'changed' event, and the next save naturally
   * carries the new names.
   */
  private _applyReferences(): void {
    const eventBus = this._viewer.get('eventBus');

    const changed = applyReferenceNames(
      this._viewer.get('elementRegistry'),
      this._references
    );

    for (const element of changed) {
      eventBus.fire('element.changed', { element });

      if (element.label) {
        eventBus.fire('element.changed', { element: element.label });
      }
    }
  }

  private async _place(cle: string, result: DropResult, position: Point): Promise<void> {
    switch (result.genre) {

      case 'participant':

        // a host object placed as a pool is a black box: no process,
        // it can be detailed later
        this._createParticipant(
          { cle, nom: result.nom, type: result.type },
          position,
          { boiteNoire: true }
        );
        break;

      case 'collaboration':
        await this._poseCollaboration(cle, result, position);
        break;

      case 'couloir':
        this._createLane(cle, result, position);
        break;

      case 'objet-donnees':
        this._createFlowShape('bpmn:DataObjectReference', cle, result, position);
        break;

      case 'stockage-donnees':
        this._createFlowShape('bpmn:DataStoreReference', cle, result, position);
        break;

      default:
        throw new Error(`genre d'élément inconnu : ${ result.genre }`);
    }
  }

  /**
   * Attaches the diagram's collaboration to the key (one per file —
   * replacing an existing attachment asks for confirmation), after
   * proposing the host's member list: already-placed members are
   * skipped, checked ones are created as if dropped one by one.
   */
  private async _poseCollaboration(
    cle: string,
    result: DropResult,
    position: Point
  ): Promise<void> {
    const canvas = this._viewer.get('canvas');

    // replacement of an existing attachment: ask first
    const rootBo = canvas.getRootElement().businessObject;

    if (rootBo && rootBo.$type === 'bpmn:Collaboration') {
      const existing = referenceOf(rootBo);
      const dropped = { cle, type: result.type };

      if (existing && !sameObject(existing, dropped)) {
        const ok = await this._confirm(
          `La collaboration est déjà rattachée à « ${ referenceId(existing) } ». ` +
          `Remplacer par « ${ referenceId(dropped) } » ?`
        );

        if (!ok) {
          return;
        }
      }
    }

    // members not placed yet, chosen by the person
    const candidats = (result.membres || []).filter(
      (membre) => membre.genre !== 'collaboration' && !this._isPlaced(membre)
    );

    let retenus: CollaborationMembre[] = [];

    if (candidats.length) {
      const choix = await this._chooseMembres(candidats);

      if (choix === null) {
        return;
      }

      retenus = choix;
    }

    let pos = { ...position };

    for (const membre of retenus) {
      await this._place(
        membre.cle,
        { nom: membre.nom, type: membre.type, genre: membre.genre },
        pos
      );

      pos = { x: pos.x, y: pos.y + 200 };
    }

    // attach the collaboration itself
    const newRoot = this._viewer.get('canvas').getRootElement();
    const newRootBo = newRoot.businessObject;

    if (!newRootBo || newRootBo.$type !== 'bpmn:Collaboration') {
      throw new Error('aucune collaboration dans le diagramme : posez d\'abord un participant');
    }

    this._viewer.get('modeling').updateProperties(newRoot, {
      name: result.nom,
      extensionElements: extensionWith(
        newRootBo,
        { cle, type: result.type },
        this._viewer.get('bpmnFactory')
      )
    });
  }

  private _createParticipant(
    ref: ReferencedObject,
    position: Point,
    options: { boiteNoire?: boolean } = {}
  ): any {
    const bpmnFactory = this._viewer.get('bpmnFactory');
    const elementFactory = this._viewer.get('elementFactory');
    const modeling = this._viewer.get('modeling');
    const canvas = this._viewer.get('canvas');

    if (options.boiteNoire &&
        canvas.getRootElement().businessObject.$type === 'bpmn:Process') {

      // the first participant created on a process diagram absorbs the
      // existing process (bpmn-js wrap behavior); give that process its
      // own pool first, so the host pool stays a black box
      const wrapper = elementFactory.createParticipantShape({});

      modeling.createShape(wrapper, this._viewportCenter(), canvas.getRootElement());
    }

    const bo = bpmnFactory.create('bpmn:Participant', { name: ref.nom });

    if (ref.cle) {
      setReferenceOn(bo, { cle: ref.cle, type: ref.type }, bpmnFactory);
    }

    const shape = elementFactory.createParticipantShape({
      businessObject: bo,
      isExpanded: !options.boiteNoire
    });

    return modeling.createShape(shape, position, canvas.getRootElement());
  }

  private _createLane(cle: string, result: DropResult, position: Point): void {
    const modeling = this._viewer.get('modeling');
    const eventBus = this._viewer.get('eventBus');

    // dropped into the participant under the click; without one, the
    // first participant of the diagram; without any, one is created
    let participant = this._participantAt(position) || this._firstParticipant();

    if (!participant) {
      participant = this._createParticipant({ cle: '', nom: '' }, position);
    }

    const lane = modeling.addLane(participant, 'bottom');

    // host-driven data, set outside the command stack: the drop stays
    // a single modification (one command, one 'changed' event)
    const bo = lane.businessObject;
    bo.name = result.nom;

    setReferenceOn(bo, { cle, type: result.type }, this._viewer.get('bpmnFactory'));

    eventBus.fire('element.changed', { element: lane });
  }

  private _createFlowShape(
    type: string,
    cle: string,
    result: DropResult,
    position: Point
  ): void {
    const bpmnFactory = this._viewer.get('bpmnFactory');
    const elementFactory = this._viewer.get('elementFactory');
    const modeling = this._viewer.get('modeling');
    const canvas = this._viewer.get('canvas');

    const bo = bpmnFactory.create(type, { name: result.nom });

    setReferenceOn(bo, { cle, type: result.type }, bpmnFactory);

    const root = canvas.getRootElement();
    const parent = root.businessObject &&
      root.businessObject.$type === 'bpmn:Collaboration'
      ? this._participantAt(position) || this._firstParticipant()
      : root;

    if (!parent) {
      throw new Error('aucun participant pour accueillir l\'objet');
    }

    const shape = elementFactory.createShape({ type, businessObject: bo });

    modeling.createShape(shape, position, parent);
  }

  private _participantAt(position: Point): any {
    return this._viewer.get('elementRegistry').filter(
      (element: any) =>
        element.businessObject &&
        element.businessObject.$type === 'bpmn:Participant' &&
        !element.labelTarget &&
        position.x >= element.x && position.x <= element.x + element.width &&
        position.y >= element.y && position.y <= element.y + element.height
    )[0] || null;
  }

  private _firstParticipant(): any {
    return this._viewer.get('elementRegistry').filter(
      (element: any) =>
        element.businessObject &&
        element.businessObject.$type === 'bpmn:Participant' &&
        !element.labelTarget
    )[0] || null;
  }

  /** Whether an element is already attached to this host object. */
  private _isPlaced(object: Reference): boolean {
    return this._viewer.get('elementRegistry').getAll().some((element: any) => {
      const bo = element.businessObject;
      const ref = bo && referenceOf(bo);

      return !!ref && sameObject(ref, object);
    });
  }

  private _elementOrRoot(elementId: string | null): any {
    if (elementId === null) {
      return this._viewer.get('canvas').getRootElement();
    }

    const element = this._viewer.get('elementRegistry').get(elementId);

    if (!element) {
      throw new Error(`élément inconnu : ${ elementId }`);
    }

    return element;
  }

  /** A discreet dot on every element attached to a host object. */
  private _refreshIndicators(): void {
    const overlays = this._viewer.get('overlays', false);

    if (!overlays) {
      return;
    }

    const canvas = this._viewer.get('canvas');

    for (const element of this._viewer.get('elementRegistry').getAll()) {
      if (element.labelTarget || element === canvas.getRootElement()) {
        continue;
      }

      overlays.remove({ element, type: 'ub-reference' });

      const ref = element.businessObject && referenceOf(element.businessObject);

      if (!ref) {
        continue;
      }

      const dot = document.createElement('div');
      dot.className = 'ub-indicateur-reference';
      dot.title = referenceId(ref);
      dot.style.cssText = [
        'width: 8px',
        'height: 8px',
        'border-radius: 50%',
        'background: var(--ub-accent, #1a73e8)',
        'border: 1px solid #fff',
        'box-sizing: border-box'
      ].join(';');

      overlays.add(element, 'ub-reference', {
        position: { top: -4, left: -4 },
        html: dot
      });
    }
  }

  /** Fills the toolbox from the host delegate; hides it without one. */
  private async _refreshToolbox(): Promise<void> {
    if (!this._toolbox || !this._toolboxHost) {
      return;
    }

    const toolbox = this._delegates.toolbox;

    if (!toolbox) {
      this._toolboxHost.style.display = 'none';
      return;
    }

    try {
      const groups = await toolbox({ palette: this._palette });

      this._toolbox.setGroups(groups || []);
      this._toolboxHost.style.display = '';
    } catch (error: any) {
      this._toolboxHost.style.display = '';
      this._toolbox.showError(String(error?.message || error));
    }
  }

  /** Places the armed tool where the diagram was clicked. */
  private async _onCanvasClick(event: MouseEvent): Promise<void> {
    const armed = this._armedTool;

    if (!armed || !armed.cle || this._placing) {
      return;
    }

    // only clicks on the diagram surface, not on the bpmn-js palette
    if (!(event.target instanceof Element) ||
        !event.target.closest('.djs-container') ||
        event.target.closest('.djs-palette')) {
      return;
    }

    await this._performToolDrop(armed.cle, this._clientPosition(event.clientX, event.clientY));
  }

  /** Shared drop path of the toolbox: busy indicator, error, disarm. */
  private async _performToolDrop(cle: string, position: Point): Promise<void> {
    this._placing = true;
    this._toolbox?.setBusy(true);

    try {
      await this.drop(cle, position);
      this._toolbox?.setBusy(false);
    } catch (error: any) {

      // host error: nothing is placed, the message is displayed
      this._toolbox?.setBusy(false);
      this._toolbox?.showError(String(error?.message || error));
    } finally {
      this._placing = false;
      this._toolbox?.disarm();
      this._armedTool = null;
    }
  }

  /** Viewport coordinates → diagram coordinates (zoom and scroll). */
  private _clientPosition(clientX: number, clientY: number): Point {
    const canvas = this._viewer.get('canvas');
    const rect = this._canvasHost.getBoundingClientRect();
    const viewbox = canvas.viewbox();

    return {
      x: viewbox.x + (clientX - rect.left) / viewbox.scale,
      y: viewbox.y + (clientY - rect.top) / viewbox.scale
    };
  }

  /** Non-blocking in-component confirmation dialog. */
  private _confirm(message: string): Promise<boolean> {
    return new Promise((resolve) => {
      const { root, close } = this._openDialog();

      const text = document.createElement('p');
      text.className = 'ub-dialogue-message';
      text.style.margin = '0 0 10px';
      text.textContent = message;
      root.appendChild(text);

      const buttons = document.createElement('div');
      buttons.style.cssText = 'display: flex; gap: 8px; justify-content: flex-end';

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'ub-dialogue-annuler';
      cancel.textContent = 'Annuler';
      cancel.addEventListener('click', () => {
        close();
        resolve(false);
      }, { once: true });

      const confirm = document.createElement('button');
      confirm.type = 'button';
      confirm.className = 'ub-dialogue-confirmer';
      confirm.textContent = 'Remplacer';
      confirm.addEventListener('click', () => {
        close();
        resolve(true);
      }, { once: true });

      buttons.appendChild(cancel);
      buttons.appendChild(confirm);
      root.appendChild(buttons);
    });
  }

  /** Member picker for a collaboration drop; null when cancelled. */
  private _chooseMembres(
    membres: CollaborationMembre[]
  ): Promise<CollaborationMembre[] | null> {
    return new Promise((resolve) => {
      const { root, close } = this._openDialog();

      const title = document.createElement('p');
      title.style.margin = '0 0 10px';
      title.textContent = 'Membres à poser :';
      root.appendChild(title);

      const boxes: [ HTMLInputElement, CollaborationMembre ][] = [];

      for (const membre of membres) {
        const line = document.createElement('label');
        line.className = 'ub-membre';
        line.style.cssText = 'display: flex; gap: 6px; align-items: center; margin-bottom: 6px';

        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = true;
        box.dataset.cle = referenceId(membre);

        const label = document.createElement('span');
        label.textContent = membre.nom;

        line.appendChild(box);
        line.appendChild(label);
        root.appendChild(line);

        boxes.push([ box, membre ]);
      }

      const buttons = document.createElement('div');
      buttons.style.cssText = 'display: flex; gap: 8px; justify-content: flex-end; margin-top: 10px';

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'ub-membres-annuler';
      cancel.textContent = 'Annuler';
      cancel.addEventListener('click', () => {
        close();
        resolve(null);
      }, { once: true });

      const place = document.createElement('button');
      place.type = 'button';
      place.className = 'ub-membres-poser';
      place.textContent = 'Poser';
      place.addEventListener('click', () => {
        close();
        resolve(boxes.filter(([ box ]) => box.checked).map(([ , membre ]) => membre));
      }, { once: true });

      buttons.appendChild(cancel);
      buttons.appendChild(place);
      root.appendChild(buttons);
    });
  }

  private _openDialog(): { root: HTMLElement, close: () => void } {
    const veil = document.createElement('div');
    veil.className = 'ub-dialogue-voile';
    veil.style.cssText = [
      'position: absolute',
      'inset: 0',
      'display: flex',
      'align-items: center',
      'justify-content: center',
      'background: rgba(0, 0, 0, 0.25)',
      'z-index: 20'
    ].join(';');

    const root = document.createElement('div');
    root.className = 'ub-dialogue';
    root.style.cssText = [
      'background: #fff',
      'border-radius: 6px',
      'padding: 14px',
      'max-width: 360px',
      'box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25)',
      'font: 13px/1.4 system-ui, sans-serif'
    ].join(';');

    veil.appendChild(root);

    if (!this._container.style.position) {
      this._container.style.position = 'relative';
    }

    this._container.appendChild(veil);

    return { root, close: () => veil.remove() };
  }

  private _viewportCenter(): Point {
    const viewbox = this._viewer.get('canvas').viewbox();

    return {
      x: viewbox.x + viewbox.width / 2,
      y: viewbox.y + viewbox.height / 2
    };
  }

  private _showAvertissement(cle: string, avertissement: Avertissement): void {
    this._banner?.remove();

    const banner = document.createElement('div');
    banner.className = 'ub-avertissement';
    banner.setAttribute('role', 'alert');
    banner.style.cssText = [
      'position: absolute',
      'top: 8px',
      'left: 50%',
      'transform: translateX(-50%)',
      'max-width: 80%',
      'display: flex',
      'gap: 8px',
      'align-items: center',
      'padding: 6px 10px',
      'border: 1px solid #e0b000',
      'border-radius: 4px',
      'background: #fff8e1',
      'color: #5f4b00',
      'font: 13px/1.4 system-ui, sans-serif',
      'z-index: 10'
    ].join(';');

    const message = document.createElement('span');
    message.className = 'ub-avertissement-message';
    message.textContent = avertissement.message;
    banner.appendChild(message);

    if (avertissement.action) {
      const { id, libelle } = avertissement.action;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ub-avertissement-action';
      button.textContent = libelle;

      button.addEventListener('click', () => {
        banner.remove();

        if (this._banner === banner) {
          this._banner = null;
        }

        this._delegates.action?.(cle, id);
      }, { once: true });

      banner.appendChild(button);
    }

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ub-avertissement-fermer';
    close.setAttribute('aria-label', 'Fermer');
    close.textContent = '✕';

    close.addEventListener('click', () => {
      banner.remove();

      if (this._banner === banner) {
        this._banner = null;
      }
    }, { once: true });

    banner.appendChild(close);

    if (!this._container.style.position) {
      this._container.style.position = 'relative';
    }

    this._container.appendChild(banner);
    this._banner = banner;
  }

  /** The `selection` event: the first selected element, and all of them. */
  private _emitSelection(selection: any[]): void {
    const elements: SelectionElement[] = [];
    const seen = new Set<any>();

    for (const selected of selection) {

      // a label stands for its element
      const element = selected.labelTarget || selected;
      const bo = element.businessObject;

      if (!bo || seen.has(element)) {
        continue;
      }

      seen.add(element);

      const ref = referenceOf(bo);

      elements.push({ cle: ref ? referenceId(ref) : undefined, elementId: element.id, type: bo.$type });
    }

    const [ first ] = elements;

    this._emit('selection', {
      cle: first ? first.cle : undefined,
      elementId: first ? first.elementId : undefined,
      type: first ? first.type : null,
      elements,
      count: elements.length
    });
  }

  private _emit(event: string, payload: unknown): void {
    for (const listener of this._listeners.get(event) || []) {
      listener(payload);
    }
  }
}
