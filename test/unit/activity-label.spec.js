import { describe, it, expect } from 'vitest';

import { layoutLabel, MIN_FONT_SIZE, ELLIPSIS } from '../../src/editor/activityLabel.ts';

/** The user task icon (bpmn-js 18). */
const ICON = { left: 4.1, top: 3.9, right: 21.1, bottom: 23.5 };

/** A task of the default size, and the default text style of bpmn-js. */
const BOX = { width: 100, height: 80 };
const STYLE = { fontSize: 12, lineHeight: 1.2 };

/**
 * A monospace font, every character half a font size wide: at 12 px, a
 * line of 86 px (100 - 2 × 7) holds 14 characters; one that starts
 * after the icon (21,1 + 4 → 93) holds 11. Lines break after a word,
 * a single word too long is cut, as in diagram-js.
 */
const MEASURE = {
  width: (text, fontSize) => text.trimEnd().length * fontSize / 2,

  firstLine(text, width, fontSize) {
    let line = '';

    for (const word of text.match(/\S+\s*/g) || [ text ]) {
      if (MEASURE.width(line + word, fontSize) > width) {
        break;
      }

      line += word;
    }

    return line || text.slice(0, Math.floor(width / (fontSize / 2)));
  }
};

const layout = (text, { box = BOX, icon = ICON, style = STYLE } = {}) =>
  layoutLabel(text, box, icon, style, MEASURE);

/** `count` words of four letters: aaaa bbbb cccc… */
const words = (count) =>
  Array.from({ length: count }, (_, i) => String.fromCharCode(97 + i).repeat(4)).join(' ');

const texts = (result) => result.lines.map((line) => line.text);

const ASCENT = 0.9;
const DESCENT = 0.25;

/** Every line inside the shape, and clear of the icon. */
function expectInsideAndClear(result, { box = BOX, icon = ICON } = {}) {
  const { fontSize } = result;

  for (const line of result.lines) {
    const top = line.baseline - ASCENT * fontSize;
    const bottom = line.baseline + DESCENT * fontSize;

    expect(top, line.text).toBeGreaterThanOrEqual(2 - 1e-6);
    expect(bottom, line.text).toBeLessThanOrEqual(box.height - 2 + 1e-6);

    if (icon && top < icon.bottom + 1.5 && bottom > icon.top) {
      expect(line.x, line.text).toBeGreaterThanOrEqual(icon.right + 4 - 1e-6);
    }
  }
}

describe('libellé d\'une activité : la place que lui donne bpmn-js quand elle convient', () => {

  it('libellé vide : rien à faire', () => {
    expect(layout(undefined)).toBeNull();
    expect(layout('')).toBeNull();
  });

  it('libellé qui n\'atteint pas l\'icône et tient dans le cadre : null', () => {

    // une ligne : haut 43,6 - 10,8 = 32,8, sous l'icône (23,5 + 1,5)
    expect(layout('Fermer')).toBeNull();

    // deux lignes : haut de la première 25,6
    expect(layout(words(5))).toBeNull();

    // sans icône, cinq lignes tiennent dans 80 px (76 / 14,4 = 5,3)
    expect(layout(words(15), { icon: null })).toBeNull();
  });

  it('une ligne courte qui commence après l\'icône ne la touche pas', () => {

    // trois lignes : la première, « a », est centrée vers x = 47
    expect(layout('a\nbbbb\ncccc')).toBeNull();
  });
});

describe('règle 1 : le libellé a la place de descendre, il descend juste assez', () => {

  it('trois lignes : elles descendent sous l\'icône, à la même taille', () => {
    const result = layout(words(7));

    // centrées : bases 29,2 / 43,6 / 58 ; la première commence à 18,4
    // et doit commencer à 23,5 + 1,5 = 25 : 6,6 plus bas
    expect(result.fontSize).toBe(12);
    expect(result.truncated).toBe(false);
    expect(texts(result)).toEqual([ 'aaaa bbbb cccc ', 'dddd eeee ffff ', 'gggg' ]);
    expect(result.lines.map((line) => line.baseline)).toEqual([
      expect.closeTo(35.8, 6), expect.closeTo(50.2, 6), expect.closeTo(64.6, 6)
    ]);
    expect(result.lines.map((line) => line.x)).toEqual([ 8, 8, 38 ]);
  });

  it('les retours à la ligne du libellé sont gardés', () => {
    expect(texts(layout('aaaa bbbb cccc\nd\ne'))).toEqual([ 'aaaa bbbb cccc', 'd', 'e' ]);
  });
});

