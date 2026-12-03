-- 0022_i18n_arabic_egyptian_translations.sql
-- Idempotently enables 'ar' in platform_settings.supported_locales and populates
-- Egyptian Arabic translations inside existing JSONB translations columns.

-- 1. Enable 'ar' alongside 'en' in platform_settings
UPDATE bluewave_core.platform_settings
SET supported_locales = ARRAY['en', 'ar']::text[]
WHERE setting_key = 'default'
  AND NOT ('ar' = ANY(supported_locales));

-- 2. Populate Egyptian Arabic copy in public_site_settings.translations
UPDATE bluewave_core.public_site_settings
SET translations = jsonb_set(
  COALESCE(translations, '{}'::jsonb),
  '{ar}',
  jsonb_build_object(
    'brand_name', 'BlueWave Tech',
    'hero_badge', 'تشغيل متكامل للمؤسسات وشحن مدمج',
    'hero_title', 'شغّل كل فروعك، مخازنك، عياداتك، وأسطول التوصيل من مكان واحد.',
    'hero_subtitle', 'BlueWave Tech بتجمعلك إدارة المخزون والكاشير POS والـ ERP والشحن والتوصيل المدمج مع حساب لحظي للاستهلاك وفوترة أوتوماتيك على قد حجم شغلك.',
    'hero_primary_cta_label', 'اطلب مساحتك دلوقتي',
    'hero_secondary_cta_label', 'استكشف المنتجات',
    'shipping_highlight', jsonb_build_object(
      'title', 'محرك الشحن والتوصيل المدمج',
      'subtitle', 'توزيع أوردرات، ربط مع شركات الشحن، تتبع لايف، ومحاسبة شحنات واضحة مدمجة جوا نظامك.',
      'highlights', jsonb_build_array(
        'توزيع أوتوماتيك للمناديب وتوجيه خطوط السير',
        'متابعة لحظية لطلبات التتبع وحالة التوصيل',
        'رصيد شحنات مشمول في باقتك + حساب شفاف لأي زيادة'
      )
    ),
    'about_title', 'مبنية مخصوص لأصحاب البيزنس متعدد الفروع.',
    'about_summary', 'BlueWave Tech بتشغّل شركات التجزئة والمطاعم والعيادات والأندية والعقارات واللوجستيات في المنطقة ببرامج SaaS مرنة ومترابطة.',
    'seo_title', 'BlueWave Tech | منصة SaaS متكاملة للمخزون والبيع والشحن المدمج',
    'seo_description', 'منصة متكاملة لإدارة المخزون ونقاط البيع POS والـ ERP والعيادات والجيم والعقارات مع نظام شحن وتوصيل مدمج.'
  ) || COALESCE(translations->'ar', '{}'::jsonb),
  true
)
WHERE setting_key = 'default';

-- 3. Populate Egyptian Arabic translations for seeded products
WITH prod_ar(code, name, short_description, detailed_description) AS (
  VALUES
    (
      'inventory',
      'إدارة المخزون والمستودعات',
      'متابعة لحظية للمخزون في أكتر من مخزن، تتبع التشغيلات والسيريال، وإعادة طلب تلقائية.',
      'أدر مخازن بدون حدود، أماكن التخزين، استلام الباركود، التحويلات بين الفروع، الجرد الدوري، وأوامر الشراء من الموردين مع تقييم فوري للمخزون.'
    ),
    (
      'pos',
      'نقاط البيع والكاشير (POS)',
      'كاشير سريع يشتغل أوفلاين، إدارة ورديات، ومزامنة فورية مع المخزون.',
      'جهّز كاونترات المحلات والفروع بكاشير سريع يدعم الباركود وتعدد طرق الدفع وفواتير ضريبية والمرتجعات مع خصم فوري من المخزون.'
    ),
    (
      'erp',
      'نظام ERP المؤسسي',
      'مشتريات موحدة، محاسبة ودفتر أستاذ عام، موافقات الفروع، وتقارير مالية شاملة.',
      'اربط المشتريات والموردين والعملاء ومراكز التكلفة وقوائم الدخل لكل الشركات التابعة في نظام محاسبي واحد متعدد العملات.'
    ),
    (
      'shipping_delivery',
      'الشحن والتوصيل المدمج',
      'توزيع أوتوماتيك للشحنات، توجيه المناديب، تتبع لحظي، ومحاسبة واضحة لكل شحنة.',
      'شغّل التوصيل للميل الأخير والربط مع شركات الشحن جوا أوردراتك ومخزونك مباشرة. اطبع البوالص، وزّع على مناديبك، وابعت روابط تتبع لايف لعملائك.'
    ),
    (
      'clinic',
      'إدارة العيادات والمراكز الطبية',
      'حجز المواعيد، الملف الطبي الإلكتروني EMR، ربط مخزن الصيدلية، وفوترة العيادة.',
      'نظّم جداول الدكاترة، ملفات المرضى، خطط العلاج، طلبات التحاليل والأشعة، وفواتير التعاقدات والتأمين الطبي.'
    ),
    (
      'gym',
      'إدارة الجيم والأندية الرياضية',
      'خطط الاشتراكات، تسجيل الدخول بالباركود، جداول المدربين، والتجديد التلقائي.',
      'فعّل اشتراكات الأعضاء المتكررة، حجوزات الحصص، عمولات المدربين، ومبيعات الكاشير جوا مساحة عمل واحدة للجيم.'
    ),
    (
      'property',
      'إدارة الأملاك والمرافق',
      'إدارة عقود الإيجار، أوامر الصيانة، عدادات المرافق، وإصدار فواتير الإيجار أوتوماتيك.',
      'جمّع وحدات المباني، عقود المستأجرين، صيانة المرافق الدورية، وفواتير الإيجار الشهرية مع مطابقة الحسابات.'
    ),
    (
      'real_estate',
      'إدارة التسويق والتطوير العقاري',
      'متابعة الوحدات والعملاء، عمولات الوسطاء، حجوزات الشراء، وجداول الأقساط.',
      'أدر مبيعات المشاريع العقارية، حجز الوحدات، خطط التقسيط المرحلية، وصرف عمولات فريق المبيعات من أول عميل لحد التسليم.'
    )
)
UPDATE bluewave_core.products p
SET translations = jsonb_set(
  COALESCE(p.translations, '{}'::jsonb),
  '{ar}',
  jsonb_build_object(
    'name', pa.name,
    'short_description', pa.short_description,
    'detailed_description', pa.detailed_description
  ) || COALESCE(p.translations->'ar', '{}'::jsonb),
  true
)
FROM prod_ar pa
WHERE p.code = pa.code;

