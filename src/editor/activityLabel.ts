/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Where the label of an activity — a task, a collapsed sub-process, a
 * call activity — goes inside its shape. bpmn-js centres it over the
 * whole shape: over the task-type icon from three lines on, and past
 * the border when it is too long. Here, the first of these that keeps
 * the label inside the shape and clear of the icon wins:
 *
 * 1. the label as bpmn-js lays it out;
 * 2. the same label, moved down just enough to clear the icon;
 * 3. the lines beside the icon start after it, the others keep the
 *    whole width;
 * 4. the same three, one pixel smaller each time, down to 9 px;
 * 5. at 9 px, the label stops where the shape ends, with « … ».
 *
 * Pure geometry, without any drawing: measuring the text is left to
 * the caller, which measures as diagram-js does
 * (`ActivityLabelModule.ts`).
 */

import { getBusinessObject } from 'bpmn-js/lib/util/ModelUtil';

/** Box of a task-type icon, relative to the top-left corner of the task. */
export interface IconBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Icons drawn by bpmn-js 18 (`lib/draw/BpmnRenderer.js`): they sit at a
 * fixed place, whatever the size of the task. Measured on the drawing;
 * the test « les boîtes d'icône suivent le dessin de bpmn-js » fails if
 * an upgrade of bpmn-js moves them.
 */
const ICON_BOXES: Record<string, IconBox> = {
  'bpmn:UserTask': { left: 4.1, top: 3.9, right: 21.1, bottom: 23.5 },
  'bpmn:ServiceTask': { left: 3.6, top: 3.6, right: 23, bottom: 22 },
  'bpmn:ManualTask': { left: 4.2, top: 2.8, right: 28, bottom: 17.8 },
  'bpmn:SendTask': { left: 6, top: 5, right: 27, bottom: 19 },
  'bpmn:ReceiveTask': { left: 6.3, top: 5.6, right: 25.2, bottom: 18.2 },
  'bpmn:ScriptTask': { left: 5.5, top: 5.1, right: 18.1, bottom: 20 },
  'bpmn:BusinessRuleTask': { left: 8, top: 8, right: 28, bottom: 20 }
};

/** A receive task that instantiates the process: an envelope in a circle. */
const INSTANTIATING_RECEIVE: IconBox = { left: 4, top: 4, right: 24, bottom: 24 };

/** The icon box of a shape, or null when bpmn-js draws no task-type icon. */
export function iconBoxOf(element: any): IconBox | null {
  if (!element || element.labelTarget || element.waypoints) {
    return null;
  }

  const bo = getBusinessObject(element);

  if (!bo) {
    return null;
  }

  if (bo.$type === 'bpmn:ReceiveTask' && bo.instantiate) {
    return INSTANTIATING_RECEIVE;
  }

  return ICON_BOXES[bo.$type] || null;
}

/** How the text is measured: the caller measures as diagram-js does. */
export interface Measure {

  /** The first line diagram-js cuts from `text` in a line `width` wide. */
  firstLine(text: string, width: number, fontSize: number): string;

  /** The width of a line of text. */
  width(text: string, fontSize: number): number;
}

/** The text style of bpmn-js labels. */
export interface LabelStyle {

  /** In pixels: 12 by default. */
  fontSize: number;

  /** Space between two baselines, as a ratio of the font size: 1.2 by default. */
  lineHeight: number;
}

/** A line of the label: its left end, its baseline and its text. */
export interface PlacedLine {
  x: number;
  baseline: number;
  text: string;
}

/** The label as it must be drawn, when bpmn-js's layout does not fit. */
export interface LabelLayout {
  fontSize: number;
  lines: PlacedLine[];

  /** The label does not fit whole: it ends with « … ». */
  truncated: boolean;
}

/** The smallest font size: below it, the label is cut instead. */
export const MIN_FONT_SIZE = 9;

/** Ends a label cut where the shape ends. */
export const ELLIPSIS = '…';

/** Above its baseline, a line reaches 0.9 font size (accented capitals)… */
const ASCENT = 0.9;

/** …and a quarter of it below (descenders). */
const DESCENT = 0.25;

/** Space bpmn-js leaves left and right of the label. */
const PADDING = 7;

/** Space kept between the label and the top or bottom border. */
const FRAME = 2;

/** Space kept between the icon and a line below it… */
const ICON_GAP_V = 1.5;

/** …and between the icon and a line beside it. */
const ICON_GAP_H = 4;

