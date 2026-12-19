import { describe, it, expect } from 'vitest';

import { labelShift } from '../../src/editor/iconLabel.ts';

/** The user task icon (bpmn-js 18). */
const ICON = { left: 4.1, top: 3.9, right: 21.1, bottom: 23.5 };

describe('décalage d\'un libellé sous l\'icône', () => {

  it('aucune ligne près de l\'icône : pas de décalage', () => {

    // une ligne centrée dans une tâche de 80 px de haut
    expect(labelShift([ { x: 30, baseline: 43.6 } ], 12, ICON)).toBe(0);

    // deux lignes : la première commence à 36,4 - 12 = 24,4, sous l'icône
    expect(labelShift([ { x: 13, baseline: 36.4 }, { x: 13, baseline: 50.8 } ], 12, ICON)).toBe(0);
  });

  it('une ligne qui touche l\'icône : le libellé descend juste assez', () => {

    // haut de la première ligne : 14,8 - 12 = 2,8 ; il faut 23,5 - 2,8
    expect(labelShift([ { x: 13.3, baseline: 14.8 }, { x: 24.6, baseline: 29.2 } ], 12, ICON))
      .toBeCloseTo(20.7, 6);
  });

  it('une ligne courte qui commence à droite de l\'icône ne compte pas', () => {
    expect(labelShift([ { x: 30, baseline: 14.8 } ], 12, ICON)).toBe(0);

    // seule la seconde ligne, longue, touche l'icône : 23,5 - (29,2 - 12)
    expect(labelShift([ { x: 30, baseline: 14.8 }, { x: 10, baseline: 29.2 } ], 12, ICON))
      .toBeCloseTo(6.3, 6);
  });

  it('une ligne entièrement au-dessus de l\'icône ne la touche pas', () => {
    expect(labelShift([ { x: 10, baseline: 0.5 } ], 12, { ...ICON, top: 8 })).toBe(0);
  });

  it('une ligne qui, une fois descendue, arrive à côté de l\'icône compte aussi', () => {
    const icon = { left: 0, top: 10, right: 30, bottom: 40 };

    // la première ligne est au-dessus de l'icône ; la seconde la touche
    // et fait descendre le libellé de 40 - 18 = 22 : la première arrive
    // alors à côté de l'icône (haut 1 + 22 - 12 = 11), et le libellé
    // descend encore de 40 - 11 = 29
    expect(labelShift([ { x: 5, baseline: 1 }, { x: 5, baseline: 30 } ], 12, icon)).toBeCloseTo(51, 6);
  });

  it('la place d\'une ligne suit la taille du texte', () => {
    expect(labelShift([ { x: 10, baseline: 30 } ], 16, ICON)).toBeCloseTo(23.5 - (30 - 16), 6);
    expect(labelShift([ { x: 10, baseline: 30 } ], 6, ICON)).toBe(0);
  });
});