-- 4. Populate Egyptian Arabic translations for seeded plans
WITH plan_ar(code, name, description) AS (
  VALUES
    (
      'starter',
      'Starter — البداية',
      'كل أساسيات المخزون والكاشير POS مع حصة شحن مدمج للفرق والأنشطة الصاعدة بفرع رئيسي.'
    ),
    (
      'growth',
      'Growth — النمو',
      'منظومة كاملة للمخزون والـ POS والـ ERP مع شحن وتوصيل مدمج أوسع للشركات متعددة الفروع.'
    ),
    (
      'enterprise',
      'Enterprise — المؤسسات',
      'تشغيل بدون حدود لأكتر من شركة، خيارات استضافة مخصصة، وسعة شحن عالية الحجم.'
    )
)
UPDATE bluewave_core.plans pl
SET translations = jsonb_set(
  COALESCE(pl.translations, '{}'::jsonb),
  '{ar}',
  jsonb_build_object(
    'name', pla.name,
    'description', pla.description
  ) || COALESCE(pl.translations->'ar', '{}'::jsonb),
  true
)
FROM plan_ar pla
WHERE pl.code = pla.code;

-- 5. Populate Egyptian Arabic translations for seeded public_services
WITH srv_ar(code, title, short_description, detailed_description, deliverables) AS (
  VALUES
    (
      'implementation_onboarding',
      'تأسيس مساحة العمل وترحيل البيانات',
      'نقل منظم للأصناف، أرصدة أول المدة، شجرة الحسابات، وإعدادات الفروع.',
      'مهندسين التنفيذ عندنا بيراجعوا شيتات الإكسيل وملفات الأنظمة القديمة، وينضفوا أكواد الأصناف، ويرفعوا أرصدة المخازن والمحاسبة بدقة قبل التشغيل الفعلي.',
      '["استيراد الأصناف والعملاء من الأنظمة القديمة", "مطابقة أرصدة المخزون الافتتاحية", "إعداد ضرائب الفروع وشكل الفواتير", "قائمة مراجعة ومتابعة لحظية يوم الانطلاق"]'::jsonb
    ),
    (
      'managed_logistics_setup',
      'تجهيز الشحن المدمج وأسطول المناديب',
      'ربط شركات الشحن، جداول تسعير المناطق، تشغيل تطبيق السواقين، وتنبيهات التتبع.',
      'اضبط مناطق التوصيل، قواعد التوزيع والتسليم، طباعة البوالص أوتوماتيك، وإشعارات التتبع اللحظية على مقاس شبكة التوزيع بتاعتك.',
      '["تخطيط مناطق التوصيل ومراكز التوزيع", "اختبار الربط مع API شركات الشحن", "تجهيز دورة عمل المناديب", "ضبط حصص الشحنات وتنبيهات الاستهلاك"]'::jsonb
    ),
    (
      'custom_erp_integrations',
      'ربط مخصص مع الـ ERP والمحاسبة',
      'وصّل بوابات الدفع والمتاجر الإلكترونية وهيئة الضرائب عبر APIs محكومة.',
      'وسّع منظومة BlueWave Tech واربُطها بالأنظمة اللي بتستخدمها حالياً عن طريق webhooks آمنة ومزامنة دورية للمخزون والقيود.',
      '["مزامنة المخزون لحظياً مع المتجر الإلكتروني", "مطابقة بوابات الدفع والحسابات البنكية", "استقبال أحداث Webhooks موقّعة ومؤمنة", "بيئة اختبار API مخصصة قبل الإطلاق"]'::jsonb
    ),
    (
      'dedicated_training',
      'تدريب وتأهيل فرق الفروع',
      'ورش عمل عملية للكاشير وأمناء المخازن ومنسقي الشحن ومديري الحسابات.',
      'سرّع اعتماد الفريق للنظام في كل الفروع والمحافظات بجلسات تدريب لايف أو في مقر شركتك مع أدلة تشغيل واضحة.',
      '["تدريب الكاشير وتقفيل الورديات", "تدريب استلام وجرد المخازن بالباركود", "شرح تفصيلي لمديري المالية والضرائب", "مكتبة فيديوهات وأدلة تشغيل للفريق"]'::jsonb
    )
)
UPDATE bluewave_core.public_services ps
SET translations = jsonb_set(
  COALESCE(ps.translations, '{}'::jsonb),
  '{ar}',
  jsonb_build_object(
    'title', sa.title,
    'short_description', sa.short_description,
    'detailed_description', sa.detailed_description,
    'deliverables', sa.deliverables
  ) || COALESCE(ps.translations->'ar', '{}'::jsonb),
  true
)
FROM srv_ar sa
WHERE ps.code = sa.code;
