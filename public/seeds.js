// Seed examples, ten per label, Egyptian Arabic.
// These are the starting point only: every correction he makes in the UI becomes
// a training example and outweighs them over time. ChatInsight ships 18 seeds;
// this pipeline seeds more so the first training run means something.

export const SEEDS = [
  // 0 محايد
  { text: 'تمام هبعتلك الملف بعد شوية', label: 0 },
  { text: 'الاجتماع بكرة الساعة عشرة الصبح', label: 0 },
  { text: 'وصلت البيت خلاص', label: 0 },
  { text: 'الفاتورة اتدفعت النهاردة', label: 0 },
  { text: 'الميعاد اتأجل للخميس', label: 0 },
  { text: 'هبعتلك اللينك على الواتس', label: 0 },
  { text: 'الشغل خلص الساعة ستة', label: 0 },
  { text: 'الملف موجود في الفولدر', label: 0 },
  { text: 'عايز اعرف سعر الشحنة', label: 0 },
  { text: 'ابعتلي العنوان بالظبط', label: 0 },

  // 1 مودة/اهتمام
  { text: 'وحشتني والله عامل ايه', label: 1 },
  { text: 'شكرا جدا على تعبك معايا', label: 1 },
  { text: 'خلي بالك من نفسك ومتنساش تاكل', label: 1 },
  { text: 'انت شخص محترم وانا مبسوط بيك', label: 1 },
  { text: 'ربنا يخليك ليا', label: 1 },
  { text: 'فرحان اني عرفتك', label: 1 },
  { text: 'انت وحشني بجد', label: 1 },
  { text: 'شكرا انك سمعتني', label: 1 },
  { text: 'انت اخ عزيز عليا', label: 1 },
  { text: 'كلامك دايما بيفرق معايا', label: 1 },
  { text: 'متشكر جدا على كل حاجة', label: 1 },
  { text: 'شكرا على كلامك الحلو', label: 1 },

  // 2 عتاب/ضيق
  { text: 'انا مستني من امبارح ومفيش رد', label: 2 },
  { text: 'ليه بتتاخر عليا كده دايما', label: 2 },
  { text: 'زعلان منك بجد ومش عايز اتكلم', label: 2 },
  { text: 'انا اللي بتعبير عليا كل مرة', label: 2 },
  { text: 'مش عارف ليه بتتجاهلني', label: 2 },
  { text: 'انت وعدتني ومحصلش', label: 2 },
  { text: 'تعبت من اللف والدوران', label: 2 },
  { text: 'كل مرة نفس الحكاية معاك', label: 2 },
  { text: 'انا مش مبسوط من اللي حصل', label: 2 },
  { text: 'كنت متوقع منك اكتر من كده', label: 2 },

  // 3 اعتذار/مصالحة
  { text: 'انا اسف مكنش قصدي والله', label: 3 },
  { text: 'خلاص متزعلش مني حقك عليا', label: 3 },
  { text: 'انا غلطت واعتذر بجد', label: 3 },
  { text: 'سامحني انا اتهورت', label: 3 },
  { text: 'انا اسف على التأخير', label: 3 },
  { text: 'معلش كان غلط مني', label: 3 },
  { text: 'انا هعوضك على اللي حصل', label: 3 },
  { text: 'خلينا نرجع زي الاول', label: 3 },
  { text: 'انا مقدر اني زعقتك', label: 3 },
  { text: 'حقك عليا ومش هتكرر', label: 3 },

  // 4 هزار
  { text: 'هههههه انت بتهزر صح', label: 4 },
  { text: 'انت مش طبيعي يا عم والله', label: 4 },
  { text: 'لا بجد انت بتضحكني', label: 4 },
  { text: 'انا ميت من الضحك', label: 4 },
  { text: 'شكلك كده هتتهزق', label: 4 },
  { text: 'انت فيلم كوميدي بجد', label: 4 },
  { text: 'ههههه لا ده كتير', label: 4 },
  { text: 'بقى ده كلام حد', label: 4 },
  { text: 'انا بضحك لوحدي اهو', label: 4 },
  { text: 'انت اكيد بتهزر', label: 4 },

  // 5 خلاف/توتر
  { text: 'انت مش محترم وانا مش هكلمك تاني', label: 5 },
  { text: 'كفاية كدب عليا خلاص', label: 5 },
  { text: 'لو عملت كده تاني هتندم', label: 5 },
  { text: 'اسكت مش عايز اسمع منك', label: 5 },
  { text: 'انت بتستفزني على الفاضي', label: 5 },
  { text: 'انا مش هسمحلك تكلمني كده', label: 5 },
  { text: 'خلاص قطعناها', label: 5 },
  { text: 'انت سبب كل المشاكل', label: 5 },
  { text: 'مش عايز اشوفك تاني', label: 5 },
  { text: 'كلامك ده تعدي حدود', label: 5 },
];
