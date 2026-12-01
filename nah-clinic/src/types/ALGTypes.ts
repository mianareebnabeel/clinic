export type ALGForm = 'Drops' | 'Syrup' | 'Tablet' | 'Powder' | 'Bottle' | string;

/** v2.2.48 (CDS): how two remedies relate in standard materia medica. */
export type ALGRemedyRelation = 'complementary' | 'inimical' | 'antidotal';
/** One remedy-relationship row (v2.2.48 CDS). `a`/`b` are remedy NAMES as in the medicines list. `draft: true` = the shipped draft table, not yet verified by the doctor. */
export interface ALGRemedyRelationship { a: string; b: string; relation: ALGRemedyRelation; note: string; draft: boolean; }
/** One standard medical red flag (v2.2.48 CDS). `draft: true` = the shipped draft list, not yet verified by the doctor. */
export interface ALGRedFlag { id: string; label: string; keywords: string[]; advice: string; draft: boolean; }
/** One remedy suggestion from the CDS reference (v2.2.48). Suggestions are reference only — the doctor always makes the final choice. */
export interface ALGCdsSuggestion { itemType: 'single' | 'compound'; id: string; code: string; name: string; reason: string; score: number; }
/** One CDS alert on a prescription or typed symptoms (v2.2.48). */
export interface ALGCdsAlert { level: 'warn' | 'info'; kind: 'interaction' | 'allergy' | 'redflag'; text: string; }

export interface ALGPriceVariant { id: string; form: ALGForm; qty: number | string; unit: string; price: number; }

export interface ALGMedicine {
  id: string;
  name: string;
  potency: string;
  price: number;
  form: ALGForm;
  category: string;
  active: boolean;
  priceVariants: ALGPriceVariant[];
  /** Permanent single-remedy code, e.g. "NAH-101". Never recalculated. */
  code: string;
  /** Bottle size for syrups (v2.2.23, item 1), e.g. "120ml". Syrups have a size, not a potency — shown wherever potency would be. Empty/absent on other forms. */
  size?: string;
  /** Manual stock only (Phase 11). Dispensing never changes this. 0 = not counted yet. */
  stockQty?: number;
  /** Warn when stock falls to this level. 0 = no warning for this item. */
  reorderLevel?: number;
  /**
   * Price of ONE tablet, in rupees (v2.2.20). Tablets are dispensed by count,
   * so a prescription line takes a quantity and the line total is
   * quantity × perTabletPrice. Default Rs 10 = the Rs 200 tablet pack ÷ the
   * nominal 20-tablet pack size; the user can change it per medicine.
   * Undefined = never set (the normalize step fills it where a Tablet
   * variant exists — existing installs' prices are never overwritten).
   */
  perTabletPrice?: number;
}

export interface ALGCompoundComponent { id: string; medName: string; qty: string | number; potency?: string; }

export interface ALGCompound {
  id: string; name: string; components: ALGCompoundComponent[];
  dose: string; freq: string; timing: string; duration: string; route: string; instructions: string;
  priceVariants: ALGPriceVariant[]; createdAt: string; updatedAt: string;
  /** Permanent combination code, e.g. "NAH-201". */
  code: string;
  /**
   * Seeded brand combinations (v2.2.15): 'masood' = a Dr. Masood HR product from the
   * store catalogue. The store lists no ingredients, so these carry an EMPTY components
   * list plus the store indication as their description — ingredients are never invented.
   * The ≥2-components validation is relaxed ONLY for these (see algValidateCompound).
   */
  source?: 'masood';
  /** Store indication for a seeded brand combination (e.g. what HR-06 is for). Empty on user-made combinations. */
  indication?: string;
  /** False = deactivated (kept in the list, cannot be prescribed). Undefined = active (old records). */
  active?: boolean;
  /** Manual stock only (Phase 11). Dispensing never changes this. 0 = not counted yet. */
  stockQty?: number;
  /** Warn when stock falls to this level. 0 = no warning for this item. */
  reorderLevel?: number;
}

