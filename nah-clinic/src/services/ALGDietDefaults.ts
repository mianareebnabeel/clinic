import type { ALGBilingual, ALGDietMeal, ALGDietTemplate } from '../types/ALGTypes';

const b = (en: string, ur: string): ALGBilingual => ({ en, ur });
let n = 0;
const meal = (en: string, ur: string, time: string, items: ALGBilingual[]): ALGDietMeal => ({ id: `dm_seed_${++n}`, name: b(en, ur), time, items });
const NOW = '2026-01-01T00:00:00.000Z';
const tpl = (id: string, category: string, title: ALGBilingual, meals: ALGDietMeal[], dos: ALGBilingual[], donts: ALGBilingual[], notes = b('', '')): ALGDietTemplate =>
  ({ id, category, title, meals, dos, donts, notes, builtin: true, createdAt: NOW, updatedAt: NOW });

const WALK = b('Walk for 30 minutes every day', 'روزانہ 30 منٹ پیدل چلیں');
const WATER = b('Drink plenty of water', 'پانی خوب پیئیں');

/** Starter templates. The doctor can edit, duplicate or delete any of them. */
export function algDefaultDietTemplates(): ALGDietTemplate[] {
  return [
    tpl('dt_diabetes', 'Diabetes', b('Diet plan for diabetes', 'ذیابیطس کے لیے خوراک کا منصوبہ'), [
      meal('Breakfast', 'ناشتہ', '8:00 AM', [b('1 whole-wheat chapati with 1 egg or vegetables', 'گندم کے آٹے کی ایک چپاتی، انڈے یا سبزی کے ساتھ'), b('Tea or green tea without sugar', 'بغیر چینی کی چائے یا سبز چائے')]),
      meal('Mid-morning', 'صبح کا درمیانی وقت', '11:00 AM', [b('1 small apple or guava', 'ایک چھوٹا سیب یا امرود')]),
      meal('Lunch', 'دوپہر کا کھانا', '1:30 PM', [b('1–2 chapatis with vegetables or dal', 'ایک سے دو چپاتی، سبزی یا دال کے ساتھ'), b('Salad and 1 small bowl of plain yogurt', 'سلاد اور ایک چھوٹی کٹوری سادہ دہی')]),
      meal('Evening snack', 'شام کا ناشتہ', '5:00 PM', [b('Roasted chana or a handful of nuts', 'بھنے ہوئے چنے یا مٹھی بھر خشک میوہ جات')]),
      meal('Dinner', 'رات کا کھانا', '8:00 PM', [b('1 chapati with vegetables or grilled chicken or fish', 'ایک چپاتی، سبزی یا گرل چکن یا مچھلی کے ساتھ')]),
    ], [WALK, WATER, b('Eat at fixed times every day', 'روزانہ مقررہ اوقات پر کھانا کھائیں')],
    [b('Avoid sugar, sweets, soft drinks and packaged juices', 'چینی، مٹھائی، سافٹ ڈرنکس اور ڈبے کے جوس سے پرہیز کریں'), b('Do not eat large amounts of white rice or white bread', 'سفید چاول اور ڈبل روٹی زیادہ مقدار میں نہ کھائیں'), b('Avoid fried and oily food', 'تلی ہوئی اور چکنائی والی چیزوں سے پرہیز کریں')]),

    tpl('dt_bp', 'High blood pressure', b('Diet plan for high blood pressure', 'ہائی بلڈ پریشر کے لیے خوراک کا منصوبہ'), [
      meal('Breakfast', 'ناشتہ', '8:00 AM', [b('Oats porridge, or 1 chapati with 1 boiled egg', 'دلیہ، یا ایک چپاتی ایک ابلے ہوئے انڈے کے ساتھ'), b('Tea with little or no sugar', 'کم چینی یا بغیر چینی کی چائے')]),
      meal('Mid-morning', 'صبح کا درمیانی وقت', '11:00 AM', [b('1 banana or any seasonal fruit', 'ایک کیلا یا موسمی پھل')]),
      meal('Lunch', 'دوپہر کا کھانا', '1:30 PM', [b('1–2 chapatis with vegetables and dal, cooked with little salt', 'ایک سے دو چپاتی، کم نمک میں پکی سبزی اور دال کے ساتھ'), b('Fresh salad', 'تازہ سلاد')]),
      meal('Evening snack', 'شام کا ناشتہ', '5:00 PM', [b('A fruit or unsalted nuts', 'ایک پھل یا بغیر نمک کے خشک میوہ جات')]),
      meal('Dinner', 'رات کا کھانا', '8:00 PM', [b('Light meal: vegetables with grilled fish or chicken', 'ہلکا کھانا: سبزی کے ساتھ گرل مچھلی یا چکن')]),
    ], [WALK, WATER, b('Check blood pressure regularly', 'بلڈ پریشر باقاعدگی سے چیک کرائیں')],
    [b('Do not add extra salt at the table; avoid pickles, chips and salted snacks', 'میز پر اوپر سے نمک نہ ڈالیں؛ اچار، چپس اور نمکین چیزوں سے پرہیز کریں'), b('Avoid fast food and canned food', 'فاسٹ فوڈ اور ڈبہ بند کھانوں سے پرہیز کریں')]),

    tpl('dt_gastric', 'Gastric / acidity', b('Diet plan for gastric problems and acidity', 'معدے کی تکلیف اور تیزابیت کے لیے خوراک کا منصوبہ'), [
      meal('Breakfast', 'ناشتہ', '8:00 AM', [b('1 chapati or 2 slices of toast with 1 boiled egg', 'ایک چپاتی یا ٹوسٹ کے دو ٹکڑے، ایک ابلے ہوئے انڈے کے ساتھ')]),
      meal('Mid-morning', 'صبح کا درمیانی وقت', '11:00 AM', [b('1 banana or a glass of milk', 'ایک کیلا یا ایک گلاس دودھ')]),
      meal('Lunch', 'دوپہر کا کھانا', '1:30 PM', [b('Rice or chapati with boiled vegetables and mild dal', 'چاول یا چپاتی، ابلی ہوئی سبزی اور ہلکی دال کے ساتھ')]),
      meal('Evening snack', 'شام کا ناشتہ', '5:00 PM', [b('Plain biscuits or a small bowl of yogurt', 'سادہ بسکٹ یا ایک چھوٹی کٹوری دہی')]),
      meal('Dinner', 'رات کا کھانا', '7:30 PM', [b('Light khichri or soup', 'ہلکی کھچڑی یا سوپ')]),
    ], [b('Eat small meals 4–5 times a day', 'دن میں چار پانچ بار تھوڑا تھوڑا کھانا کھائیں'), b('Finish dinner 2–3 hours before sleep', 'سونے سے دو تین گھنٹے پہلے رات کا کھانا کھا لیں'), WATER],
    [b('Avoid spicy, oily and fried food', 'تیز مرچ مصالحے والی، چکنی اور تلی ہوئی چیزوں سے پرہیز کریں'), b('Do not drink tea or coffee on an empty stomach', 'خالی پیٹ چائے یا کافی نہ پیئیں'), b('Avoid fizzy drinks; do not lie down right after eating', 'گیس والے مشروبات سے پرہیز کریں؛ کھانے کے فوراً بعد نہ لیٹیں')]),

    tpl('dt_weight', 'Weight loss', b('Diet plan for weight loss', 'وزن کم کرنے کے لیے خوراک کا منصوبہ'), [
      meal('Breakfast', 'ناشتہ', '8:00 AM', [b('1 chapati with egg whites or vegetables', 'ایک چپاتی، انڈے کی سفیدی یا سبزی کے ساتھ'), b('Green tea without sugar', 'بغیر چینی کی سبز چائے')]),
      meal('Mid-morning', 'صبح کا درمیانی وقت', '11:00 AM', [b('1 fruit (apple, guava or orange)', 'ایک پھل (سیب، امرود یا مالٹا)')]),
      meal('Lunch', 'دوپہر کا کھانا', '1:30 PM', [b('Large salad with 1 chapati and dal or grilled chicken', 'بڑی پلیٹ سلاد، ایک چپاتی اور دال یا گرل چکن')]),
      meal('Evening snack', 'شام کا ناشتہ', '5:00 PM', [b('Cucumber, carrot or roasted chana', 'کھیرا، گاجر یا بھنے ہوئے چنے')]),
      meal('Dinner', 'رات کا کھانا', '7:30 PM', [b('Vegetable soup or light salad with grilled chicken or fish', 'سبزی کا سوپ یا ہلکا سلاد، گرل چکن یا مچھلی کے ساتھ')]),
    ], [b('Walk for 45 minutes every day', 'روزانہ 45 منٹ پیدل چلیں'), b('Drink 8–10 glasses of water', 'روزانہ آٹھ سے دس گلاس پانی پیئیں')],
    [b('Avoid sugar, sweets and soft drinks', 'چینی، مٹھائی اور سافٹ ڈرنکس سے پرہیز کریں'), b('Avoid fried food and late-night eating', 'تلی ہوئی چیزوں اور رات گئے کھانے سے پرہیز کریں')]),

    tpl('dt_general', 'General', b('Healthy diet plan', 'صحت بخش خوراک کا منصوبہ'), [
      meal('Breakfast', 'ناشتہ', '8:00 AM', [b('Chapati or paratha (little oil) with egg or yogurt', 'چپاتی یا کم گھی کا پراٹھا، انڈے یا دہی کے ساتھ'), b('Tea or milk', 'چائے یا دودھ')]),
      meal('Mid-morning', 'صبح کا درمیانی وقت', '11:00 AM', [b('Seasonal fruit', 'موسمی پھل')]),
      meal('Lunch', 'دوپہر کا کھانا', '1:30 PM', [b('Chapati or rice with vegetables, dal or meat', 'چپاتی یا چاول، سبزی، دال یا گوشت کے ساتھ'), b('Salad', 'سلاد')]),
      meal('Evening snack', 'شام کا ناشتہ', '5:00 PM', [b('Nuts, roasted chana or fruit', 'خشک میوہ جات، بھنے ہوئے چنے یا پھل')]),
      meal('Dinner', 'رات کا کھانا', '8:00 PM', [b('Light meal with vegetables and protein', 'سبزی اور پروٹین کے ساتھ ہلکا کھانا')]),
    ], [WATER, b('Sleep 7–8 hours every night', 'روزانہ سات سے آٹھ گھنٹے نیند لیں'), WALK],
    [b('Avoid too much sugar, oil and fast food', 'زیادہ چینی، تیل اور فاسٹ فوڈ سے پرہیز کریں')]),
  ];
}
