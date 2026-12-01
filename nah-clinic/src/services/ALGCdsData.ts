/*
 * CDS draft data (v2.2.48).
 *
 * DRAFT — NOT verified by the doctor. Every row carries `draft: true` and the
 * tables are editable in-app (Settings → CDS). The doctor's saved table
 * replaces the draft (see algResolveCdsRelationships / algResolveCdsRedFlags).
 *
 * Sources: standard homeopathic materia medica (Boericke, Kent, Clarke) for
 * the relationship pairs and the remedy keynotes; standard medical red-flag
 * lists for the referral flags. Only widely-documented pairs and well-known
 * polychrest indications are included — when in doubt a row was left OUT.
 *
 * Remedy names must match ALG_DEFAULT_MEDICINE_NAMES verbatim: a name that
 * is not in the medicines list can never be prescribed, so it can never be
 * suggested. (Verified against the seeded list, 2026-12-01.)
 */
import type { ALGDb, ALGRedFlag, ALGRemedyRelationship } from '../types/ALGTypes';

/**
 * Remedy-relationship pairs from standard materia medica.
 * - complementary: B often follows A well in the same case.
 * - inimical: A and B should not follow each other.
 * - antidotal (directional): A antidotes (neutralises) B — the stored
 *   direction is what the checker reports.
 */
export const ALG_CDS_RELATIONSHIPS_DRAFT: ALGRemedyRelationship[] = [
  // --- Complementary: the second remedy often follows the first well. ---
  { a: 'Aconitum Napellus', b: 'Sulphur', relation: 'complementary', note: 'Sulphur often completes the cure Aconite begins in acute fevers.', draft: true },
  { a: 'Bryonia Alba', b: 'Rhus Toxicodendron', relation: 'complementary', note: 'The classic alternating pair in rheumatic and febrile complaints.', draft: true },
  { a: 'Nux Vomica', b: 'Sulphur', relation: 'complementary', note: 'Sulphur follows Nux well when the indicated remedy seems to fail to act.', draft: true },
  { a: 'Pulsatilla Nigricans', b: 'Silicea Terra', relation: 'complementary', note: 'Silica follows Pulsatilla in chronic catarrhal and suppurative states.', draft: true },
  { a: 'Calcarea Carbonica', b: 'Lycopodium Clavatum', relation: 'complementary', note: 'Lycopodium follows Calcarea in chronic digestive and constitutional cases.', draft: true },
  { a: 'Calcarea Carbonica', b: 'Belladonna', relation: 'complementary', note: 'Belladonna follows Calcarea in acute glandular and febrile complaints.', draft: true },
  { a: 'Sepia Officinalis', b: 'Natrum Muriaticum', relation: 'complementary', note: 'Natrum mur. complements Sepia in chronic female and grief-related complaints.', draft: true },
  { a: 'Phosphorus', b: 'Carbo Vegetabilis', relation: 'complementary', note: 'Carbo veg. follows Phosphorus in collapse and weak, chilly states.', draft: true },
  { a: 'Arsenicum Album', b: 'Phosphorus', relation: 'complementary', note: 'Phosphorus follows Arsenicum in exhausted, restless respiratory cases.', draft: true },
  { a: 'Mercurius Solubilis', b: 'Hepar Sulphuris', relation: 'complementary', note: 'Hepar often follows Mercurius in suppurative and glandular cases.', draft: true },
  { a: 'Thuja Occidentalis', b: 'Silicea Terra', relation: 'complementary', note: 'Silica follows Thuja in chronic sycotic and suppurative cases.', draft: true },
  { a: 'Lachesis Mutus', b: 'Lycopodium Clavatum', relation: 'complementary', note: 'Lycopodium follows Lachesis in chronic liver and climacteric complaints.', draft: true },
  // --- Inimical: the two should not follow each other. ---
  { a: 'Apis Mellifica', b: 'Rhus Toxicodendron', relation: 'inimical', note: 'Apis and Rhus tox. are inimical — they should not follow each other.', draft: true },
  { a: 'Phosphorus', b: 'Causticum', relation: 'inimical', note: 'Phosphorus and Causticum are inimical — they should not follow each other.', draft: true },
  { a: 'Silicea Terra', b: 'Mercurius Solubilis', relation: 'inimical', note: 'Silica and Mercury are inimical — they should not follow each other.', draft: true },
  { a: 'Nux Vomica', b: 'Zincum Metallicum', relation: 'inimical', note: 'Nux vomica and Zincum are inimical — they should not follow each other.', draft: true },
  { a: 'Cantharis Vesicatoria', b: 'Coffea Cruda', relation: 'inimical', note: 'Cantharis and Coffea are inimical — they should not follow each other.', draft: true },
  { a: 'Ignatia Amara', b: 'Coffea Cruda', relation: 'inimical', note: 'Ignatia and Coffea are inimical — they should not follow each other.', draft: true },
  // --- Antidotal (directional): A antidotes B. ---
  { a: 'Nux Vomica', b: 'Coffea Cruda', relation: 'antidotal', note: 'Nux vomica antidotes the effects of coffee.', draft: true },
  { a: 'Chamomilla', b: 'Coffea Cruda', relation: 'antidotal', note: 'Chamomilla antidotes the effects of coffee.', draft: true },
  { a: 'Camphora', b: 'Cantharis Vesicatoria', relation: 'antidotal', note: 'Camphor antidotes Cantharis.', draft: true },
  { a: 'Camphora', b: 'Phosphorus', relation: 'antidotal', note: 'Camphor antidotes Phosphorus.', draft: true },
  { a: 'Sulphur', b: 'Mercurius Solubilis', relation: 'antidotal', note: 'Sulphur antidotes the bad effects of Mercury.', draft: true },
  { a: 'Nitricum Acidum', b: 'Mercurius Solubilis', relation: 'antidotal', note: 'Nitric acid antidotes the bad effects of Mercury.', draft: true },
  { a: 'Pulsatilla Nigricans', b: 'Chamomilla', relation: 'antidotal', note: 'Pulsatilla antidotes Chamomilla.', draft: true },
  { a: 'Aconitum Napellus', b: 'Chamomilla', relation: 'antidotal', note: 'Aconite antidotes Chamomilla.', draft: true },
  { a: 'Ipecacuanha', b: 'Arsenicum Album', relation: 'antidotal', note: 'Ipecacuanha antidotes Arsenicum.', draft: true },
  { a: 'China Officinalis', b: 'Arsenicum Album', relation: 'antidotal', note: 'China antidotes Arsenicum.', draft: true },
  { a: 'Aconitum Napellus', b: 'Arnica Montana', relation: 'antidotal', note: 'Aconite antidotes Arnica.', draft: true },
];

