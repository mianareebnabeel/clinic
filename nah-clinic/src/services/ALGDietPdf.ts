import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import type { ALGBilingual, ALGDietContent, ALGDietLanguage, ALGPatient } from '../types/ALGTypes';
import { ALG_CLINIC, algFooterForDoc } from './ALGClinicInfo';
import { algCleanContent } from './ALGDietService';
import { algLoadLogo } from './ALGPdfService';
import { algPrintHtml } from './ALGPrintService';

/*
 * Urdu needs proper letter joining, which jsPDF's built-in fonts cannot do. So each A5 page is drawn by the
 * browser (with the bundled Jameel Noori Nastaleeq font) and placed into a real PDF. Rows are never cut between pages.
 * v2.2.12: the whole chart fits on ONE A5 page — the layout is compacted and the
 * content is scaled down to fit (never below 0.7x, never scaled up). Only a
 * pathological diet that would need to shrink below the readability floor
 * flows to 2 pages instead.
 */
/** A5 page geometry (148×210mm) for the diet PDF/print pipeline — the diet chart prints on A5 like the prescription. */
export const ALG_DIET_PAGE = { pxW: 559, pxH: 794, mmW: 148, mmH: 210, format: 'a5' as const };
const PW = ALG_DIET_PAGE.pxW, PH = ALG_DIET_PAGE.pxH, PAD_X = 32, PAD_TOP = 20, FOOT = 32;
const GREEN = '#0f3d2a', INK = '#1d2a24', SOFT = '#5d6b63', LINE = '#e2d9c4', GOLD = '#b08d3c';
const URDU = "'Jameel Noori Nastaleeq', serif";
const LATIN = "'Segoe UI', system-ui, -apple-system, Arial, sans-serif";

/** Lowest the diet chart may shrink to fit one page — below this it flows to 2 pages instead of becoming unreadable. */
export const ALG_DIET_MIN_SCALE = 0.7;

/**
 * The diet header logo height in px (v2.2.20: 48 → 72). The old 48px logo sat
 * in a header whose right side is ~66px of doctor text, so it looked small
 * with empty space around it; 72px matches the Rx header's proportions
 * (84px logo there) while the one-page rule is re-verified for all 5
 * templates × 3 languages after the change.
 */
export const ALG_DIET_LOGO_HEIGHT_PX = 72;

/**
 * The date printed on a diet chart (v2.2.20): day-first DD-MM-YYYY, like the
 * prescription. The template preview used to pass no date at all, so the
 * chart printed "Date:" with nothing after it — an empty or unrecognised
 * value now falls back to TODAY, so the field is never blank. An ISO date
 * (YYYY-MM-DD, what the app stores) is reformatted; an already day-first
 * date passes through unchanged.
 */