/** A slot beside the icon narrower than this many font sizes stays empty. */
const MIN_SLOT = 2;

/** Rounding errors of the arithmetic, far below a pixel. */
const EPSILON = 1e-6;

interface Box {
  width: number;
  height: number;
}

/** Where a line can go: its baseline, and the left and right ends it can use. */
interface Slot {
  baseline: number;
  left: number;
  right: number;

  /** Beside the icon, a short line must not move left of its slot. */
  beside: boolean;
}

const topOf = (baseline: number, fontSize: number) => baseline - ASCENT * fontSize;
const bottomOf = (baseline: number, fontSize: number) => baseline + DESCENT * fontSize;

/** The line overlaps the band the icon takes, gap below included. */
function besideIcon(baseline: number, fontSize: number, icon: IconBox): boolean {
  return topOf(baseline, fontSize) < icon.bottom + ICON_GAP_V - EPSILON &&
    bottomOf(baseline, fontSize) > icon.top;
}

function insideFrame(baselines: number[], fontSize: number, box: Box): boolean {
  return baselines.every((baseline) =>
    topOf(baseline, fontSize) >= FRAME - EPSILON &&
    bottomOf(baseline, fontSize) <= box.height - FRAME + EPSILON);
}

/** Baselines of `count` lines centred in the shape, as diagram-js places them. */
function centredBaselines(count: number, fontSize: number, style: LabelStyle, box: Box): number[] {
  const lineHeight = style.lineHeight * fontSize;
  const first = (box.height - count * lineHeight) / 2 - lineHeight / 4 + lineHeight;

  return Array.from({ length: count }, (_, i) => first + i * lineHeight);
}

/** The most lines that fit inside the shape at this font size; 0 when none. */
function maxLines(fontSize: number, style: LabelStyle, box: Box): number {
  let count = 0;

  while (insideFrame(centredBaselines(count + 1, fontSize, style, box), fontSize, box)) {
    count++;
  }

  return count;
}

/** Lines are cut as diagram-js cuts them: at line breaks first. */
const segmentsOf = (text: string) => text.split(/\u00AD?\r?\n/);

/** Text is left over: anything but blanks. */
const remains = (queue: string[]) => queue.some((segment) => segment.trim() !== '');

/** Takes the next line off the text, as diagram-js `layoutNext` does. */
function nextLine(queue: string[], width: number, fontSize: number, measure: Measure): string {
  const segment = queue.shift() as string;

  // diagram-js always takes at least one character
  const line = measure.firstLine(segment, width, fontSize) || segment.slice(0, 1);

  if (line.length < segment.length) {
    queue.unshift(segment.slice(line.length).trim());
  }

  return line;
}

function place(text: string, slot: Slot, fontSize: number, measure: Measure): PlacedLine {
  const centred = slot.left + (slot.right - slot.left - measure.width(text, fontSize)) / 2;

  return {
    x: Math.max(centred, slot.beside ? slot.left : 0),
    baseline: slot.baseline,
    text
  };
}

/** One line per slot, in order; a slot too narrow stays empty. */
function fill(text: string, slots: Slot[], fontSize: number, measure: Measure) {
  const queue = segmentsOf(text);
  const lines: { line: PlacedLine; slot: Slot }[] = [];

  for (const slot of slots) {
    if (!remains(queue)) {
      break;
    }

    if (slot.right - slot.left < MIN_SLOT * fontSize) {
      continue;
    }

    const line = place(nextLine(queue, slot.right - slot.left, fontSize, measure), slot, fontSize, measure);

    lines.push({ line, slot });
  }

  return { lines, complete: !remains(queue) };
}

/** The whole width of the shape, padding aside. */
const fullSlot = (baseline: number, box: Box): Slot =>
  ({ baseline, left: PADDING, right: box.width - PADDING, beside: false });

/** Rule 1: the label centred as bpmn-js lays it out, at this font size. */
function centred(text: string, box: Box, fontSize: number, style: LabelStyle, measure: Measure): PlacedLine[] {
  const queue = segmentsOf(text);
  const texts: string[] = [];

  // the lines do not depend on where they go: cut them, then centre them
  while (queue.length) {
    texts.push(nextLine(queue, box.width - 2 * PADDING, fontSize, measure));
  }

  const baselines = centredBaselines(texts.length, fontSize, style, box);

  return texts.map((line, i) => place(line, fullSlot(baselines[i], box), fontSize, measure));
}

