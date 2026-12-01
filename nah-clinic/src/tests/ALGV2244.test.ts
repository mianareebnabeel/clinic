import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ALG_ASSISTANT_IMAGE_MIN_SIDE, ALG_ASSISTANT_IMAGE_STEPS, ALG_ASSISTANT_IMAGE_TARGET_BYTES,
  ALG_ASSISTANT_MAX_FILE_BYTES, algAssistantFileError, algDownscaleSize, algParhezUngroundedMark,
  algPickCompressionStep,
} from '../services/ALGAssistantService';
import {
  ALG_ARIA_CHAT_SYSTEM_PROMPT, ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT,
  ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT, ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT,
} from '../services/ALGAriaPrompts';
import { ALG_APP_VERSION } from '../services/ALGBackupService';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** Every prompt Aria can send — the Doctor Mode guard scans all of them. */
const ALL_PROMPTS = [
  ALG_ARIA_CHAT_SYSTEM_PROMPT,
  ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT,
  ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT,
  ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT,
];

describe('v2.2.44 — Doctor Mode: Aria knows the user IS the doctor (his words, 2026-11-17: "MN doctor he hon")', () => {
  it('the chat prompt names Aria as the clinical AI assistant for Dr. Muhammad Nabeel Ashraf', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('You are Aria, the clinical AI assistant for Dr. Muhammad Nabeel Ashraf at Naseem Ashraf Homeopathic Clinic');
  });
  it('the chat prompt states the user is always the doctor, never a patient', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('The user is always the doctor, never a patient');
  });
  it('the chat prompt forbids telling him to go to a doctor — he IS the doctor', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain("Never tell him to go to a doctor or seek another doctor's opinion — he IS the doctor");
  });
  it('the chat prompt tells Aria to extract findings + exact measurements directly, in the language requested', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('Directly extract all clinical findings, exact measurements (e.g., stone size, location), and medical details in the language requested (Urdu, Hinglish, or English)');
  });
  it('the chat prompt keeps the preview-before-save rule active', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('while keeping the preview-before-save rule active');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('The app shows every action for confirmation before saving');
  });
  it('the RULES repeat the doctor-mode rule (models respond to repetition of key instructions)', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('The user is the doctor — never tell him to go to a doctor or ask another doctor. Extract the findings; he decides what to do with them.');
  });
  it('the parse-visit prompt carries the same Doctor Mode identity + prohibition', () => {
    expect(ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT).toContain('You are Aria, the clinical AI assistant for Dr. Muhammad Nabeel Ashraf at Naseem Ashraf Homeopathic Clinic');
    expect(ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT).toContain('The user is always the doctor, never a patient');
    expect(ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT).toContain("Never tell him to go to a doctor or seek another doctor's opinion — he IS the doctor");
  });
  it('the parse prompt still only fills stated fields and never invents', () => {
    expect(ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT).toContain('Include ONLY the fields the text actually states');
    expect(ALG_ARIA_PARSE_VISIT_SYSTEM_PROMPT).toContain('NEVER invent');
  });
});

describe('v2.2.44 — Doctor Mode guard: no "go see a doctor" phrasing anywhere in Aria\'s prompts', () => {
  // The prohibition itself is worded WITHOUT these substrings (see v2244
  // notes §5): a naive grep cannot tell a prohibition ("Never advise the
  // user to consult a doctor") from advice ("you should consult a doctor"),
  // so the prompt says it a way the guard can pin exactly.
  const FORBIDDEN = [
    'consult a doctor', 'consult your doctor', 'see a doctor', 'doctor se consult',
    'seek medical advice', 'you should consult', 'please consult', 'talk to a doctor',
  ];
  it.each(FORBIDDEN)('no prompt contains "%s" (any case)', (phrase) => {
    for (const p of ALL_PROMPTS) expect(p.toLowerCase()).not.toContain(phrase);
  });
  it('the parhez prompts still address him as the verifier (they were never the problem)', () => {
    expect(ALG_ARIA_PARHEZ_SEARCH_SYSTEM_PROMPT).toContain('the doctor verifies it before it becomes a document');
    expect(ALG_ARIA_PARHEZ_UNGROUNDED_SYSTEM_PROMPT).toContain('the doctor verifies it before it becomes a document');
  });
  it('"doctor verify kar lein" STAYS — it addresses HIM as the doctor (the parhez marking)', () => {
    expect(algParhezUngroundedMark('es patient k liye parhez btao')).toContain('doctor verify kar lein');
    expect(algParhezUngroundedMark('es patient k liye parhez btao')).toContain('Internet check nahi ho saka');
  });
  it('the English parhez marking still asks HIM to verify', () => {
    expect(algParhezUngroundedMark('what is the parhez for this patient')).toContain('please verify it before using it');
  });
});