/**
 * Standard medical red flags. A match means the patient should be referred
 * to a hospital / allopathic doctor immediately — the app never suggests a
 * remedy instead of the referral.
 */
export const ALG_CDS_RED_FLAGS_DRAFT: ALGRedFlag[] = [
  { id: 'rf-chest-pain', label: 'Chest pain or pressure', keywords: ['chest pain', 'chest pressure', 'chest tightness', 'pain in chest', 'pressure in chest', 'squeezing chest', 'angina', 'crushing chest pain'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-breathlessness', label: 'Severe breathlessness', keywords: ['severe breathlessness', 'cannot breathe', 'can\'t breathe', 'shortness of breath', 'difficulty breathing', 'gasping', 'breathless', 'suffocating', 'struggling to breathe'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-coughing-blood', label: 'Coughing up blood', keywords: ['coughing blood', 'coughing up blood', 'blood in sputum', 'haemoptysis', 'hemoptysis', 'spitting blood', 'blood when coughing'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-fever-neck-stiffness', label: 'High fever with neck stiffness or rash', keywords: ['fever with neck stiffness', 'stiff neck with fever', 'fever with rash', 'high fever and stiff neck', 'neck stiffness', 'fever and stiff neck'], advice: 'Refer to hospital / allopathic doctor immediately — possible meningitis, do not delay.', draft: true },
  { id: 'rf-stroke', label: 'Sudden one-sided weakness, numbness or slurred speech', keywords: ['sudden weakness one side', 'one-sided weakness', 'one side weakness', 'face drooping', 'slurred speech', 'sudden numbness', 'arm weakness', 'leg weakness one side', 'sudden weakness', 'mouth drooping'], advice: 'Refer to hospital / allopathic doctor immediately — possible stroke, do not delay.', draft: true },
  { id: 'rf-thunderclap-headache', label: 'Thunderclap / worst-ever headache', keywords: ['worst headache ever', 'sudden severe headache', 'thunderclap headache', 'worst headache of my life', 'sudden worst headache', 'worst headache'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-heavy-bleeding', label: 'Heavy or uncontrolled bleeding', keywords: ['heavy bleeding', 'uncontrolled bleeding', 'bleeding won\'t stop', 'bleeding not stopping', 'profuse bleeding', 'bleeding heavily'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-vomiting-blood', label: 'Vomiting blood or black stools', keywords: ['vomiting blood', 'vomit blood', 'black stools', 'tarry stools', 'blood in vomit', 'melena', 'coffee ground vomit', 'black stool'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-severe-abdominal-pain', label: 'Severe abdominal pain with rigidity', keywords: ['severe abdominal pain', 'rigid abdomen', 'board-like abdomen', 'stomach hard as board', 'severe stomach pain', 'abdomen rigid', 'belly hard as board'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-head-injury', label: 'Head injury with vomiting or drowsiness', keywords: ['head injury', 'hit head vomiting', 'head injury drowsy', 'head injury unconscious', 'blow to head', 'head injury vomiting'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-suicidal-thoughts', label: 'Suicidal thoughts', keywords: ['suicidal', 'suicide', 'want to die', 'kill myself', 'end my life', 'self harm', 'self-harm', 'want to kill myself'], advice: 'Take seriously — refer for urgent psychiatric help immediately and do not leave the patient alone.', draft: true },
  { id: 'rf-infant-fever', label: 'Fever in an infant under 3 months', keywords: ['baby fever under 3 months', 'infant fever', 'newborn fever', 'baby under 3 months fever', '2 month old fever', '1 month old fever', 'baby fever'], advice: 'Refer to hospital / paediatrician immediately — fever under 3 months is always urgent.', draft: true },
  { id: 'rf-seizure', label: 'Seizure / fit', keywords: ['seizure', 'convulsion', 'shaking fit', 'epilepsy attack', 'unconscious shaking', 'having a fit', 'fits'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-dehydration', label: 'Severe dehydration', keywords: ['no urine', 'not passing urine', 'severe dehydration', 'very dry mouth', 'sunken eyes', 'no urine for a day', 'not passed urine'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-very-high-fever', label: 'Very high fever (104°F / 40°C or above)', keywords: ['fever 104', 'fever 105', 'very high fever', 'fever 40', 'temperature 104', 'temperature 105', 'fever 103'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-vision-loss', label: 'Sudden loss of vision', keywords: ['sudden vision loss', 'lost vision suddenly', 'cannot see suddenly', 'sudden blindness', 'vision loss suddenly'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-face-swelling', label: 'Swelling of face, lips or throat (severe allergy)', keywords: ['face swelling', 'lips swelling', 'throat swelling', 'swollen face', 'swollen lips', 'allergic swelling', 'anaphylaxis', 'swelling of face'], advice: 'Refer to hospital / allopathic doctor immediately — possible anaphylaxis, do not delay.', draft: true },
  { id: 'rf-persistent-vomiting', label: 'Persistent vomiting — unable to keep fluids down', keywords: ['vomiting everything', 'cannot keep water down', 'persistent vomiting', 'vomiting all day', 'unable to keep fluids down', 'vomiting continuously'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
  { id: 'rf-blood-in-urine', label: 'Blood in urine', keywords: ['blood in urine', 'red urine', 'haematuria', 'hematuria', 'bloody urine', 'blood while urinating'], advice: 'Refer to hospital / allopathic doctor immediately — do not delay.', draft: true },
];

/**
 * Condition → single-remedy keyword map from standard materia medica
 * keynotes (Boericke). Well-known polychrest indications ONLY.
 *
 * Every `remedy` name exists verbatim in ALG_DEFAULT_MEDICINE_NAMES
 * (verified 2026-12-01). Keywords are lowercase; include common spellings
 * and variants (diarrhoea/diarrhea, haemorrhoids/hemorrhoids).
 */
export interface ALGCdsKeywordRow { keywords: string[]; remedy: string; reason: string }
export const ALG_CDS_KEYWORDS: ALGCdsKeywordRow[] = [
  // --- Fever ---
  { keywords: ['fever', 'high fever', 'sudden fever', 'fever with restlessness', 'fever with thirst'], remedy: 'Aconitum Napellus', reason: 'First remedy for sudden high fever with restlessness and thirst.' },
  { keywords: ['fever', 'high fever', 'fever with flushed face', 'fever with throbbing headache', 'fever with dilated pupils'], remedy: 'Belladonna', reason: 'Sudden high fever with flushed face and throbbing headache.' },
  { keywords: ['fever', 'low grade fever', 'fever with weakness', 'slow fever', 'fever with chill'], remedy: 'Gelsemium Sempervirens', reason: 'Slow fever with dullness, heaviness and weakness.' },
  { keywords: ['fever', 'fever with chill', 'intermittent fever', 'fever with sweating', 'malarial fever'], remedy: 'China Officinalis', reason: 'Intermittent fever with chill followed by sweat.' },
  { keywords: ['fever', 'fever with body ache', 'fever with joint pain'], remedy: 'Bryonia Alba', reason: 'Fever with body ache, worse on movement.' },
  { keywords: ['fever', 'fever with restlessness', 'fever with anxiety', 'fever worse at night', 'burning fever'], remedy: 'Arsenicum Album', reason: 'Fever with restlessness, anxiety and burning pains, worse after midnight.' },
  { keywords: ['fever', 'fever with shivering', 'fever with chilliness'], remedy: 'Ferrum Phosphoricum', reason: 'Early fever with chill and shivering, first stage of inflammation.' },
  { keywords: ['fever', 'fever with sweating', 'night sweats', 'sweating at night'], remedy: 'Silicea Terra', reason: 'Night sweats with chilliness and weakness.' },
  { keywords: ['fever', 'fever with thirstlessness', 'fever without thirst'], remedy: 'Pulsatilla Nigricans', reason: 'Fever with thirstlessness and changeable symptoms.' },
  // --- Cough, cold, flu ---
  { keywords: ['cough', 'dry cough', 'cough worse at night', 'barking cough', 'croupy cough'], remedy: 'Spongia Tosta', reason: 'Dry, barking, croupy cough, worse at night.' },
  { keywords: ['cough', 'dry cough', 'cough with vomiting', 'whooping cough', 'cough worse lying down'], remedy: 'Drosera Rotundifolia', reason: 'Spasmodic, whooping cough with vomiting.' },
  { keywords: ['cough', 'cough with phlegm', 'loose cough', 'cough with rattling', 'cough with mucus'], remedy: 'Antimonium Tartaricum', reason: 'Loose cough with rattling mucus the patient cannot cough up.' },
  { keywords: ['cough', 'cough with thick yellow phlegm', 'cough with green mucus'], remedy: 'Kali Bichromicum', reason: 'Cough with thick, ropy, yellow-green mucus.' },
  { keywords: ['cough', 'cough with chest pain', 'cough worse on movement', 'dry painful cough'], remedy: 'Bryonia Alba', reason: 'Dry, painful cough, worse on movement, better holding the chest.' },
  { keywords: ['cough', 'cough with blood', 'blood in cough', 'haemoptysis'], remedy: 'Ipecacuanha', reason: 'Cough with bright red blood and nausea.' },
  { keywords: ['cold', 'coryza', 'runny nose', 'sneezing', 'watery nasal discharge'], remedy: 'Allium Cepa', reason: 'Watery, acrid nasal discharge with sneezing and watery eyes.' },
  { keywords: ['cold', 'coryza', 'sneezing', 'hay fever', 'allergic cold'], remedy: 'Sabadilla', reason: 'Sneezing with itchy nose and hay-fever type cold.' },
  { keywords: ['cold', 'coryza', 'thick nasal discharge', 'blocked nose', 'sinusitis'], remedy: 'Kali Bichromicum', reason: 'Thick, stringy nasal discharge with sinus pressure.' },
  { keywords: ['cold', 'cough', 'flu', 'influenza', 'flu with body ache'], remedy: 'Gelsemium Sempervirens', reason: 'Flu with heaviness, dullness and aching limbs.' },
  { keywords: ['cold', 'coryza', 'cold with sore throat', 'cold worse in damp weather'], remedy: 'Dulcamara', reason: 'Cold and cough from damp, cold weather.' },
  { keywords: ['cough', 'cough worse in cold air', 'tickling cough', 'cough from tickling in throat'], remedy: 'Rumex Crispus', reason: 'Tickling cough, worse on breathing cold air.' },
  { keywords: ['cold', 'coryza', 'watery eyes', 'eye irritation with cold'], remedy: 'Euphrasia Officinalis', reason: 'Cold with watery, irritated eyes.' },
  { keywords: ['cold', 'coryza', 'cold with loss of smell', 'anosmia'], remedy: 'Natrum Muriaticum', reason: 'Cold with loss of smell and taste.' },
  // --- Diarrhoea, constipation, stomach ---
  { keywords: ['diarrhoea', 'diarrhea', 'loose motions', 'loose stools', 'watery stools'], remedy: 'Arsenicum Album', reason: 'Watery diarrhoea with burning, restlessness and weakness.' },
  { keywords: ['diarrhoea', 'diarrhea', 'loose motions', 'diarrhoea after eating', 'diarrhoea with cramps'], remedy: 'Nux Vomica', reason: 'Diarrhoea after overeating or rich food, with ineffectual urging.' },
  { keywords: ['diarrhoea', 'diarrhea', 'loose motions', 'painless diarrhoea', 'diarrhoea worse at night'], remedy: 'Pulsatilla Nigricans', reason: 'Changeable, painless diarrhoea, worse at night, after rich food.' },
  { keywords: ['diarrhoea', 'diarrhea', 'bloody diarrhoea', 'dysentery', 'blood in stool'], remedy: 'Mercurius Solubilis', reason: 'Dysentery with blood, mucus and constant urging.' },
  { keywords: ['diarrhoea', 'diarrhea', 'diarrhoea in children', 'teething diarrhoea'], remedy: 'Chamomilla', reason: 'Green, offensive diarrhoea during teething with irritability.' },
  { keywords: ['constipation', 'hard stools', 'constipation with no urge', 'constipation with straining'], remedy: 'Nux Vomica', reason: 'Constipation with frequent ineffectual urging and straining.' },
  { keywords: ['constipation', 'hard stools', 'constipation in children', 'constipation with dry stools'], remedy: 'Bryonia Alba', reason: 'Hard, dry stools with no urge; constipation with dryness.' },
  { keywords: ['constipation', 'hard stools', 'constipation with large stools', 'constipation with fissures'], remedy: 'Graphites', reason: 'Hard, knotty stools with fissures and sticky discharge.' },
  { keywords: ['constipation', 'constipation with piles', 'constipation in old age'], remedy: 'Silicea Terra', reason: 'Constipation with bashful stools that slip back.' },
  { keywords: ['acidity', 'gastric', 'heartburn', 'gas', 'bloating', 'indigestion'], remedy: 'Nux Vomica', reason: 'Acidity and gas from overeating, spicy food and sedentary habits.' },
  { keywords: ['acidity', 'gastric', 'heartburn', 'sour belching', 'sour vomiting'], remedy: 'Natrum Phosphoricum', reason: 'Sour belching and acidity with sour vomiting.' },
  { keywords: ['acidity', 'gastric', 'gas', 'bloating', 'fullness after eating'], remedy: 'Carbo Vegetabilis', reason: 'Bloating and gas with fullness after the smallest meal.' },
  { keywords: ['acidity', 'gastric', 'indigestion', 'vomiting after eating', 'nausea'], remedy: 'Ipecacuanha', reason: 'Persistent nausea with vomiting that does not relieve.' },
  { keywords: ['vomiting', 'nausea', 'vomiting with nausea', 'constant nausea'], remedy: 'Ipecacuanha', reason: 'Constant nausea with vomiting that brings no relief.' },
  { keywords: ['vomiting', 'vomiting after eating', 'vomiting in pregnancy', 'morning sickness'], remedy: 'Nux Vomica', reason: 'Vomiting with nausea, worse in the morning.' },
  { keywords: ['vomiting', 'vomiting of blood', 'haematemesis'], remedy: 'Ipecacuanha', reason: 'Vomiting of bright red blood with nausea.' },
  { keywords: ['stomach pain', 'abdominal cramps', 'colic', 'cramping pain', 'colicky pain'], remedy: 'Colocynthis', reason: 'Severe cramping colic, better doubling up and hard pressure.' },
  { keywords: ['stomach pain', 'abdominal cramps', 'colic', 'bilious colic', 'colic better bending backward'], remedy: 'Dioscorea Villosa', reason: 'Colic better bending backward, with flatulence.' },
  { keywords: ['stomach pain', 'abdominal cramps', 'cramping pain', 'spasmodic pain'], remedy: 'Magnesia Phosphorica', reason: 'Spasmodic cramping pains, better with warmth.' },
  { keywords: ['piles', 'haemorrhoids', 'hemorrhoids', 'bleeding piles', 'painful piles'], remedy: 'Sulphur', reason: 'Bleeding piles with itching and burning.' },
  { keywords: ['piles', 'haemorrhoids', 'hemorrhoids', 'piles with constipation'], remedy: 'Nux Vomica', reason: 'Piles with constipation and ineffectual urging.' },
  // --- Kidney stones / urinary ---
  { keywords: ['kidney stone', 'renal stone', 'kidney pain', 'renal colic', 'stone pain'], remedy: 'Berberis Vulgaris', reason: 'Kidney stone pain radiating down the ureter.' },
  { keywords: ['kidney stone', 'renal stone', 'burning urine', 'painful urination'], remedy: 'Sarsaparilla Officinalis', reason: 'Burning pain at the end of urination, kidney stones.' },
  { keywords: ['kidney stone', 'renal stone', 'urinary stone', 'gravel in urine'], remedy: 'Hydrangea Arborescens', reason: 'Gravel and kidney stones with burning urination.' },
  { keywords: ['kidney stone', 'renal stone', 'kidney pain', 'urine with sediment'], remedy: 'Solidago Virgaurea', reason: 'Kidney pain with scanty, sediment-filled urine.' },
  { keywords: ['urine', 'burning urine', 'burning micturition', 'painful urination'], remedy: 'Cantharis Vesicatoria', reason: 'Burning, cutting pain during urination with constant urging.' },
  { keywords: ['urine', 'frequent urination', 'urgency', 'incontinence'], remedy: 'Causticum', reason: 'Involuntary urination on coughing or sneezing.' },
  { keywords: ['urine', 'frequent urination', 'urine at night', 'nocturia'], remedy: 'Lycopodium Clavatum', reason: 'Frequent night urination with backache and flatulence.' },
  // --- Headache / migraine ---
  { keywords: ['headache', 'migraine', 'throbbing headache', 'headache with nausea'], remedy: 'Belladonna', reason: 'Throbbing headache with flushed face, worse from light and noise.' },
  { keywords: ['headache', 'migraine', 'headache with vomiting', 'sick headache'], remedy: 'Nux Vomica', reason: 'Headache from overeating, alcohol or mental strain.' },
  { keywords: ['headache', 'migraine', 'headache worse on left side', 'headache with eye pain'], remedy: 'Sanguinaria Canadensis', reason: 'Migraine starting over the right eye, rising to the top of the head.' },
  { keywords: ['headache', 'migraine', 'headache with visual disturbance', 'headache before menses'], remedy: 'Natrum Muriaticum', reason: 'Headache with visual disturbance, worse from sun and grief.' },
  { keywords: ['headache', 'headache with dizziness', 'headache with weakness'], remedy: 'Gelsemium Sempervirens', reason: 'Dull headache with heaviness and dizziness.' },
  // --- Skin ---
  { keywords: ['skin', 'eruption', 'eczema', 'itching', 'skin rash'], remedy: 'Sulphur', reason: 'Itching eruptions, worse from warmth and washing.' },
  { keywords: ['skin', 'eruption', 'eczema', 'weeping eczema', 'moist eruption'], remedy: 'Graphites', reason: 'Moist, sticky eruptions with thick crusts.' },
  { keywords: ['skin', 'eruption', 'dry skin', 'scaly skin', 'psoriasis'], remedy: 'Arsenicum Album', reason: 'Dry, scaly eruptions with burning and restlessness.' },
  { keywords: ['skin', 'eruption', 'blisters', 'herpes', 'burning blisters'], remedy: 'Rhus Toxicodendron', reason: 'Blistering eruptions with intense itching, better with warmth.' },
  { keywords: ['skin', 'eruption', 'hives', 'urticaria', 'allergic rash'], remedy: 'Apis Mellifica', reason: 'Hives with stinging, burning and swelling.' },
  { keywords: ['skin', 'boil', 'abscess', 'suppuration', 'pus'], remedy: 'Hepar Sulphuris', reason: 'Painful boils and abscesses, very sensitive to touch.' },
  { keywords: ['skin', 'wound', 'cut', 'injury', 'bruise'], remedy: 'Arnica Montana', reason: 'First remedy for bruises, injuries and shock from trauma.' },
  { keywords: ['skin', 'wound', 'cut', 'punctured wound', 'nail prick'], remedy: 'Ledum Palustre', reason: 'Punctured wounds, better with cold applications.' },
  { keywords: ['skin', 'wart', 'warts', 'corn'], remedy: 'Thuja Occidentalis', reason: 'Warts and fig-like growths on the skin.' },
  // --- Joints ---
  { keywords: ['joint pain', 'arthritis', 'rheumatism', 'rheumatic pain', 'joint swelling'], remedy: 'Rhus Toxicodendron', reason: 'Joint pain worse on first movement, better with continued motion.' },
  { keywords: ['joint pain', 'arthritis', 'rheumatism', 'joint pain worse on movement'], remedy: 'Bryonia Alba', reason: 'Joint pain worse on the least movement, better with rest.' },
  { keywords: ['joint pain', 'arthritis', 'gout', 'gouty pain', 'pain in big toe'], remedy: 'Ledum Palustre', reason: 'Gouty pain starting in the feet, better with cold.' },
  { keywords: ['joint pain', 'arthritis', 'back pain', 'lumbago', 'backache'], remedy: 'Rhus Toxicodendron', reason: 'Back pain and stiffness, worse on rising, better with movement.' },
  { keywords: ['joint pain', 'arthritis', 'sciatica', 'sciatic pain', 'pain down the leg'], remedy: 'Colocynthis', reason: 'Sciatic pain down the leg, better with pressure and warmth.' },
  { keywords: ['joint pain', 'arthritis', 'stiff joints', 'joint stiffness'], remedy: 'Causticum', reason: 'Stiff, contracted joints with weakness and trembling.' },
  // --- Diabetes / blood pressure / asthma ---
  { keywords: ['diabetes', 'sugar', 'high blood sugar', 'diabetic'], remedy: 'Phosphoricum Acidum', reason: 'Diabetes with weakness and frequent urination.' },
  { keywords: ['diabetes', 'sugar', 'high blood sugar', 'excessive thirst', 'frequent urination'], remedy: 'Natrum Muriaticum', reason: 'Diabetes with great thirst and emaciation.' },
  { keywords: ['hypertension', 'high blood pressure', 'high bp', 'blood pressure high'], remedy: 'Rauwolfia Serpentina', reason: 'High blood pressure with restlessness and irritability.' },
  { keywords: ['hypertension', 'high blood pressure', 'high bp', 'headache with high bp'], remedy: 'Glonoinum', reason: 'High blood pressure with throbbing headache and flushing.' },
  { keywords: ['hypertension', 'high blood pressure', 'high bp', 'palpitations'], remedy: 'Crataegus Oxyacantha', reason: 'Heart tonic for high blood pressure with weak, irregular pulse.' },
  { keywords: ['hypertension', 'high blood pressure', 'low blood pressure', 'low bp'], remedy: 'Gelsemium Sempervirens', reason: 'Low blood pressure with dullness and weakness.' },
  { keywords: ['asthma', 'wheezing', 'breathlessness', 'difficulty breathing', 'asthmatic'], remedy: 'Arsenicum Album', reason: 'Asthma worse after midnight, with restlessness and anxiety.' },
  { keywords: ['asthma', 'wheezing', 'breathlessness', 'asthma worse at night'], remedy: 'Sambucus Nigra', reason: 'Nightly asthma with suffocative cough in children.' },
  { keywords: ['asthma', 'wheezing', 'breathlessness', 'asthma with mucus'], remedy: 'Antimonium Tartaricum', reason: 'Asthma with rattling mucus the patient cannot raise.' },
  { keywords: ['asthma', 'wheezing', 'breathlessness', 'asthma with cough'], remedy: 'Ipecacuanha', reason: 'Asthma with constant nausea and rattling cough.' },
  // --- Tonsils / throat ---
  { keywords: ['tonsillitis', 'sore throat', 'throat pain', 'throat inflammation'], remedy: 'Belladonna', reason: 'Acute sore throat with redness, heat and difficulty swallowing.' },
  { keywords: ['tonsillitis', 'sore throat', 'throat pain', 'throat with pus'], remedy: 'Mercurius Solubilis', reason: 'Sore throat with pus, salivation and offensive breath.' },
  { keywords: ['tonsillitis', 'sore throat', 'throat pain', 'throat worse on right side'], remedy: 'Lycopodium Clavatum', reason: 'Sore throat worse on the right side, better with warm drinks.' },
  { keywords: ['tonsillitis', 'sore throat', 'throat pain', 'throat worse on left side'], remedy: 'Lachesis Mutus', reason: 'Sore throat worse on the left side, better with cold drinks.' },
  // --- Anxiety / insomnia ---
  { keywords: ['anxiety', 'nervousness', 'worry', 'fear', 'panic'], remedy: 'Aconitum Napellus', reason: 'Acute anxiety and fear with restlessness and palpitations.' },
  { keywords: ['anxiety', 'nervousness', 'anticipation', 'stage fright', 'exam fear'], remedy: 'Argentum Nitricum', reason: 'Anxiety before an event, with hurried, impulsive behaviour.' },
  { keywords: ['anxiety', 'grief', 'sadness', 'depression', 'weeping'], remedy: 'Ignatia Amara', reason: 'Grief and disappointment with sighing and changeable moods.' },
  { keywords: ['insomnia', 'sleeplessness', 'cannot sleep', 'sleepless', 'wakefulness'], remedy: 'Coffea Cruda', reason: 'Sleeplessness from an overactive mind and excitement.' },
  { keywords: ['insomnia', 'sleeplessness', 'cannot sleep', 'sleepless after grief'], remedy: 'Ignatia Amara', reason: 'Sleeplessness from grief and emotional upset.' },
  { keywords: ['insomnia', 'sleeplessness', 'cannot sleep', 'sleepless with restlessness'], remedy: 'Arsenicum Album', reason: 'Sleeplessness with restlessness and anxiety after midnight.' },
  { keywords: ['insomnia', 'sleeplessness', 'cannot sleep', 'sleepless in children'], remedy: 'Chamomilla', reason: 'Sleepless, irritable children who want to be carried.' },
  // --- Weakness, teething, ear, eye, hair, menses, injuries ---
  { keywords: ['weakness', 'fatigue', 'tiredness', 'exhaustion', 'debility'], remedy: 'China Officinalis', reason: 'Weakness and exhaustion after loss of fluids or illness.' },
  { keywords: ['weakness', 'fatigue', 'anaemia', 'anemia', 'pale'], remedy: 'Ferrum Metallicum', reason: 'Anaemia with pale face and weakness on exertion.' },
  { keywords: ['weakness', 'fatigue', 'weakness after fever', 'slow recovery'], remedy: 'Phosphoricum Acidum', reason: 'Weakness and debility after fever or grief.' },
  { keywords: ['teething', 'teething pain', 'child teething', 'dentition'], remedy: 'Chamomilla', reason: 'Teething with irritability, one cheek red, wants to be carried.' },
  { keywords: ['teething', 'teething pain', 'teething with diarrhoea'], remedy: 'Calcarea Carbonica', reason: 'Slow, difficult teething with sweaty head and late milestones.' },
  { keywords: ['ear pain', 'earache', 'ear infection', 'otitis'], remedy: 'Belladonna', reason: 'Acute earache with throbbing pain and fever.' },
  { keywords: ['ear pain', 'earache', 'ear discharge', 'ear with pus'], remedy: 'Hepar Sulphuris', reason: 'Earache with discharge, sensitive to cold air.' },
  { keywords: ['eye pain', 'eye strain', 'eye irritation', 'conjunctivitis'], remedy: 'Euphrasia Officinalis', reason: 'Eye irritation with watering and burning.' },
  { keywords: ['eye pain', 'eye strain', 'eye fatigue', 'weak eyesight'], remedy: 'Ruta Graveolens', reason: 'Eye strain from close work, with aching and burning.' },
  { keywords: ['dandruff', 'hair fall', 'hair loss', 'baldness'], remedy: 'Thuja Occidentalis', reason: 'Hair loss with dandruff and dry, scaly scalp.' },
  { keywords: ['dandruff', 'hair fall', 'hair loss', 'premature greying'], remedy: 'Lycopodium Clavatum', reason: 'Hair fall with premature greying and digestive weakness.' },
  { keywords: ['menstrual', 'menses', 'periods', 'irregular periods', 'painful periods'], remedy: 'Pulsatilla Nigricans', reason: 'Irregular, delayed menses with changeable moods and weepiness.' },
  { keywords: ['menstrual', 'menses', 'periods', 'painful periods', 'cramps during periods'], remedy: 'Magnesia Phosphorica', reason: 'Cramping menstrual pain, better with warmth and pressure.' },
  { keywords: ['menstrual', 'menses', 'periods', 'heavy periods', 'excessive bleeding during periods'], remedy: 'Sabina', reason: 'Heavy menstrual bleeding with clots and pain.' },
  { keywords: ['injury', 'sprain', 'strain', 'twisted ankle', 'muscle injury'], remedy: 'Arnica Montana', reason: 'Sprains, bruises and shock from injury.' },
  { keywords: ['injury', 'sprain', 'ligament injury', 'tendon injury'], remedy: 'Ruta Graveolens', reason: 'Sprains and ligament injuries, worse with rest, better with movement.' },
  { keywords: ['injury', 'nerve injury', 'injury to fingertips', 'shooting pain after injury'], remedy: 'Hypericum Perforatum', reason: 'Nerve injuries with shooting pain along the nerves.' },
  { keywords: ['injury', 'fracture', 'broken bone', 'bone pain'], remedy: 'Symphytum Officinale', reason: 'Fractures and bone injuries, promotes union.' },
];

/**
 * The doctor's saved table when one exists, else the DRAFT table.
 * A saved EMPTY array is an intentionally emptied table — the check is then
 * OFF (no relationships), NOT the draft. Only `undefined` (never saved)
 * falls back to the draft.
 */
export function algResolveCdsRelationships(db: ALGDb): ALGRemedyRelationship[] {
  const saved = db.settings?.cdsRelationships;
  return saved === undefined ? ALG_CDS_RELATIONSHIPS_DRAFT : saved;
}

/** Same rule as algResolveCdsRelationships: undefined = draft, saved [] = no red-flag checks. */
export function algResolveCdsRedFlags(db: ALGDb): ALGRedFlag[] {
  const saved = db.settings?.cdsRedFlags;
  return saved === undefined ? ALG_CDS_RED_FLAGS_DRAFT : saved;
}