/** A line runs into the icon, or comes closer to it than the gaps allow. */
const touches = (line: PlacedLine, fontSize: number, icon: IconBox) =>
  line.x < icon.right + ICON_GAP_H - EPSILON && besideIcon(line.baseline, fontSize, icon);

/** Rule 2: the lines moved down, just enough for none to touch the icon. */
function movedDown(lines: PlacedLine[], fontSize: number, icon: IconBox): PlacedLine[] {
  let moved = lines;

  // moving down may bring a line that was above the icon next to it:
  // measure again until nothing touches (at most once per line)
  for (let pass = 0; pass <= lines.length; pass++) {
    const needed = Math.max(0, ...moved
      .filter((line) => touches(line, fontSize, icon))
      .map((line) => icon.bottom + ICON_GAP_V - topOf(line.baseline, fontSize)));

    if (needed <= 0) {
      break;
    }

    moved = moved.map((line) => ({ ...line, baseline: line.baseline + needed }));
  }

  return moved;
}

/** Slots for `count` centred lines: beside the icon, they start after it. */
function slotsAround(count: number, box: Box, fontSize: number, style: LabelStyle, icon: IconBox | null): Slot[] {
  return centredBaselines(count, fontSize, style, box).map((baseline) =>
    icon && besideIcon(baseline, fontSize, icon)
      ? { baseline, left: icon.right + ICON_GAP_H, right: box.width - PADDING, beside: true }
      : fullSlot(baseline, box));
}

/** Rule 3: the fewest centred lines that take the whole label, around the icon. */
function aroundIcon(text: string, box: Box, fontSize: number, style: LabelStyle, icon: IconBox, measure: Measure) {
  const most = maxLines(fontSize, style, box);

  for (let count = 1; count <= most; count++) {
    const { lines, complete } = fill(text, slotsAround(count, box, fontSize, style, icon), fontSize, measure);

    if (complete) {
      return lines.map(({ line }) => line);
    }
  }

  return null;
}

/** Rule 5: as many lines as the shape holds; the last one ends with « … ». */
function cutAtFrame(text: string, box: Box, fontSize: number, style: LabelStyle, icon: IconBox | null, measure: Measure): LabelLayout {
  const count = Math.max(maxLines(fontSize, style, box), 1);
  const { lines, complete } = fill(text, slotsAround(count, box, fontSize, style, icon), fontSize, measure);

  if (complete || !lines.length) {
    return { fontSize, lines: lines.map(({ line }) => line), truncated: !complete };
  }

  const last = lines[lines.length - 1];
  const width = last.slot.right - last.slot.left;
  let kept = last.line.text.trimEnd();

  // drop whole words while the ellipsis does not fit; a single word
  // too long loses characters instead
  while (kept && measure.width(kept + ELLIPSIS, fontSize) > width) {
    const space = kept.lastIndexOf(' ');

    kept = (space > 0 ? kept.slice(0, space) : kept.slice(0, -1)).trimEnd();
  }

  last.line = place(kept + ELLIPSIS, last.slot, fontSize, measure);

  return { fontSize, lines: lines.map(({ line }) => line), truncated: true };
}

/**
 * Where the lines of an activity's label go, or null when bpmn-js's own
 * layout fits: inside the shape, and clear of the icon when there is
 * one. `box` is the size of the shape, the lines are placed relative to
 * its top-left corner.
 */
export function layoutLabel(
    text: string | undefined,
    box: Box,
    icon: IconBox | null,
    style: LabelStyle,
    measure: Measure
): LabelLayout | null {

  if (!text) {
    return null;
  }

  const smallest = Math.min(MIN_FONT_SIZE, style.fontSize);

  for (let fontSize = style.fontSize; fontSize >= smallest; fontSize--) {
    const lines = centred(text, box, fontSize, style, measure);
    const fits = (candidate: PlacedLine[]) =>
      insideFrame(candidate.map((line) => line.baseline), fontSize, box);

    if (fits(lines) && !(icon && lines.some((line) => touches(line, fontSize, icon)))) {
      return fontSize === style.fontSize ? null : { fontSize, lines, truncated: false };
    }

    if (!icon) {
      continue;
    }

    const moved = movedDown(lines, fontSize, icon);

    if (fits(moved)) {
      return { fontSize, lines: moved, truncated: false };
    }

    const around = aroundIcon(text, box, fontSize, style, icon, measure);

    if (around) {
      return { fontSize, lines: around, truncated: false };
    }
  }

  return cutAtFrame(text, box, smallest, style, icon, measure);
}