describe('règle 2 : pas la place de descendre, les lignes à côté de l\'icône commencent après elle', () => {

  it('quatre lignes : la première, à côté de l\'icône, plus courte et après elle', () => {

    // descendre de 25 - 11,2 = 13,8 ferait finir le libellé à 82 > 78
    const result = layout(words(10));

    expect(result.fontSize).toBe(12);
    expect(result.truncated).toBe(false);
    expect(texts(result)).toEqual([ 'aaaa bbbb ', 'cccc dddd eeee ', 'ffff gggg hhhh ', 'iiii jjjj' ]);

    // la première est centrée entre l'icône (21,1 + 4) et le bord (93)
    expect(result.lines[0].x).toBeCloseTo(25.1 + (67.9 - 54) / 2, 6);
    expect(result.lines.slice(1).map((line) => line.x)).toEqual([ 8, 8, 23 ]);

    // à la place des lignes centrées par bpmn-js : il ne descend pas
    expect(result.lines.map((line) => line.baseline)).toEqual([
      expect.closeTo(22, 6), expect.closeTo(36.4, 6), expect.closeTo(50.8, 6), expect.closeTo(65.2, 6)
    ]);
    expectInsideAndClear(result);
  });
});

describe('règle 3 : toujours trop long, le texte rapetisse jusqu\'à 9 px', () => {

  it('sans icône : la première taille où le libellé tient', () => {

    // à 12 px, un mot par ligne : six lignes, une de trop ; à 11 px,
    // « abcdefg abcdefg » fait 15 × 5,5 = 82,5 ≤ 86 : trois lignes
    const result = layout(Array(6).fill('abcdefg').join(' '), { icon: null });

    expect(result.fontSize).toBe(11);
    expect(result.truncated).toBe(false);
    expect(texts(result)).toEqual(Array(3).fill('abcdefg abcdefg ').map((text, i) => i === 2 ? text.trim() : text));
    expect(result.lines.map((line) => line.baseline)).toEqual([
      expect.closeTo(30.1, 6), expect.closeTo(43.3, 6), expect.closeTo(56.5, 6)
    ]);
  });

  it('avec icône : descendre puis contourner sont essayés à chaque taille avant de rapetisser', () => {

    // quinze mots : ni à 12 ni à 11 px, même en contournant l'icône
    // (2 + 2 + 3 + 3 + 3 = 13 mots) ; à 10 px, six lignes tiennent,
    // dont les deux premières à côté de l'icône
    const result = layout(words(15));

    expect(result.fontSize).toBe(10);
    expect(result.truncated).toBe(false);
    expect(texts(result)).toEqual([
      'aaaa bbbb ', 'cccc dddd ', 'eeee ffff gggg ', 'hhhh iiii jjjj ', 'kkkk llll mmmm ', 'nnnn oooo'
    ]);
    expectInsideAndClear(result);
  });

  it('jamais en dessous de 9 px', () => {
    expect(layout('x'.repeat(500)).fontSize).toBe(MIN_FONT_SIZE);
    expect(layout('x'.repeat(500), { icon: null }).fontSize).toBe(MIN_FONT_SIZE);
  });
});

describe('règle 4 : trop long à 9 px, le libellé s\'arrête au bord du cadre', () => {

  /** Thirty words of nine letters: w00xxxxxx w01xxxxxx… */
  const LONG = Array.from({ length: 30 }, (_, i) => `w${ String(i).padStart(2, '0') }xxxxxx`).join(' ');

  it('autant de lignes que le cadre en tient, la dernière finit par « … » après un mot entier', () => {
    const result = layout(LONG, { icon: null });

    // à 9 px : deux mots par ligne (19 × 4,5 = 85,5), sept lignes
    // (7 × 10,8 = 75,6 ≤ 76) ; « w13xxxxxx… » ne tient plus : le mot part
    expect(result.fontSize).toBe(9);
    expect(result.truncated).toBe(true);
    expect(result.lines).toHaveLength(7);
    expect(texts(result).slice(0, 6).join('')).toBe(LONG.split(' ').slice(0, 12).join(' ') + ' ');
    expect(result.lines[6].text).toBe(`w12xxxxxx${ ELLIPSIS }`);
    expect(result.lines[6].x).toBeCloseTo(7 + (86 - 10 * 4.5) / 2, 6);
    expectInsideAndClear(result, { icon: null });
  });

  it('un mot seul trop long perd des lettres', () => {
    const result = layout('x'.repeat(200), { icon: null });

    expect(result.truncated).toBe(true);
    expect(result.lines[result.lines.length - 1].text).toBe('x'.repeat(18) + ELLIPSIS);
  });

  it('avec icône : les lignes à côté d\'elle commencent après elle', () => {
    const result = layout(LONG);

    expect(result.truncated).toBe(true);
    expect(result.lines[result.lines.length - 1].text.endsWith(ELLIPSIS)).toBe(true);
    expectInsideAndClear(result);
    expect(result.lines.filter((line) => line.x >= ICON.right + 4).length).toBeGreaterThan(0);
  });

  it('tâche étroite : à côté de l\'icône, trop peu de place, la ligne reste vide', () => {
    const box = { width: 40, height: 50 };
    const result = layout(LONG, { box });

    expect(result.truncated).toBe(true);
    expect(result.lines.length).toBeGreaterThan(0);
    expectInsideAndClear(result, { box });
  });
});