/** One weight reading (v2.2.15). Lives on the patient record, so it syncs with the patient. */
export interface ALGWeightReading { id: string; patientId: string; date: string; weightKg: number; note: string; createdAt: string }

export interface ALGPatient {
  id: string;              // permanent internal ID (kept from the legacy app)
  patientCode: string;     // human-readable NHC-101
  name: string; age: string; gender: string; contact: string; address: string;
  dob: string; notes: string; date?: string; followup?: string; lastComplaint?: string; history?: string;
  createdAt: string;
  /** Height in cm (optional, v2.2.15). Together with the latest weight it gives the BMI. */
  heightCm?: number;
  /** Known allergies, comma-separated free text (v2.2.48 CDS) — e.g. "Sulphur, penicillin". Checked against every prescription line. */
  allergies?: string;
  /** Structured weight history (v2.2.15). Separate from the visit form's free-text weight vital. */
  weightReadings?: ALGWeightReading[];
}

/** One line on a prescription. Legacy shape is preserved; `code` is added. */
export interface ALGRxItem {
  itemType: 'single' | 'compound';
  name?: string; price?: number; code?: string;
  /** Bottle size for a syrup line (v2.2.23, item 1), e.g. "120ml" — printed in the POTENCY column instead of a potency. */
  size?: string;
  /**
   * Quantity pricing (v2.2.20 tablets, v2.2.22 all lines): `qty` = how many
   * are dispensed (tablets for a tablet line, bottles/units otherwise),
   * `unitPrice` = price of one. The line total (`price`) is qty × unitPrice
   * at entry time; Divide may override `price` afterwards (the quantity
   * stays on the line and still prints). Absent on old lines, which read
   * as 1 × the line price.
   */
  qty?: number; unitPrice?: number;
  [key: string]: unknown;
}

/** Whether the visit happened at the clinic or online. Per visit, not per patient — the same patient can do both. Old records without it are physical. */
export type ALGVisitType = 'physical' | 'online';

/** Discount on a prescription: a flat Rs amount or a percentage of the subtotal (medicines + consultation fee). Absent on old records = no discount. */
export interface ALGDiscount { type: 'flat' | 'percent'; value: number; }

/** One saved line of a prescription template (v2.2.15). Price is the fallback used only when the medicine is no longer on file; applying a template normally takes the price from the current medicine defaults. */
export interface ALGRxTemplateItem {
  itemType: 'single' | 'compound'; name: string; code?: string;
  potency?: string; dose?: string; freq?: string; timing?: string; price: number;
  /** Bottle size for a syrup line (v2.2.23, item 1) — carried through templates like the potency. */
  size?: string;
  /** Dosage form of the line (v2.2.22): a template tablet line re-prices per tablet, a bottle line per bottle — without the form the two are indistinguishable. */
  form?: string;
  /** Quantity + unit price, carried through templates like any other line field (v2.2.20 tablets, v2.2.22 all lines). */
  qty?: number; unitPrice?: number;
}

/** A named, reusable set of prescription lines (v2.2.15, e.g. "Sugar protocol"). Synced via the clinic_meta row — no new Supabase table. */
export interface ALGRxTemplate {
  id: string; name: string; items: ALGRxTemplateItem[]; instructions?: string;
  createdAt: string; updatedAt: string;
}

