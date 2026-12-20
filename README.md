# urban-bpmn

BPMN 2.0 process editor, delivered as a web component and built on
[bpmn-js](https://github.com/bpmn-io/bpmn-js), the BPMN modeler of the
[bpmn.io](https://bpmn.io) project.

`urban-bpmn` is developed for [Ossie-studio]-style hosts: the host owns the
objects and provides the toolbox; the component displays and edits BPMN 2.0
processes and hands the XML back. The component never touches the disk — the
host reads and writes the files.

## Built on bpmn.io

This repository does **not** fork or copy bpmn-js: it declares it as a
dependency, configures it and extends it.

| Library | Role | License |
|---------|------|---------|
| [bpmn-js](https://github.com/bpmn-io/bpmn-js) | BPMN 2.0 modeler (rendering, editing) | [bpmn.io license](https://github.com/bpmn-io/bpmn-js/blob/main/LICENSE) — MIT-style; the bpmn.io watermark in rendered diagrams must be kept |
| [bpmn-moddle](https://github.com/bpmn-io/bpmn-moddle) | Reading and writing BPMN 2.0 XML | MIT |
| [diagram-js](https://github.com/bpmn-io/diagram-js) | Diagram engine (via bpmn-js) | MIT |

## Format

Standard **BPMN 2.0 XML**, diagram interchange (`bpmndi`) included, both as
input and output. Files open in any BPMN tool.

## Activity labels

bpmn-js centres the label of an activity over the whole shape: from three
lines on, it runs under the task-type icon (user, service, manual…), and
a label too long runs past the border. urban-bpmn lays it out again; the
first of these that fits inside the shape wins:

1. where bpmn-js puts it, when it clears the icon;
2. moved down, just enough to clear the icon;
3. the lines beside the icon start after it, the others keep the whole
   width;
4. the same, one pixel smaller each time, down to 9 px;
5. at 9 px, the label stops at the border with « … »; hovering the
   activity shows the whole label (an SVG `<title>`, kept in SVG exports).

This applies to tasks, collapsed sub-processes and call activities, in the
editor, read-only, and in SVG and PNG exports. Only the drawing changes:
neither the XML, nor the size of the shape, nor the text of the label.

## Contract

The full contract lives in the published TypeScript types
([`src/contract/types.ts`](./src/contract/types.ts)); the facade is
`UrbanBpmnEditor`. Summary:

**Inputs.**
`new UrbanBpmnEditor({ container, delegates?, readOnly?, palette? })`, then
`load(xml?, { references? })`:

- an empty (or missing) XML loads a new process with a start event; any
  valid BPMN 2.0 XML is accepted, including exports from other tools;
- `references` lists the host objects the process references
  (`{ cle, nom, type }`): an element attached to an object — same type
  and same key — displays and exports the up-to-date `nom`, even when the
  XML carries an older one. When the reference or the object has no
  type, the key alone matches, provided it designates one object only; a
  reference without type (a file written before 0.5.0) then takes the
  object's type;
- `readOnly` allows exploring (zoom, pan, click) but no modification;
- `palette` picks `'atelier'` (default) or `'complete'`.

The **workshop palette** (`'atelier'`) proposes only the BPMN subset
readable by business people: start / end events, message and timer
intermediate events, task / user task / service task / manual task,
sub-process, exclusive and parallel gateways, pool (lanes come with the
pool's context pad), data object, data store, text annotation; flows are
drawn with the connect tool as usual. A process created with the full
palette still opens and edits without loss — elements outside the subset
are simply not proposed for creation. The built-in **property panel**
shows the selected element's name, documentation and — for a task — its
type; the technical bpmn-js properties stay hidden.

**Delegates** (functions provided by the host, all optional — a missing
delegate disables the interaction, except `search`):

| Delegate | Called | Returns |
|----------|--------|---------|
| `toolbox(context)` | to fill the host toolbox | `ToolGroup[]` (`{ cle, libelle, icone }` tools) |
| `drop(cle)` | once per tool drop, with the tool key | `{ nom, type, genre, membres?, avertissement? }` — `genre` is the BPMN element to create: `participant`, `couloir`, `objet-donnees`, `stockage-donnees` or `collaboration` (then `membres` lists the participants to propose); `avertissement` is shown with an optional action |
| `action(cle, action)` | once when the person clicks a warning's action | — |
| `attach(context)` | to attach an existing element to a host object | `ReferencedObject` or `null` |
| `search(texte, candidats)` | once per `search(texte)`, with every placed object | the keys to keep, in the order wanted — see below; without it the component searches alone |

The **host toolbox** renders next to the workshop palette as soon as the
`toolbox` delegate is provided: groups in the host's order, each tool with
its label, icon and key, plus a search box. A tool is placed with
either gesture: **click** it (armed, highlighted) then click the canvas,
or **drag** it straight onto the canvas — a ghost follows the pointer,
releasing over the surface places the tool at that point (zoom and
scroll accounted for), releasing elsewhere or pressing Escape cancels.
Both call the `drop` delegate once with the tool key and create the
element the host asked for, attached to the host object. A tool key may
be the identifier `type/CLÉ` (e.g. `application/CRM`, recommended when two
host objects share a key): the element is then attached to the key `CLÉ`
with that type unless the delegate returns one. In the result, a
`participant` is a black-box pool (it can be detailed later); a `couloir`
lands in a participant (one is created when missing); a `collaboration`
attaches the diagram's collaboration to the object (one per file;
replacing asks for confirmation) and proposes the host's member list as
checkboxes, skipping the members already placed (same type and key). A
host error places nothing and shows the message.

**Display.** `fit(options?)` centres the drawing in the visible surface
and adjusts the zoom so that it is large enough to be read: the largest
zoom that makes the drawing fit, kept between `minZoom` (readability floor,
default `0.7`: a large process stays readable and is scrolled for the
rest) and `maxZoom` (default `1.5`: a small process is enlarged, not blown
up), with `padding` pixels around it (default `40`). It returns the zoom
applied, or `null` when the element is not displayed (call it again once
shown). Display only: no `changed` event, selection and document untouched.
`load()` ends with a `fit()`.

**Search and selection** (same contract as urban-archimate).
`search(texte)` searches the objects placed in the **views** of the
process — the main diagram and the plane of each collapsed sub-process:
elements and relations (flows), but no notes (text annotations) or frames
(groups) without a host key. The **key** of an object is the
**identifier `type/CLÉ`** of the host object its element is attached to
(e.g. `application/CRM` — the key alone when the reference has no type),
otherwise the id of the BPMN element: `application/CRM` and `acteur/CRM`
are two objects. A host object attached to several elements is one object
placed several times. An object is found when its **label** — the drawn name, or
the key of an object without name — contains the text, case and accents
ignored. `search` always returns a promise of `ObjectMatch[]`
(`{ cle, libelle }`): labels that start with the text first, then the
others, each group in alphabetical order of the label (`fr` collation,
numeric), then of the key. An empty text lists every placed object; nothing
shown (no process loaded, element never put in the page) gives `[]`; a text
that is not a string rejects with a `TypeError`. Read-only: nothing changes,
no event.

`select(cle)` takes a key as `search` returns it — a host key alone is
also accepted when exactly one placed host object carries it — and
selects every place of the object in the displayed view;
when that view does not place it, the first view that does is opened
first. The selection is scrolled into sight without changing the zoom, and
`selection` is emitted once, like a click. It resolves to `false`, changing
nothing, when no view places the object or nothing is shown; a key that is
not a string rejects with a `TypeError`. Both work in read-only mode.

**The `search` delegate** lets the host take the search over — typically
to filter on the properties of its objects, related objects included,
which the component does not know:

- it is called once per `search(texte)`, with **every** placed object, not
  only those found, as `SearchCandidate` (`{ cle, libelle, trouve, objet }`):
  first those the component finds (`trouve: true`, in the order it would
  return them), then the others in alphabetical order of the label, then of
  the key — `candidats.filter(c => c.trouve)` is the default result; an
  empty text gives `trouve: true` to all;
- `objet` holds the live data of the object (`CartographyObject`): `cle`,
  `type` (host type slug of the attached object, otherwise the BPMN type,
  e.g. `bpmn:UserTask`), `nom`, `documentation`, and for a relation the keys
  of its ends, `source` and `cible`. urban-bpmn does not hold the properties
  of host objects (`proprietes` stays absent): the host finds them by
  type and key, from the identifier;
- it returns the keys to keep, in the order wanted: `search` returns their
  `{ cle, libelle }` in that order. A key that names no placed object is
  ignored; a repeated key counts once, at its first place;
- a rejection of the delegate is passed on as is; an answer that is not an
  array of strings makes `search` reject with a `TypeError` naming the
  delegate `search` — the component never guesses the answer;
- candidates and labels are those at the time of the call; the delegate is
  not called when nothing is shown (`search` gives `[]`); still read-only,
  no event; `select(cle)` is unchanged.

```js
delegates: {
  // the objects found that are related to a host object whose owner is X
  search(texte, candidats) {
    const responsableX = (cle) => objetsHote.get(cle)?.proprietes?.responsable === 'X';
    const relieAX = (cle) => candidats.some(({ objet: r }) =>
      r.source && r.cible &&
      ((r.source === cle && responsableX(r.cible)) ||
       (r.cible === cle && responsableX(r.source))));

    return candidats.filter((c) => c.trouve && relieAX(c.cle)).map((c) => c.cle);
  }
}
```

(`objetsHote` stands for the host's own store of objects, by key.)

**Outputs.**
`save()` returns the current process as standard BPMN 2.0 XML (references
included); `exportSvg()` returns an SVG image. Events (`on` / `off`):
`changed` — exactly one per modification, none in read-only mode or during
load; `selection` — the first selected element `{ cle?, elementId, type }`
plus the whole selection `elements` (one `{ cle?, elementId, type }` per
selected element, in selection order; a selected label counts as its
element, once) and `count`; cleared as `{ elementId: undefined, type: null,
elements: [], count: 0 }`; `import.done` — `{ warnings }`; `copy` —
`{ count }`; `paste` — the paste report (see below).

**Errors.** An invalid XML is refused (`load` rejects) with the
bpmn-moddle message; import warnings are returned and emitted to the host.

**References in the XML.** The attachment to host objects travels inside
`bpmn:extensionElements`, as an
`<urban:reference cle="…" type="…" />` element under the namespace
`https://github.com/gaelgael5/urban-bpmn/schema/1.0` (prefix `urban`) —
`cle` is the functional key, `type` the host type slug, one reference at
most per element. A host object is designated by its type **and** its
key: two objects of different types may share a key. A file whose
references carry only the key stays readable (see `references` above). Concerned elements: the collaboration, participants,
lanes, data objects, data stores, tasks, and the process (the key of the
object the process details). A BPMN tool that does not know the extension
ignores it without breaking the file; everything else is plain BPMN 2.0.
Besides dropping a tool (created already attached), an existing element
is attached through the property panel's "Rattacher…" button — the
`attach` delegate opens the host's own picker — and a reference can be
removed; attached elements carry a discreet indicator.

**Tags in the XML.** The host may also store tags in the same
`bpmn:extensionElements`, as `<urban:tags><urban:tag>finance</urban:tag></urban:tags>`.
The editor does not show nor edit them: it reads them and writes them back
unchanged on `save()`, like any other part of the file.

## Selection and clipboard

Mouse and keyboard gestures (Ctrl is Cmd on macOS); the keyboard acts
once the drawing has the focus, that is after a click in it.

| Gesture | Effect | Read-only |
|---------|--------|-----------|
| Click | Selects an element | yes |
| Shift + click | Adds an element to the selection, or removes it | yes |
| Shift + drag | Lasso, from the background or from an element (which does not move): selects the elements entirely inside the rectangle, links included | yes |
| Ctrl + C / Ctrl + X | Copies / cuts the selection — like `copy()` | — |
| Ctrl + V | Pastes at once, centred under the pointer (in the middle of the visible part when the pointer is elsewhere) — like `paste()` | — |
| Ctrl + D | Duplicates the selection: the copy follows the pointer until a click (the clipboard is not used, no `copy` / `paste` event) | — |

The host has the same gestures as methods, with the names of
urban-archimate — but not its behaviour: a BPMN paste creates **new**
BPMN elements, and the clipboard belongs to each editor (not the
system's, not shared with other editors of the page; it survives loading
another process).

- `copy()` keeps the selection of the displayed view for a paste: the
  selected elements, relations, notes and frames, with what is drawn
  inside them, and the relations between copied elements. It is a
  snapshot: later changes to the originals do not reach it. It returns
  how many objects were copied and emits `copy` (`{ count }`) — so do
  Ctrl + C and Ctrl + X; `0`, without event, when nothing is selected (the
  previous copy stays), in read-only mode or without process.
- `paste(position?)` pastes in **one** modification (one `changed` event,
  undone by one Ctrl + Z); the pasted elements become the selection.
  `position` is where the top-left corner of the group goes, in diagram
  coordinates; without it, the group is centred under the pointer when
  the pointer is over the drawing, otherwise in the middle of the visible
  part. The group goes into the deepest shape there that may receive it
  under the BPMN rules (a lane, a pool, an expanded sub-process…), else
  into one of its parents, else into the displayed view. A copied element
  keeps its attachment to the host object — that object is then placed
  once more — and its indicator. A position that is not `{ x, y }` rejects
  with a `TypeError`.
- The promise resolves to the **paste report**, also emitted as `paste`:

  ```ts
  interface PasteReport {
    placed: ObjectId[];    // keys of the pasted elements and relations, as search() gives them
    notes: number;         // text annotations pasted
    frames: number;        // groups pasted
    refusal?: string;      // why nothing was pasted
  }
  ```

  When nothing can receive the group (in a collaboration, outside any
  pool), nothing changes and `refusal` holds the message the component
  also shows in a banner. It resolves to `null`, doing nothing, when
  nothing is copied, in read-only mode, without process, or while a drop
  is under way.
- `canPaste()` tells whether `paste()` would paste: something is copied,
  a process is loaded, and the editor is not read-only — to grey out a
  host "Paste" button (read it again on the `copy` event).

## Automatic layout

bpmn-js only shows what is drawn (`bpmndi`), while a process written by an
AI from a workshop often has the logic but no drawing. The component
completes the drawing itself, at load and at export — it **only adds
drawing, never changes the logic**, and leaves a fully drawn file
untouched (same bytes):

- **nothing drawn** (`mode: 'full'`): left to right in flow order (a loop
  does not move elements back), one horizontal band per lane (nested
  lanes and elements outside lanes included), one pool per participant
  (black boxes included), gateway branches on separate rows, boundary
  events on their activity's edge, data objects and stores next to the
  activity they are associated with, right-angled flows (loops run in a
  channel at the bottom of their lane);
- **partly drawn** (`mode: 'partial'`): an element without position whose
  predecessor and successor in the flow are drawn is placed **exactly in
  the middle** of them, in X and in Y; several consecutive elements are
  spread at equal intervals between the two; with a single drawn
  neighbour, one step after the predecessor (or before the successor) on
  the same line; with none, below the drawing. Missing flows are drawn.

`loadXml()` returns, and `import-done` carries, a `layout` report
(`{ mode, placed }`, the ids of the elements that received a drawing); no
`changed` event is emitted — the host decides whether to save the
completed drawing. The same function is exported as `completeLayout(xml)`.
Not laid out: the content of sub-processes (shown collapsed), annotations
and groups — exports count them as `undrawn`.

## Exports (urban-* export standard)

The element implements the transverse export standard of the urban-*
components (docflow `globals`, « STANDARD — Export des composants web
urban-* », version 1):

```ts
const capabilities = await element.getExportCapabilities(); // what it can export
const result = await element.exportDiagram({ format: 'png', options: { scale: 3 } });
// result.content (string or Uint8Array), result.filename, result.counts, result.warnings
```

| Format | Genre | Version | Content | Options |
|--------|-------|---------|---------|---------|
| `svg` | `bpmn` | `1.1` | standalone SVG (styles inline, no external reference, no interaction artefact, valid ids) | `margin` (20), `background` (`#ffffff`, `transparent` allowed) |
| `png` | `bpmn` | `1.2` | rasterization of that SVG; pixels = drawing × `scale` | `margin`, `background`, `scale` (2, from 1 to 4) |
| `bpmn` | `process` | `2.0` | the BPMN 2.0 XML `save()` returns, diagram included | — |
| `mermaid` | `flowchart` | `11`, `10` | Mermaid flowchart (same text for both versions) | — |
| `plantuml` | `activity` | `1.2023+` | PlantUML activity diagram | — |

Mermaid and PlantUML have no BPMN: the translation is a faithful port of
Ossie-studio's server-side translators, so the component gives the same
text. Mermaid: tasks as rounded rectangles, gateways as diamonds, events as
circles (double circle for an end), conditions on the arrows, lanes (and
pools when there are several) as `subgraph`. PlantUML: a structured
activity diagram — `if` / `else` for exclusive gateways, `fork` for
parallel ones, `repeat` or `while` for loops, `|lane|` for lanes. What they
cannot show is counted in `counts.skipped` (`boundary`, `subprocess`,
`messages`, `artifacts`, and for PlantUML `jumps`, `unreached`) with an
`EXPORT_APPROXIMATED` or `EXPORT_OMITTED` warning saying which.

- **Independent of the display**: the same content whether the element
  is visible, `visibility: hidden`, `display: none`, off screen or
  **never attached** to the page (`document.createElement`, `loadXml`,
  export). The frame is computed from the model (shape bounds, waypoints,
  labels), never from the rendered drawing. A document loaded before the
  element joins the page is shown when it does.
- **No side effect** (selection, zoom, scroll unchanged, no `changed`
  event) and **deterministic** (two calls give the same bytes).
- **Nothing skipped silently**: `counts.exported` per category (`task`,
  `gateway`, `event`, `flow`, `message`, `participant`, `lane`, `data`,
  `annotation`, `association`); `counts.skipped` with a warning for
  elements the drawing cannot show (`undrawn`: no `bpmndi`;
  `collapsedContent`: inside collapsed sub-processes). An empty process
  gives a valid file and the `EXPORT_EMPTY` warning.
- **Errors**: the promise rejects with an `ExportError` (`name`
  `'ExportError'`, `code` among `EXPORT_FORMAT_UNKNOWN`,
  `EXPORT_GENRE_UNKNOWN`, `EXPORT_VERSION_UNKNOWN`,
  `EXPORT_OPTION_INVALID`, `EXPORT_NO_DOCUMENT`, `EXPORT_FAILED`). Unknown
  values are refused, never replaced by a default.
- `exportSvg()` stays, as a shortcut for `exportDiagram({ format: 'svg' })`.
- The pure function `exportDocument(xml, request)` gives the same result
  without any element; the Python package ships the capabilities as
  `static/export-capabilities.json`, for servers.

## Engine alignment with urban-archimate

Both editors must run on the same diagram engine generation:

- `urban-bpmn`: bpmn-js `^18.33.1` → diagram-js `^15.30.0`
- [`urban-archimate`](https://github.com/gaelgael5/urban-archimate): diagram-js `^15.30.1`

Both resolve to **diagram-js major version 15**. When bumping bpmn-js here,
check that the diagram-js major version still matches urban-archimate.

## Web component and Python package

The component ships as the `<urban-bpmn>` custom element (shadow DOM:
styles are isolated from the host page; usable without any framework and
from React). The theme follows the host through CSS variables:
`--ub-police` (font), `--ub-texte`, `--ub-fond`, `--ub-bordure`,
`--ub-accent`.

The built assets are published on **PyPI** (not npm) as the
`urban-bpmn` Python package, pinned in the host's `pyproject.toml` and
served from a FastAPI / Starlette application, like `urban-json-editor`:

```python
import urban_bpmn

urban_bpmn.mount(app, "/api/bpmn")
```

```html
<script type="module" src="/api/bpmn/urban-bpmn.js"></script>
<urban-bpmn style="height: 600px"></urban-bpmn>
```

The TypeScript types of the contract are served under
`/api/bpmn/types/`. Publication runs in CI on every `vx.y.z` tag
([.github/workflows/publish.yml](./.github/workflows/publish.yml),
PyPI trusted publishing); see the [CHANGELOG](./CHANGELOG.md).

## Demonstration

A static demonstration host (neutral domain: processing an online order)
lives in [site/](./site) and is published on GitHub Pages at
<https://gaelgael5.github.io/urban-bpmn/> on every push to `main` and
every version tag: sample process, import of a file produced by another
tool, demo toolbox with drop / action / attach delegates, read-only and
palette toggles, live XML view, SVG download.

## Development

```bash
npm install
npm run lint        # ESLint
npm run typecheck   # TypeScript, no emit
npm test            # Vitest: unit (Node) + browser (real Chromium via Playwright)
npm run build       # Vite library build (ES module) + type declarations
npm run all         # all of the above
```

The browser tests run in a real Chromium through Playwright. In an
environment with a pre-installed Chromium, point the tests at it:

```bash
CHROMIUM_EXECUTABLE_PATH=/opt/pw-browsers/chromium npm test
```

**PlantUML check.** `npm test` checks the PlantUML export's structure
only; a separate command passes every PlantUML text of the export tests to
PlantUML itself, and fails on any syntax error. It needs Java and a jar of
a pinned version (`plantuml-mit`, MIT licence) downloaded from Maven
Central into `.cache/plantuml/`; its SHA-256 is checked after the download
and again before each run, and a jar whose fingerprint differs is refused.
Without the jar or Java, the command fails at once and says what to do.

```bash
npm run plantuml:fetch   # download the pinned jar (checked)
npm run test:plantuml    # the PlantUML texts through PlantUML
```

The version and fingerprint live in
[`scripts/plantuml.mjs`](./scripts/plantuml.mjs); upgrading PlantUML means
changing both.

Continuous integration runs lint, typecheck, tests, the PlantUML check and
build on every push (GitHub Actions,
[.github/workflows/ci.yml](./.github/workflows/ci.yml)).

## Roadmap

See the backlog of the epic "Éditeur BPMN en composant web, sur bpmn-js":
component contract (XML in / XML out, delegates, references), workshop
palette and element properties, host-provided toolbox and drop delegate,
`<urban-bpmn>` custom element published on PyPI as `urban-bpmn` with
`mount(app, path)`, demo page.

## License

MIT (see [LICENSE](./LICENSE)). bpmn-js remains under the
[bpmn.io license](https://github.com/bpmn-io/bpmn-js/blob/main/LICENSE).

[Ossie-studio]: https://github.com/gaelgael5