describe('v2.2.44 — Doctor Mode keeps the clinical guardrails (extraction is not treatment advice)', () => {
  it('Aria still never diagnoses and never suggests treatment', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('NEVER diagnose and NEVER suggest treatment — you identify the issues; the doctor decides');
  });
  it('Aria still never prescribes on her own — suggestions come only from his own history', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('you never prescribe on your own');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('NEVER invent medicines for a visit');
  });
  it('lab-report range logic is intact: flags against printed ranges only, never a guessed range', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('Compare each value against its OWN printed range');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('do NOT guess one');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('If a value has NO printed range');
  });
  it('imaging reports still extract every finding WITH measurements (the v2.2.39 fix)', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('Extract EVERY finding WITH its measurements');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('NEVER say "no reference range"');
  });
  it('the no-delete rule and the JSON envelope rule are intact', () => {
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('You cannot delete anything');
    expect(ALG_ARIA_CHAT_SYSTEM_PROMPT).toContain('You ALWAYS answer with a single JSON object and nothing else');
  });
});

describe('v2.2.44 — size-targeted image compression: the ladder + the 250 KB target', () => {
  it('the target is 250 KB and the floor is 1024px', () => {
    expect(ALG_ASSISTANT_IMAGE_TARGET_BYTES).toBe(250 * 1024);
    expect(ALG_ASSISTANT_IMAGE_MIN_SIDE).toBe(1024);
  });
  it('the steps are 1600px/0.85, then 1280px/0.80, then 1024px/0.75 — best quality first', () => {
    expect(ALG_ASSISTANT_IMAGE_STEPS).toEqual([
      { maxSide: 1600, quality: 0.85 },
      { maxSide: 1280, quality: 0.8 },
      { maxSide: 1024, quality: 0.75 },
    ]);
  });
  it('the steps strictly decrease in size and quality, and the last step is the floor', () => {
    const steps = ALG_ASSISTANT_IMAGE_STEPS;
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i].maxSide).toBeLessThan(steps[i - 1].maxSide);
      expect(steps[i].quality).toBeLessThan(steps[i - 1].quality);
    }
    expect(steps[steps.length - 1].maxSide).toBe(ALG_ASSISTANT_IMAGE_MIN_SIDE);
  });
  it('250 KB of bytes is 341,336 base64 chars — the headless payload bound', () => {
    expect(Math.ceil(ALG_ASSISTANT_IMAGE_TARGET_BYTES / 3) * 4).toBe(341336);
  });
  it('algPickCompressionStep: the first step at/under target wins', () => {
    expect(algPickCompressionStep([100 * 1024, 90 * 1024, 80 * 1024])).toBe(0);
    expect(algPickCompressionStep([300 * 1024, 200 * 1024, 150 * 1024])).toBe(1);
    expect(algPickCompressionStep([300 * 1024, 300 * 1024, 200 * 1024])).toBe(2);
  });
  it('algPickCompressionStep: exactly at the target counts as under', () => {
    expect(algPickCompressionStep([250 * 1024, 100 * 1024, 100 * 1024])).toBe(0);
    expect(algPickCompressionStep([400 * 1024, 250 * 1024, 100 * 1024])).toBe(1);
  });
  it('algPickCompressionStep: when NO step lands under, the LAST step is used (never below 1024px)', () => {
    expect(algPickCompressionStep([900 * 1024, 400 * 1024, 300 * 1024])).toBe(2);
  });
  it('algPickCompressionStep: an empty list is step 0', () => {
    expect(algPickCompressionStep([])).toBe(0);
  });
  it('algDownscaleSize caps at each step: 4000x3000 → 1600x1200, 1280x960, 1024x768', () => {
    expect(algDownscaleSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(algDownscaleSize(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 });
    expect(algDownscaleSize(4000, 3000, 1024)).toEqual({ width: 1024, height: 768 });
  });
  it('algDownscaleSize leaves a small photo untouched at every step', () => {
    expect(algDownscaleSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(algDownscaleSize(800, 600, 1024)).toEqual({ width: 800, height: 600 });
  });
  it('the 5 MB cap on the ORIGINAL file is intact', () => {
    expect(ALG_ASSISTANT_MAX_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(algAssistantFileError({ size: 5 * 1024 * 1024 + 1, type: 'image/jpeg' })).toContain('over 5 MB');
    expect(algAssistantFileError({ size: 5 * 1024 * 1024, type: 'image/jpeg' })).toBeUndefined();
  });
  it('PDFs are accepted (sent untouched — no image to compress) and other types rejected', () => {
    expect(algAssistantFileError({ size: 1024, type: 'application/pdf' })).toBeUndefined();
    expect(algAssistantFileError({ size: 1024, type: 'text/plain' })).toContain('Only photos and PDF');
  });
});

describe('v2.2.44 — version pins', () => {
  it('the app version constant is 2.2.45', () => { expect(ALG_APP_VERSION).toBe('2.2.48'); });
  it('package.json and the manifest agree on 2.2.45 / versionCode 46', () => {
    expect(JSON.parse(src('../../package.json')).version).toBe('2.2.48');
    const xml = src('../../../nahc-android/app/src/main/AndroidManifest.xml');
    expect(xml).toContain('android:versionCode="50"');
    expect(xml).toContain('android:versionName="2.2.48"');
  });
  it('the service-worker cache name is bumped to v2.2.44', () => {
    expect(src('../../public/sw.js')).toContain('nahc-clinic-v2.2.48');
  });
});