export interface ALGPrescription {
  id: string; rxNumber: string; createdAt?: string; patientId: string; visitId?: string; date: string;
  complaint?: string; symptoms?: string; history?: string; diagnosis?: string;
  medicines: ALGRxItem[]; instructions?: string;
  followup?: string; followupStatus?: string | null;
  consultFee: number; showPrice?: boolean; visitType?: ALGVisitType; discount?: ALGDiscount;
  /** true = the consultation was not charged: the fee still prints in the fee block below the table ("— Not charged") and the grand total excludes it. Absent on old records = charged. (Before v2.2.28 the waived fee printed as a discount row inside the table.) */
  feeWaived?: boolean;
  /**
   * The clinic's standard consultation fee at save time (v2.2.28, item 12):
   * the Settings default when this visit was saved. When the charged fee
   * differs (a concession — e.g. standard Rs 1,000, charged Rs 500) the
   * prescription shows both lines, so the patient can see what was charged
   * against the standard fee. A snapshot, not a live lookup — an old Rx
   * reprinted later still shows the fee that applied then. Absent on old
   * records = same as the charged fee (one line).
   */
  standardFee?: number;
  /**
   * Per-prescription print overrides (v2.2.28, item 8): only the toggles
   * this prescription changes from the Settings defaults. They apply to
   * THIS prescription only; Settings stays the default for everything
   * else. Absent = follow Settings entirely.
   */
  printOverrides?: Partial<ALGRxPrintOptions>;
  /** Patient-facing privacy: true = print codes only, no medicine names. */
  hideNames?: boolean;
  paymentStatus?: string; paidAmount?: number; paymentMethod?: string;
  invoiceNumber?: string | null; vitals?: Record<string, string>;
}

export interface ALGVisit { id: string; patientId: string; date: string; rxId?: string; createdAt: string; visitType?: ALGVisitType; }

export interface ALGPayment {
  id: string; patientId: string; rxId: string; date: string; amount: number; method: string; note: string;
  /** true when created by migration from a legacy paidAmount (date = prescription date). */
  migrated?: boolean;
  /** true when created by the visit form's "paid now" field (replaced if that visit is re-saved). */
  auto?: boolean;
}

export type ALGBpSlot = 'morning' | 'afternoon' | 'evening' | 'other';
export interface ALGBpReading { id: string; patientId: string; date: string; time: string; slot: ALGBpSlot; systolic: number; diastolic: number; pulse?: number; note: string; createdAt: string }
export type ALGSugarUnit = 'mg/dL' | 'mmol/L';
export type ALGSugarContext = 'fasting' | 'before meal' | 'after meal' | 'bedtime' | 'random';
export interface ALGSugarReading { id: string; patientId: string; date: string; time: string; slot: string; context: ALGSugarContext; value: number; unit: ALGSugarUnit; note: string; createdAt: string }

/** Everything printed in the prescription header/footer. Edited on the Settings page, never hard-coded in the layout. */
export interface ALGClinicSettings {
  name: string; doctor: string; degree: string; title: string; regNo: string; address: string; phone: string;
  footerLine1: string; footerLine2: string;
  /** Custom logo as a data URL. Empty = the bundled public/ALGLogo.png. */
  logo: string;
  /** Urdu clinic details, printed on Urdu prescriptions (v2.2.24, item 5).
      They are independent fields (not translations of the English ones) so
      the clinic can correct the Urdu wording in Settings. */
  nameUr: string; doctorUr: string; degreeUr: string; titleUr: string; addressUr: string;
  footerLine1Ur: string; footerLine2Ur: string;
}

/** Prescription language (v2.2.24, item 5): totally English or totally Urdu — never mixed on one prescription. */
export type ALGRxLanguage = 'en' | 'ur';

export type ALGApptStatus = 'scheduled' | 'checked-in' | 'completed' | 'cancelled' | 'no-show';
export interface ALGAppointment { id: string; patientId?: string; name: string; phone: string; date: string; time: string; purpose: string; status: ALGApptStatus; createdAt: string }
export interface ALGExpense { id: string; date: string; category: string; description: string; amount: number; method: string; createdAt: string }
export interface ALGDashNote { text: string; updatedAt: string }

export interface ALGBilingual { en: string; ur: string }
export interface ALGDietMeal { id: string; name: ALGBilingual; time: string; items: ALGBilingual[] }
/** The editable body shared by templates and by a patient's own copy of a chart. */
export interface ALGDietContent { title: ALGBilingual; meals: ALGDietMeal[]; dos: ALGBilingual[]; donts: ALGBilingual[]; notes: ALGBilingual }
export interface ALGDietTemplate extends ALGDietContent { id: string; category: string; builtin?: boolean; createdAt: string; updatedAt: string }
export type ALGDietLanguage = 'en' | 'ur' | 'both';
export interface ALGDietAssignment {
  id: string; patientId: string; templateId?: string; assignedDate: string; startDate: string;
  language: ALGDietLanguage;
  /** Patient's own copy: editing it never changes the template, and editing the template never changes it. */
  content: ALGDietContent; createdAt: string;
}

