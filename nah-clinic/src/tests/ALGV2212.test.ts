import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALG_DIET_MIN_SCALE, algDietScaleForHeight } from '../services/ALGDietPdf';

describe('diet scale-to-fit (v2.2.12)', () => {
  it('does not scale when the content already fits', () => {
    expect(algDietScaleForHeight(700, 742)).toBe(1);
    expect(algDietScaleForHeight(742, 742)).toBe(1);
  });
  it('never scales up', () => {
    expect(algDietScaleForHeight(100, 742)).toBe(1);
  });
  it('scales down proportionally for a mild overflow', () => {
    expect(algDietScaleForHeight(800, 742)).toBeCloseTo(742 / 800, 5);
    expect(algDietScaleForHeight(900, 742)).toBeCloseTo(742 / 900, 5);
  });
  it('never goes below the readability floor', () => {
    expect(ALG_DIET_MIN_SCALE).toBe(0.7);
    expect(algDietScaleForHeight(1200, 742)).toBe(0.7);
    expect(algDietScaleForHeight(5000, 742)).toBe(0.7);
  });
  it('handles degenerate inputs', () => {
    expect(algDietScaleForHeight(0, 742)).toBe(1);
    expect(algDietScaleForHeight(-5, 742)).toBe(1);
    expect(algDietScaleForHeight(800, 0)).toBe(1);
  });
  it('a standard full diet fits at or above the floor (the one-page case)', () => {
    // The fullest starter chart (Diabetes, English + Urdu) measures 968px
    // tall at A5 width in headless Chromium; the scale for it must stay
    // above the floor so it lands on one page instead of flowing to two.
    const scale = algDietScaleForHeight(968, 742);
    expect(scale).toBeGreaterThanOrEqual(ALG_DIET_MIN_SCALE);
    expect(968 * scale).toBeLessThanOrEqual(742 + 0.5);
  });
});

describe('mobile card tables (v2.2.12)', () => {
  // Source-level guards: the card layout is CSS + data-label attributes, so
  // these tests pin the markup the layout depends on (a future edit that
  // drops the class or a label fails here instead of silently hiding columns
  // on phones again). The visual check is the headless screenshot audit.
  const medicines = readFileSync('src/features/ALGMedicines.tsx', 'utf8');
  const mobileCss = readFileSync('src/styles/ALGMobile.css', 'utf8');

  it('the Masood Prices table renders as cards on narrow screens', () => {
    // v2.2.27 (P3/C2): compact cards now, like the singles tab — the class
    // gained alg-compact-rows; the data-labels (what the card shows) are
    // unchanged.
    expect(medicines).toContain('alg-table alg-cardrows alg-compact-rows"><thead><tr><th>Code</th><th>Medicine</th><th>Dilution 30ml</th>');
    expect(medicines).toContain('data-label="Dilution 30ml"');
    expect(medicines).toContain('data-label="Q 30ml"');
    expect(medicines).toContain('data-label="Other packing"');
  });
  it('the single-remedy and combination tables are cards too', () => {
    // v2.2.23 (item 2): the potency label is conditional now — a medicine
    // with no potency shows no label at all, so the data-label is set only
    // when there is a value (Potency, or Size for a syrup).
    expect(medicines).toContain("'data-label': pot.label");
    expect(medicines).toContain('data-label="Contains"');
  });
  it('the card CSS hides the header and labels every cell on phones', () => {
    expect(mobileCss).toContain('table.alg-cardrows thead { display: none; }');
    expect(mobileCss).toContain('content: attr(data-label)');
    expect(mobileCss).toContain('@media (max-width: 860px)');
  });
  it('the top bar gives the search its own row on phones', () => {
    expect(mobileCss).toContain('.alg-find { order: 10; flex: 1 1 100%;');
  });
});
