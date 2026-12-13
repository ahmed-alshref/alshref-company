// The roster. Fifty-six people, six departments, each one a job rather than a
// chat window: every entry is an agent bound to one model provider.
//
// provider: local = the small model that runs on the phone, no key needed.
//           router = the dispatcher, local rules.
//           anything else = a provider that needs its key on the server.
//
// This file is synthetic and public: names are made up, no real conversation or
// key is referenced anywhere in it.

export const DEPARTMENTS = [
  { id: 'analysis', name: 'التحليل', note: 'يقرأ المحادثات ويطلع منها المعنى والأرقام' },
  { id: 'writing', name: 'الكتابة والمحتوى', note: 'نصوص وردود ورسائل' },
  { id: 'research', name: 'البحث والمصادر', note: 'قراءة وتلخيص وتحقق' },
  { id: 'quality', name: 'المراجعة والجودة', note: 'تدقيق وتقييم قبل أي خروج' },
  { id: 'ops', name: 'التنسيق والتشغيل', note: 'مهام ومواعيد ومتابعة' },
  { id: 'relations', name: 'العلاقات والدعم', note: 'ردود الناس والمتابعة' },
];

export const EMPLOYEES = [
  // التحليل
  { id: 'analyst', name: 'محلل المشاعر', title: 'يصنّف كل رسالة لواحد من تصنيفات المشروع', dept: 'analysis', provider: 'local', model: 'char-trigram + 32 hidden' },
  { id: 'analyst-2', name: 'حسن', title: 'يقيس نبرة الحوار في المحادثة', dept: 'analysis', provider: 'local', model: 'نفس النموذج المحلي' },
  { id: 'analyst-3', name: 'مريم', title: 'يطلع أكتر ٢٠ كلمة بتتكرر', dept: 'analysis', provider: 'local', model: 'إحصاء محلي' },
  { id: 'analyst-4', name: 'طارق', title: 'يحسب توزيع الرسائل على التصنيفات', dept: 'analysis', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'analyst-5', name: 'نور', title: 'يقارن محادثة بمحادثة ويقول الفرق', dept: 'analysis', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'analyst-6', name: 'عمر', title: 'يقرأ محادثة كاملة ويطلع ملخص', dept: 'analysis', provider: 'groq', model: 'Llama 3.3' },
  { id: 'analyst-7', name: 'سلمى', title: 'يلاحظ تغيّر الأسلوب عبر الشهور', dept: 'analysis', provider: 'mistral', model: 'Mistral Small' },
  { id: 'analyst-8', name: 'كريم', title: 'يستخرج المواقف اللي اتكررت', dept: 'analysis', provider: 'openrouter', model: 'Auto' },
  { id: 'analyst-9', name: 'داليا', title: 'يصنّف الأسئلة ويجمعها', dept: 'analysis', provider: 'cohere', model: 'Command' },
  { id: 'analyst-10', name: 'أنس', title: 'يراجع تصنيف زميله ويقول غلط فين', dept: 'analysis', provider: 'gemini', model: 'Gemini Flash Lite' },

  // الكتابة والمحتوى
  { id: 'writer', name: 'الكاتب', title: 'يكتب الردود والنصوص', dept: 'writing', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'writer-2', name: 'ياسمين', title: 'تعيد صياغة رسالة بأسلوب أهدى', dept: 'writing', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'writer-3', name: 'مصطفى', title: 'يكتب عنوان وقصيرة للفيديو', dept: 'writing', provider: 'groq', model: 'Llama 3.3' },
  { id: 'writer-4', name: 'هدى', title: 'تكتب وصف القناة والسيرة', dept: 'writing', provider: 'mistral', model: 'Mistral Small' },
  { id: 'writer-5', name: 'زياد', title: 'يقترح ردود سريعة للحالات المتكررة', dept: 'writing', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'writer-6', name: 'رنا', title: 'تكتب ملخص أسبوعي بأرقام', dept: 'writing', provider: 'openrouter', model: 'Auto' },
  { id: 'writer-7', name: 'جمال', title: 'يحوّل تقرير لأربع نقاط', dept: 'writing', provider: 'huggingface', model: 'Llama 3.1 8B' },
  { id: 'writer-8', name: 'منى', title: 'تكتب نص عربي فصيح لما نحتاج', dept: 'writing', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'writer-9', name: 'علياء', title: 'تكتب بالعامية زي ما المحادثات بتتكلم', dept: 'writing', provider: 'mistral', model: 'Mistral Small' },
  { id: 'writer-10', name: 'خالد', title: 'يقترح أسماء وأفكار حلقات', dept: 'writing', provider: 'groq', model: 'Llama 3.3' },

  // البحث والمصادر
  { id: 'researcher', name: 'الباحث', title: 'قراءة وتلخيص', dept: 'research', provider: 'groq', model: 'Llama 3.3' },
  { id: 'researcher-2', name: 'إيمان', title: 'تدور على مصدر وتتحقق منه', dept: 'research', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'researcher-3', name: 'رامي', title: 'يقرأ صفحة ويطلع منها الحقائق', dept: 'research', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'researcher-4', name: 'نيرة', title: 'تقارن مصدرين وتقول المختلف', dept: 'research', provider: 'openrouter', model: 'Auto' },
  { id: 'researcher-5', name: 'أمير', title: 'يلخص ورقة أو مقال طويل', dept: 'research', provider: 'huggingface', model: 'Llama 3.1 8B' },
  { id: 'researcher-6', name: 'شيماء', title: 'تتابع موضوع وتجمع التطورات', dept: 'research', provider: 'groq', model: 'Llama 3.3' },
  { id: 'researcher-7', name: 'فاطمة', title: 'تجيب أسعار ومقارنات بمصادرها', dept: 'research', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'researcher-8', name: 'باسم', title: 'يفصل الرأي من الخبر', dept: 'research', provider: 'mistral', model: 'Mistral Small' },
  { id: 'researcher-9', name: 'سارة', title: 'تكتب إحالات لكل رقم', dept: 'research', provider: 'cohere', model: 'Command' },

  // المراجعة والجودة
  { id: 'reviewer', name: 'المراجع', title: 'مراجعة وتدقيق', dept: 'quality', provider: 'openrouter', model: 'Auto' },
  { id: 'reviewer-2', name: 'مروان', title: 'يدقق النص قبل النشر', dept: 'quality', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'reviewer-3', name: 'ليلى', title: 'تشوف لو الرد ممكن يضايق حد', dept: 'quality', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'reviewer-4', name: 'حازم', title: 'يقيس دقة التصنيف على عينة', dept: 'quality', provider: 'local', model: 'إحصاء محلي' },
  { id: 'reviewer-5', name: 'نادية', title: 'تراجع الأرقام في أي تقرير', dept: 'quality', provider: 'mistral', model: 'Mistral Small' },
  { id: 'reviewer-6', name: 'سيف', title: 'يمنع أي كلام مش متأكد منه', dept: 'quality', provider: 'groq', model: 'Llama 3.3' },
  { id: 'reviewer-7', name: 'هالة', title: 'تراجع الاتساق بين التقارير', dept: 'quality', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'reviewer-8', name: 'أيمن', title: 'يختبر النموذج على رسائل جديدة', dept: 'quality', provider: 'local', model: 'نفس النموذج المحلي' },
  { id: 'reviewer-9', name: 'ناهد', title: 'تكتب تقرير الأخطاء', dept: 'quality', provider: 'cohere', model: 'Command' },

  // التنسيق والتشغيل
  { id: 'chief', name: 'مدير المكتب', title: 'يوزّع الشغل على باقي الموظفين', dept: 'ops', provider: 'router', model: 'قواعد محلية' },
  { id: 'planner', name: 'المنظّم', title: 'ترتيب مهام ومتابعة', dept: 'ops', provider: 'mistral', model: 'Mistral Small' },
  { id: 'ops-2', name: 'محمود', title: 'يرتّب أولويات اليوم', dept: 'ops', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'ops-3', name: 'سلمى-٢', title: 'تتابع المهام المتأخرة', dept: 'ops', provider: 'local', model: 'قواعد محلية' },
  { id: 'ops-4', name: 'عبدالله', title: 'يجهّز جدول أسبوع', dept: 'ops', provider: 'mistral', model: 'Mistral Small' },
  { id: 'ops-5', name: 'رحمة', title: 'تسجّل قرارات الاجتماع', dept: 'ops', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'ops-6', name: 'وليد', title: 'يحوّل قرار لخطوات قابلة للتنفيذ', dept: 'ops', provider: 'groq', model: 'Llama 3.3' },
  { id: 'ops-7', name: 'بسمة', title: 'تنبّه على أي حاجة واقفة', dept: 'ops', provider: 'local', model: 'قواعد محلية' },
  { id: 'ops-8', name: 'شريف', title: 'يجمع تقارير الفريق في ورقة', dept: 'ops', provider: 'openrouter', model: 'Auto' },

  // العلاقات والدعم
  { id: 'relations', name: 'مسؤول الناس', title: 'يرد على الناس بأسلوب مناسب', dept: 'relations', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'relations-2', name: 'آية', title: 'ترد على الأسئلة المتكررة', dept: 'relations', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'relations-3', name: 'يوسف', title: 'يصنّف رسائل الناس بالسرعة', dept: 'relations', provider: 'local', model: 'نفس النموذج المحلي' },
  { id: 'relations-4', name: 'ملك', title: 'تلخّص اللي الناس بتشتكي منه', dept: 'relations', provider: 'groq', model: 'Llama 3.3' },
  { id: 'relations-5', name: 'أحمد', title: 'يكتب رد مهذّب على رسالة زعل', dept: 'relations', provider: 'gemini', model: 'Gemini Flash Lite' },
  { id: 'relations-6', name: 'جميلة', title: 'تتابع اللي مردّش عليه', dept: 'relations', provider: 'mistral', model: 'Mistral Small' },
  { id: 'relations-7', name: 'إسلام', title: 'يجمع الأسئلة الجديدة كل أسبوع', dept: 'relations', provider: 'huggingface', model: 'Llama 3.1 8B' },
  { id: 'relations-8', name: 'نهى', title: 'تقترح ردود للمواقف الحساسة', dept: 'relations', provider: 'openrouter', model: 'Auto' },
  { id: 'relations-9', name: 'عمرو', title: 'يراجع نبرة الردود قبل الإرسال', dept: 'relations', provider: 'cohere', model: 'Command' },
];

export const rosterWithStatus = (isReady) =>
  EMPLOYEES.map((e) => ({
    ...e,
    ready: e.provider === 'local' || e.provider === 'router' ? true : Boolean(isReady(e.provider)),
  }));