export interface ALGNote { id: string; patientId: string; date: string; title: string; description: string; createdAt: string; }

/** One manual stock change (Phase 11). Stock is only ever changed by hand, never by dispensing. */
export interface ALGStockMovement {
  id: string; itemType: 'single' | 'compound'; itemId: string;
  direction: 'in' | 'out'; qty: number; date: string; reason: string; note: string; createdAt: string;
}

/** Which blocks print on the prescription (Settings → Prescription print). All on except `diagnosis` (off). */
export interface ALGRxPrintOptions {
  logo: boolean; degreeLine: boolean; regNo: boolean; patientContact: boolean; patientAgeGender: boolean;
  potencyCol: boolean; doseCol: boolean; freqCol: boolean;
  instructions: boolean; diagnosis: boolean; vitals: boolean; feeLine: boolean; followup: boolean; footer: boolean; addressLine: boolean;
}

/** Payment account printed on the bill (Settings → Payment details). Pre-filled with the clinic's JazzCash account; editable like the clinic address/phone. */
export interface ALGPaymentSettings {
  /** Account holder name, e.g. the clinic or doctor name. */
  title: string;
  /** Account / wallet number. Also the payload of the auto-generated QR code. */
  number: string;
  /** Bank or wallet label, e.g. JazzCash, EasyPaisa, or a bank name. */
  label: string;
  /** Uploaded QR image as a data URL. When set, it is used on the bill instead of the auto-generated QR. */
  qrImage: string;
}

export interface ALGDb {
  dbVersion: number;
  patients: ALGPatient[]; prescriptions: ALGPrescription[]; medicines: ALGMedicine[]; compounds: ALGCompound[];
  visits: ALGVisit[]; payments: ALGPayment[]; notes: ALGNote[];
  bpReadings: ALGBpReading[]; sugarReadings: ALGSugarReading[]; sugarSlots: string[];
  settings?: { clinic?: Partial<ALGClinicSettings>; printDiagnosis?: boolean; rxPrint?: Partial<ALGRxPrintOptions>; payment?: Partial<ALGPaymentSettings>; defaultConsultFee?: number;
    /** Default prescription language (v2.2.24, item 5). Absent = English. */
    rxLanguage?: ALGRxLanguage;
    /** Default prescription privacy (v2.2.24, item 4): when on, new visits start with codes-only printing. Per-visit choice still wins. */
    hideNamesDefault?: boolean;
    /**
     * CDS tables edited by the doctor (v2.2.48). Absent = the shipped DRAFT
     * tables apply. A saved EMPTY array means the doctor cleared the table
     * on purpose — that check is then OFF, not the draft.
     */
    cdsRelationships?: ALGRemedyRelationship[];
    cdsRedFlags?: ALGRedFlag[] };
  appointments: ALGAppointment[]; expenses: ALGExpense[]; dashNote?: ALGDashNote;
  dietTemplates: ALGDietTemplate[]; dietAssignments: ALGDietAssignment[]; dietSeeded?: boolean;
  stockMovements: ALGStockMovement[];
  /** Saved prescription templates (v2.2.15). Synced via the clinic_meta row. */
  rxTemplates: ALGRxTemplate[];
  counters: { patient: number; rx: number; singleCode: number; comboCode: number };
  migratedFrom?: string; migratedAt?: string;
}

export interface ALGMigrationReport {
  ok: boolean;
  before: { patients: number; prescriptions: number; medicines: number; compounds: number; billed: number; paid: number };
  after: { patients: number; prescriptions: number; medicines: number; compounds: number; visits: number; payments: number; billed: number; paid: number };
  problems: string[];
  possibleDuplicatePatients: string[][];
}