export function algDietDateText(startDate?: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startDate || '').trim());
  if (iso) return `${iso[3]}-${iso[2]}-${iso[1]}`;
  if (/^\d{2}-\d{2}-\d{4}$/.test(String(startDate || '').trim())) return String(startDate).trim();
  const t = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(t.getDate())}-${p(t.getMonth() + 1)}-${t.getFullYear()}`;
}

/**
 * Scale that fits content of `contentHeight` into `availableHeight`: 1 when it
 * already fits, never above 1, never below ALG_DIET_MIN_SCALE. The caller
 * checks whether the scaled content still overflows (the scale hit the floor)
 * and falls back to multiple pages in that case.
 */
export function algDietScaleForHeight(contentHeight: number, availableHeight: number): number {
  if (!(contentHeight > 0) || !(availableHeight > 0)) return 1;
  return Math.min(1, Math.max(ALG_DIET_MIN_SCALE, availableHeight / contentHeight));
}

/** The diet plan footer: the clinic footer line reworded for a diet plan — never "prescription". */
export function algDietFooterText(footer = ALG_CLINIC.footer): string {
  return algFooterForDoc(footer, 'diet plan');
}

function el(tag: string, css = '', text?: string, attrs: Record<string, string> = {}): HTMLElement {
  const e = document.createElement(tag);
  e.style.cssText = css;
  if (text !== undefined) e.textContent = text;
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
  return e;
}

/** English and/or Urdu lines for one bilingual field, in the chosen language mode. */
function lines(b: ALGBilingual, lang: ALGDietLanguage, size: number, bold = false, color = INK, center = false): HTMLElement {
  const box = el('div');
  const w = bold ? '700' : '400';
  if (lang !== 'ur' && b.en.trim()) box.appendChild(el('div', `font:${w} ${size}px/1.45 ${LATIN};color:${color};direction:ltr;text-align:${center ? 'center' : 'left'}`, b.en));
  if (lang !== 'en' && b.ur.trim()) box.appendChild(el('div', `font:${w} ${Math.round(size * 1.35)}px/1.75 ${URDU};color:${color};direction:rtl;text-align:${center ? 'center' : 'right'}`, b.ur));
  return box;
}

function meta(patient: ALGPatient | undefined, startDate: string, lang: ALGDietLanguage): HTMLElement {
  const box = el('div', `display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid ${LINE};margin-bottom:5px`);
  const left = el('div', `font:600 14px/1.5 ${LATIN};color:${INK}`);
  if (patient) {
    left.appendChild(el('div', '', `${patient.name}${patient.age ? ` · ${patient.age} yrs` : ''}${patient.gender ? ` · ${patient.gender}` : ''}`));
    left.appendChild(el('div', `font:400 12px ${LATIN};color:${SOFT}`, `${patient.patientCode}${patient.contact ? ' · ' + patient.contact : ''}`));
  }
  // v2.2.20: the date is day-first and never empty (algDietDateText defaults to today).
  const dateText = algDietDateText(startDate);
  const right = el('div', `font:400 12px/1.6 ${LATIN};color:${SOFT};text-align:right`);
  right.appendChild(el('div', '', `Date: ${dateText}`));
  if (lang !== 'en') {
    // v2.2.18 (P5): the hyphenated date inside an RTL line was reordered by the
    // bidi algorithm (year-first) while the English line showed it day-first —
    // isolate the date so both lines read 13-11-2026.
    const ur = el('div', `font:400 12px/2 ${URDU};direction:rtl`);
    ur.appendChild(document.createTextNode('تاریخ: '));
    ur.appendChild(el('span', '', dateText, { dir: 'ltr' }));
    right.appendChild(ur);
  }
  box.append(left, right);
  return box;
}

function header(logo?: string): HTMLElement {
  const h = el('div', `display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid ${GOLD};padding-bottom:5px;margin-bottom:4px`);
  const l = logo ? el('img', `height:${ALG_DIET_LOGO_HEIGHT_PX}px;width:auto`, undefined, { src: logo, alt: '' }) : el('div');
  const r = el('div', `text-align:right;font:400 12px/1.5 ${LATIN};color:${SOFT}`);
  r.appendChild(el('div', `font:700 16px ${LATIN};color:${GREEN}`, ALG_CLINIC.doctor));
  r.appendChild(el('div', `font:600 13px ${LATIN};color:${GREEN}`, ALG_CLINIC.qualification));
  r.appendChild(el('div', '', ALG_CLINIC.title));
  // No registration number yet (the old NCH-155147 was only a sample): don't leave a blank line in the header.
  if (ALG_CLINIC.registration.trim()) r.appendChild(el('div', '', ALG_CLINIC.registration));
  h.append(l, r);
  return h;
}

function mealBlock(m: ALGDietContent['meals'][number], lang: ALGDietLanguage, body: number): HTMLElement {
  const row = el('div', `display:grid;grid-template-columns:110px 80px 1fr;gap:10px;padding:4px 0;border-bottom:1px solid ${LINE};align-items:start;${lang === 'ur' ? 'direction:rtl' : ''}`);
  row.appendChild(lines(m.name, lang, 13, true, GREEN));
  row.appendChild(el('div', `font:400 12px/1.8 ${LATIN};color:${SOFT};${lang === 'ur' ? 'text-align:right;direction:ltr' : ''}`, m.time));
  const items = el('div');
  m.items.forEach(it => { const w = el('div', 'margin-bottom:1px'); w.appendChild(lines(it, lang, body)); items.appendChild(w); });
  row.appendChild(items);
  return row;
}

function listBlock(title: ALGBilingual, list: ALGBilingual[], lang: ALGDietLanguage, color: string, body: number): HTMLElement {
  const box = el('div', `margin-top:6px;padding:5px 10px;border:1px solid ${LINE};${lang === 'ur' ? 'border-right' : 'border-left'}:4px solid ${color};border-radius:6px`);
  // The box title keeps English + Urdu on ONE line (English left, Urdu right)
  // instead of stacking two lines — the chart has to fit one page.
  if (lang === 'both' && title.en.trim() && title.ur.trim()) {
    const t = el('div', 'display:flex;justify-content:space-between;gap:12px;align-items:baseline');
    t.appendChild(el('div', `font:700 13px/1.45 ${LATIN};color:${color}`, title.en));
    t.appendChild(el('div', `font:700 18px/1.75 ${URDU};color:${color};direction:rtl`, title.ur));
    box.appendChild(t);
  } else {
    box.appendChild(lines(title, lang, 13, true, color));
  }
  list.forEach(i => { const w = el('div', 'margin-top:2px'); w.appendChild(lines(i, lang, body)); box.appendChild(w); });
  return box;
}

export async function algBuildDietPages(content: ALGDietContent, lang: ALGDietLanguage, patient?: ALGPatient, startDate = ''): Promise<{ pages: HTMLElement[]; scale: number; height: number; dispose: () => void }> {
  const c = algCleanContent(content);
  const logo = await algLoadLogo();
  await Promise.all([document.fonts.load(`400 16px "Jameel Noori Nastaleeq"`, 'اردو'), document.fonts.load(`700 16px "Jameel Noori Nastaleeq"`, 'اردو')]);
  await document.fonts.ready;

  const stage = el('div', 'position:fixed;left:-10000px;top:0;z-index:-1');
  document.body.appendChild(stage);
  const pages: HTMLElement[] = [];
  const limit = PH - PAD_TOP - FOOT - 10; // E3: extra clearance so content never reaches the footer
  const contentW = PW - 2 * PAD_X;
  const newPage = () => {
    const page = el('div', `width:${PW}px;height:${PH}px;background:#fff;position:relative;box-sizing:border-box;padding:${PAD_TOP}px ${PAD_X}px 0;overflow:hidden`);
    const inner = el('div'); page.appendChild(inner);
    page.appendChild(el('div', `position:absolute;left:0;right:0;bottom:0;padding:8px 32px 16px;background:#fff;text-align:center;font:italic 11px ${LATIN};color:${SOFT}`, algDietFooterText()));
    page.className = 'alg-diet-page'; stage.appendChild(page); pages.push(page);
    return inner;
  };

  // Build every block once; the same elements are placed (appendChild moves
  // them) whether the chart ends up on one page or flows to two.
  // In bilingual mode every line is printed twice (English + Urdu), so the
  // body text runs one size smaller to keep the chart on one page.
  const body = lang === 'both' ? 12 : 13;
  const blocks: HTMLElement[] = [];
  // Meal and Do/Don't blocks can be split at item granularity when one alone
  // is taller than a page (P4); the header/title/meta/notes cannot.
  const splitKind = new Map<HTMLElement, 'meal' | 'list'>();
  blocks.push(header(logo));
  const titleBox = el('div', 'text-align:center;margin:4px 0 2px');
  titleBox.appendChild(lines(c.title, lang, 19, true, GREEN, true)); blocks.push(titleBox);
  blocks.push(meta(patient, startDate, lang));
  c.meals.forEach(m => { const b = mealBlock(m, lang, body); splitKind.set(b, 'meal'); blocks.push(b); });
  if (c.dos.length) { const b = listBlock(lang === 'ur' ? { en: '', ur: 'کریں' } : lang === 'en' ? { en: 'Do', ur: '' } : { en: 'Do', ur: 'کریں' }, c.dos, lang, '#1f6b45', body); splitKind.set(b, 'list'); blocks.push(b); }
  if (c.donts.length) { const b = listBlock(lang === 'ur' ? { en: '', ur: 'پرہیز کریں' } : lang === 'en' ? { en: "Don't", ur: '' } : { en: "Don't", ur: 'پرہیز کریں' }, c.donts, lang, '#9b2c2c', body); splitKind.set(b, 'list'); blocks.push(b); }
  if (c.notes.en.trim() || c.notes.ur.trim()) { const n = el('div', 'margin-top:6px'); n.appendChild(lines(c.notes, lang, body, false, SOFT)); blocks.push(n); }

  // Fallback for a pathological diet: flow the blocks across pages (rows are
  // never cut) instead of shrinking below the readability floor.
  // v2.2.18 (P4): every flow page repeats the clinic header, and a block taller
  // than one page is split at item granularity instead of being clipped by the
  // page (a pathological Do box used to lose its last items past the page end).
  const flowToPages = () => {
    pages.forEach(p => p.remove()); pages.length = 0;
    let inner = newPage();
    // A fresh header on every page — the header element itself cannot be in
    // two places, so each page gets a newly built one.
    inner.appendChild(header(logo));
    const newFlowPage = () => { inner = newPage(); inner.appendChild(header(logo)); };
    // Splits an oversized block at item granularity: trailing items move to
    // continuation boxes (same styling, title repeated) on fresh pages until
    // everything fits. The first item on a fresh page is always kept, so this
    // always terminates — a single item taller than a page cannot be split.
    const splitBlock = (block: HTMLElement, kind: 'meal' | 'list') => {
      const itemParent = (b: HTMLElement): HTMLElement => (kind === 'list' ? b : (b.children[2] as HTMLElement));
      const itemCount = (b: HTMLElement): number => (kind === 'list' ? b.children.length - 1 : b.children[2].children.length);
      const makeContinuation = (): HTMLElement => {
        if (kind === 'list') {
          const box = block.cloneNode(false) as HTMLElement;
          box.appendChild(block.children[0].cloneNode(true)); // repeat the box title
          return box;
        }
        const row = block.cloneNode(false) as HTMLElement; // same grid styling
        row.appendChild(block.children[0].cloneNode(true)); // meal name
        row.appendChild(block.children[1].cloneNode(true)); // time
        row.appendChild(document.createElement('div')); // fresh items cell
        return row;
      };
      const overflow: HTMLElement[] = [];
      const parent = itemParent(block);
      while (itemCount(block) > 0 && inner.offsetHeight > limit) {
        const last = parent.children[parent.children.length - 1] as HTMLElement;
        parent.removeChild(last); overflow.unshift(last);
      }
      while (overflow.length) {
        newFlowPage();
        const box = makeContinuation();
        inner.appendChild(box);
        const p2 = itemParent(box);
        let placed = 0;
        while (overflow.length) {
          p2.appendChild(overflow[0]);
          if (inner.offsetHeight > limit && placed > 0) { p2.removeChild(overflow[0]); break; }
          overflow.shift(); placed++;
        }
      }
    };
    // blocks[0] is the header — every flow page already has its own.
    blocks.slice(1).forEach(block => {
      inner.appendChild(block);
      // children are [header, ...blocks]: length > 2 means another block is
      // already on this page, so a non-fitting block moves to a fresh page.
      if (inner.offsetHeight > limit && inner.children.length > 2) { inner.removeChild(block); newFlowPage(); inner.appendChild(block); }
      if (inner.offsetHeight > limit) {
        const kind = splitKind.get(block);
        if (kind) splitBlock(block, kind);
        // An unsplittable block taller than a page (only the free-text notes
        // could ever be one) is left as-is — there is no item boundary to
        // split it at.
      }
    });
  };

  // Try one page first: place everything, measure, shrink to fit if needed.
  let scale = 1;
  const inner = newPage();
  blocks.forEach(b => inner.appendChild(b));
  const height = inner.offsetHeight;
  if (height > limit) {
    scale = algDietScaleForHeight(height, limit);
    if (height * scale > limit + 0.5) {
      flowToPages();
      scale = 1;
    } else {
      // Widen the inner box so the scaled content still spans the full width,
      // then check the true (scaled) height and correct once if needed —
      // widening reflows the text, so the measured height changes slightly.
      const apply = (s: number) => {
        inner.style.width = `${contentW / s}px`;
        inner.style.transform = `scale(${s})`;
        inner.style.transformOrigin = 'top left';
      };
      apply(scale);
      const visual = inner.getBoundingClientRect().height;
      if (visual > limit) {
        const corrected = scale * (limit / visual);
        if (corrected >= ALG_DIET_MIN_SCALE) { scale = corrected; apply(scale); }
        else { flowToPages(); scale = 1; }
      }
    }
  }

  // E4: continuation pages carry patient, title and date, and every page of
  // a multi-page chart is numbered.
  if (pages.length > 1) {
    const titleText = (c.title.en || c.title.ur || 'Diet plan').trim();
    pages.forEach((page, i) => {
      page.appendChild(el('div', `position:absolute;right:32px;bottom:34px;font:400 10px ${LATIN};color:${SOFT}`, `Page ${i + 1} of ${pages.length}`));
      if (i > 0) {
        const innerEl = page.children[0] as HTMLElement;
        const strip = el('div', `display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid ${LINE};margin-bottom:5px;font:600 12px ${LATIN};color:${INK}`);
        strip.appendChild(el('div', 'word-break:break-word;overflow-wrap:anywhere', `${patient?.name ?? ''}${patient?.name ? ' · ' : ''}${titleText} (continued)`));
        strip.appendChild(el('div', `font:400 12px ${LATIN};color:${SOFT};white-space:nowrap`, `Date: ${algDietDateText(startDate)}`));
        innerEl.insertBefore(strip, innerEl.children[1] ?? null);
      }
    });
  }
  return { pages, scale, height, dispose: () => stage.remove() };
}

