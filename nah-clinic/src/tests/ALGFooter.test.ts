import { describe, expect, it } from 'vitest';
import { ALG_CLINIC, ALG_CLINIC_DEFAULTS, algApplyClinic, algFooterForDoc, algNormalizeFooterText, algResolveClinic } from '../services/ALGClinicInfo';

describe('footer has no dash in "computer generated"', () => {
  it('ships a hyphen-free default footer', () => {
    expect(ALG_CLINIC_DEFAULTS.footerLine1).toBe('This is a computer generated prescription.');
    expect(ALG_CLINIC_DEFAULTS.footerLine1).not.toContain('computer-generated');
    expect(ALG_CLINIC_DEFAULTS.footerLine2).not.toContain('computer-generated');
  });
  it('normalizes saved settings that still carry the old hyphenated text', () => {
    const c = algResolveClinic({ footerLine1: 'This is a computer-generated prescription.', footerLine2: 'Computer-Generated copy. No signature required.' });
    expect(c.footerLine1).toBe('This is a computer generated prescription.');
    expect(c.footerLine2).toBe('computer generated copy. No signature required.');
    expect(algResolveClinic().footerLine1).not.toContain('computer-generated');
  });
  it('normalizes through algApplyClinic so live printouts are hyphen-free', () => {
    algApplyClinic({ footerLine1: 'This is a computer-generated prescription.' });
    expect(ALG_CLINIC.footer).toContain('This is a computer generated prescription.');
    expect(ALG_CLINIC.footer).not.toContain('computer-generated');
    algApplyClinic({});
  });
  it('rewords the hyphen-free text for bill and diet plan', () => {
    expect(algFooterForDoc('This is a computer generated prescription.', 'bill')).toBe('This is a computer generated bill.');
    expect(algFooterForDoc('This is a computer generated prescription.', 'diet plan')).toBe('This is a computer generated diet plan.');
    // Old hyphenated text passed straight to the helper is normalized too.
    expect(algFooterForDoc('This is a computer-generated prescription.', 'bill')).toBe('This is a computer generated bill.');
  });
  it('leaves custom footers without the phrase untouched', () => {
    expect(algNormalizeFooterText('Thank you for visiting us.')).toBe('Thank you for visiting us.');
    expect(algNormalizeFooterText('')).toBe('');
  });
});