export async function algBuildDietPdf(content: ALGDietContent, lang: ALGDietLanguage, patient?: ALGPatient, startDate = ''): Promise<jsPDF> {
  const { pages, scale, height, dispose } = await algBuildDietPages(content, lang, patient, startDate);
  // Diagnostics for verification (like __nahcBooted): the scale the chart was
  // drawn at, the unscaled content height, and the page count.
  const w = window as unknown as { __algDietScale?: number; __algDietHeight?: number; __algDietPages?: number };
  w.__algDietScale = scale; w.__algDietHeight = height; w.__algDietPages = pages.length;
  const doc = new jsPDF({ unit: 'mm', format: ALG_DIET_PAGE.format, orientation: 'portrait' });
  try {
    for (let i = 0; i < pages.length; i++) {
      const canvas = await html2canvas(pages[i], { scale: 2, backgroundColor: '#ffffff', useCORS: true });
      if (i > 0) doc.addPage(ALG_DIET_PAGE.format, 'portrait');
      doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, ALG_DIET_PAGE.mmW, ALG_DIET_PAGE.mmH);
    }
  } finally { dispose(); }
  return doc;
}

/** Prints the chart as HTML pages in A5 (separate from Download). */
export async function algPrintDiet(content: ALGDietContent, lang: ALGDietLanguage, patient?: ALGPatient, startDate = ''): Promise<void> {
  const { pages, dispose } = await algBuildDietPages(content, lang, patient, startDate);
  const html = pages.map(p => p.outerHTML).join('');
  dispose();
  await algPrintHtml(html, 'A5');
}
