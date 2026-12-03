import type { Messages } from '@/i18n/types'

export const arCatalogLookups: Messages['catalog'] = {
  platformModules: {
    dashboard: 'لوحة القيادة التنفيذية',
    registrations: 'طلبات التسجيل',
    tenants: 'الشركات والعملاء',
    products: 'المنتجات',
    plans: 'الباقات والإضافات',
    features: 'كتالوج الميزات',
    subscriptions: 'الاشتراكات',
    invoices: 'الفواتير وإشعارات الخصم',
    payments: 'المدفوعات والمرتجعات',
    usage: 'الشحن وحساب الاستهلاك',
    support: 'تذاكر الدعم الفني',
    inquiries: 'استفسارات الموقع',
    notifications: 'الإشعارات',
    rbac: 'الصلاحيات والفريق',
    settings: 'إعدادات المنصة',
    audit: 'سجلات التدقيق',
    reports: 'التقارير والتحليلات',
  },
  platformScreens: {
    adm_dashboard: 'لوحة القيادة',
    adm_tenants_list: 'الشركات',
    adm_tenant_detail: 'تفاصيل الشركة',
    adm_tenant_subscription: 'اشتراك الشركة',
    adm_tenant_usage: 'استهلاك الشركة',
    adm_tenant_billing: 'فواتير الشركة',
    adm_registrations_list: 'طلبات التسجيل',
    adm_registration_detail: 'تفاصيل الطلب',
    adm_products_list: 'المنتجات',
    adm_product_detail: 'تفاصيل المنتج',
    adm_plans_list: 'الباقات',
    adm_plan_detail: 'تفاصيل الباقة',
    adm_features: 'الميزات',
    adm_addons: 'الإضافات',
    adm_subscriptions_list: 'الاشتراكات',
    adm_subscription_detail: 'تفاصيل الاشتراك',
    adm_invoices_list: 'الفواتير',
    adm_invoice_detail: 'تفاصيل الفاتورة',
    adm_payments_list: 'المدفوعات',
    adm_payment_detail: 'تفاصيل الدفعة',
    adm_usage_overview: 'الاستهلاك والشحن',
    adm_usage_pricing: 'أسعار الاستهلاك',
    adm_usage_transactions: 'دفتر الاستهلاك',
    adm_support_list: 'تذاكر الدعم',
    adm_support_detail: 'تفاصيل التذكرة',
    adm_inquiries: 'الاستفسارات',
    adm_notifications: 'الإشعارات',
    adm_platform_users: 'فريق المنصة',
    adm_roles: 'الأدوار والمصفوفة',
    adm_permissions: 'الصلاحيات والاستثناءات',
    adm_settings: 'الإعدادات',
    adm_audit_logs: 'سجلات التدقيق',
    adm_reports: 'التقارير',
  },
  platformRoles: {
    sys_admin: {
      name: 'مدير النظام العام (System Admin)',
      description:
        'صلاحية كاملة على لوحة التحكم تشمل قبول ورفض الطلبات، الصلاحيات RBAC، الإعدادات، وسجلات التدقيق.',
    },
    app_owner: {
      name: 'مالك التطبيق (App Owner)',
      description:
        'إدارة تجارية وتشغيلية للكتالوج والباقات والشركات والفوترة واعتماد الطلبات بدون تعديل الـ RBAC أو سجلات التدقيق.',
    },
    billing_manager: {
      name: 'مدير الفوترة والمالية',
      description:
        'يدير الاشتراكات، الفواتير المعتمدة، إشعارات الخصم، المدفوعات، المرتجعات، وفوترة الاستهلاك.',
    },
    support_agent: {
      name: 'مسؤول الدعم الفني',
      description:
        'يتابع تذاكر دعم الشركات، الردود ومؤشرات SLA، الملاحظات الداخلية، وفرز استفسارات الموقع.',
    },
    sales_manager: {
      name: 'مدير المبيعات',
      description: 'يراجع العملاء المحتملين، الاستفسارات، الفترات التجريبية، الباقات، وتقارير المبيعات.',
    },
    auditor: {
      name: 'مراقب ومراجع (Auditor)',
      description:
        'عرض للقراءة فقط للامتثال عبر الشركات والفواتير وإعدادات الصلاحيات وسجلات التدقيق.',
    },
  },
  productCategories: {
    'core-operations': 'التشغيل الأساسي',
    'logistics-shipping': 'الشحن واللوجستيات',
    'vertical-solutions': 'قطاعات متخصصة',
  },
  products: {
    inventory: {
      name: 'إدارة المخزون والمستودعات',
      shortDescription:
        'متابعة لحظية للمخزون في أكتر من مخزن، تتبع التشغيلات والسيريال، وإعادة طلب تلقائية.',
      detailedDescription:
        'أدر مخازن بدون حدود، أماكن التخزين، استلام الباركود، التحويلات بين الفروع، الجرد الدوري، وأوامر الشراء من الموردين مع تقييم فوري للمخزون.',
      versionNotes: 'تخطيط موجات التحويل بين المخازن وتجميع الجرد الدوري بالباركود.',
    },
    pos: {
      name: 'نقاط البيع والكاشير (POS)',
      shortDescription:
        'كاشير سريع يشتغل أوفلاين، إدارة ورديات، ومزامنة فورية مع المخزون.',
      detailedDescription:
        'جهّز كاونترات المحلات والفروع بكاشير سريع يدعم الباركود وتعدد طرق الدفع وفواتير ضريبية والمرتجعات مع خصم فوري من المخزون.',
      versionNotes: 'مزامنة طابور الأوفلاين IndexedDB وملخصات الضرائب للدفع المقسم.',
    },
    erp: {
      name: 'نظام ERP المؤسسي',
      shortDescription:
        'مشتريات موحدة، محاسبة ودفتر أستاذ عام، موافقات الفروع، وتقارير مالية شاملة.',
      detailedDescription:
        'اربط المشتريات والموردين والعملاء ومراكز التكلفة وقوائم الدخل لكل الشركات التابعة في نظام محاسبي واحد متعدد العملات.',
      versionNotes: 'ميزان مراجعة متعدد العملات ومسارات اعتماد أوتوماتيكية للمشتريات.',
    },
    shipping_delivery: {
      name: 'الشحن والتوصيل المدمج',
      shortDescription:
        'توزيع أوتوماتيك للشحنات، توجيه المناديب، تتبع لحظي، ومحاسبة واضحة لكل شحنة.',
      detailedDescription:
        'شغّل التوصيل للميل الأخير والربط مع شركات الشحن جوا أوردراتك ومخزونك مباشرة. اطبع البوالص، وزّع على مناديبك، وابعت روابط تتبع لايف لعملائك.',
      versionNotes: 'توجيه أسطول التوصيل، إشعارات webhooks، وباقات الشحن مسبقة الدفع.',
    },
    clinic: {
      name: 'إدارة العيادات والمراكز الطبية',
      shortDescription:
        'حجز المواعيد، الملف الطبي الإلكتروني EMR، ربط مخزن الصيدلية، وفوترة العيادة.',
      detailedDescription:
        'نظّم جداول الدكاترة، ملفات المرضى، خطط العلاج، طلبات التحاليل والأشعة، وفواتير التعاقدات والتأمين الطبي.',
      versionNotes: 'قوالب كشف العيادات الخارجية والخصم التلقائي من صيدلية المركز.',
    },
    gym: {
      name: 'إدارة الجيم والأندية الرياضية',
      shortDescription:
        'خطط الاشتراكات، تسجيل الدخول بالباركود، جداول المدربين، والتجديد التلقائي.',
      detailedDescription:
        'فعّل اشتراكات الأعضاء المتكررة، حجوزات الحصص، عمولات المدربين، ومبيعات الكاشير جوا مساحة عمل واحدة للجيم.',
      versionNotes: 'بوابات الدخول بالـ QR وترقية قوائم انتظار الحصص تلقائياً.',
    },
    property: {
      name: 'إدارة الأملاك والمرافق',
      shortDescription:
        'إدارة عقود الإيجار، أوامر الصيانة، عدادات المرافق، وإصدار فواتير الإيجار أوتوماتيك.',
      detailedDescription:
        'جمّع وحدات المباني، عقود المستأجرين، صيانة المرافق الدورية، وفواتير الإيجار الشهرية مع مطابقة الحسابات.',
      versionNotes: 'نسخة أولية لإدارة دورة حياة العقود وأوامر الصيانة.',
    },
    real_estate: {
      name: 'إدارة التسويق والتطوير العقاري',
      shortDescription:
        'متابعة الوحدات والعملاء، عمولات الوسطاء، حجوزات الشراء، وجداول الأقساط.',
      detailedDescription:
        'أدر مبيعات المشاريع العقارية، حجز الوحدات، خطط التقسيط المرحلية، وصرف عمولات فريق المبيعات من أول عميل لحد التسليم.',
      versionNotes: 'نسخة أولية لمخزون الوحدات وجداول الأقساط المرحلية.',
    },
  },
  productModules: {
    stock_ledger: {
      name: 'دفتر المخزون متعدد المستودعات',
      description: 'أرصدة لحظية، تحويلات بين المخازن، وتتبع أماكن التخزين في كل الفروع.',
    },
    procurement_po: {
      name: 'أوامر الشراء والاستلام',
      description: 'عروض أسعار الموردين، الاستلام الجزئي، وتوزيع تكاليف الشحن والجمارك.',
    },
    batch_serial: {
      name: 'تتبع التشغيلات وتواريخ الصلاحية',
      description: 'تتبع اللوتات، صرف FIFO/FEFO، وتنبيهات انتهاء الصلاحية.',
    },
    cashier_terminal: {
      name: 'شاشة كاشير تشتغل أوفلاين',
      description: 'بيع سريع بالباركود، تعليق الفواتير، الخصومات، وتقفيل الوردية Z-Report.',
    },
    omnibranch_sync: {
      name: 'مزامنة أسعار وضرائب الفروع',
      description: 'قوائم أسعار وقواعد ضرائب مركزية بتتبعت أوتوماتيك لكل نقاط البيع.',
    },
    general_ledger: {
      name: 'دفتر الأستاذ العام وشجرة الحسابات',
      description: 'قيود يومية أوتوماتيكية من المبيعات والمخزون والتحصيلات.',
    },
    ap_ar: {
      name: 'حسابات الموردين والعملاء',
      description: 'فواتير الموردين، أعمار الديون، والمطابقة متعددة العملات.',
    },
    dispatch_console: {
      name: 'غرفة توزيع المناديب وشركات الشحن',
      description: 'توزيع تلقائي للأوردرات على سواقينك أو ربط مباشر مع شركات الشحن.',
    },
    live_tracking: {
      name: 'بوابة التتبع اللحظي للشحنات',
      description: 'روابط تتبع بهوية شركتك وإشعارات فورية بكل حالة توصيل.',
    },
    usage_metering_link: {
      name: 'حساب حصص الشحن المدمج',
      description: 'رصيد شحنات شهري مشمول في الباقة مع متابعة واضحة لأي زيادة.',
    },
    patient_emr: {
      name: 'مواعيد العيادات والملف الطبي EMR',
      description: 'جداول الأطباء، ملاحظات الكشف، وروشتات العلاج.',
    },
    member_billing: {
      name: 'الاشتراكات ودخول الأعضاء',
      description: 'تسجيل حضور بالـ QR وتجديد تلقائي لعضويات الجيم.',
    },
    lease_ledger: {
      name: 'عقود الإيجار وجداول التحصيل',
      description: 'نسب الإشغال، تجديد العقود، وفواتير الإيجار الأوتوماتيكية.',
    },
    installment_plans: {
      name: 'الأقساط وعمولات المبيعات',
      description: 'مقدمات الحجز، جدول الأقساط، وحساب عمولات السماسرة.',
    },
  },
  plans: {
    starter: {
      name: 'Starter — البداية',
      description:
        'كل أساسيات المخزون والكاشير POS مع حصة شحن مدمج للفرق والأنشطة الصاعدة بفرع رئيسي.',
    },
    growth: {
      name: 'Growth — النمو',
      description:
        'منظومة كاملة للمخزون والـ POS والـ ERP مع شحن وتوصيل مدمج أوسع للشركات متعددة الفروع.',
    },
    enterprise: {
      name: 'Enterprise — المؤسسات',
      description:
        'تشغيل بدون حدود لأكتر من شركة، خيارات استضافة مخصصة، وسعة شحن عالية الحجم.',
    },
  },
  features: {
    max_users: { name: 'عدد حسابات الفريق', unit: 'مستخدم' },
    max_branches: { name: 'الفروع والمواقع', unit: 'فرع' },
    max_warehouses: { name: 'المخازن والمستودعات', unit: 'مخزن' },
    'module.inventory': { name: 'منظومة إدارة المخزون', unit: '' },
    'module.pos': { name: 'نقاط البيع والكاشير (POS)', unit: '' },
    'module.erp': { name: 'نظام الـ ERP والمحاسبة', unit: '' },
    'shipping.builtin': { name: 'محرك الشحن والتوصيل المدمج', unit: '' },
    'shipping.monthly_shipments': { name: 'الشحنات الشهرية المشمولة', unit: 'شحنة' },
    'api.access': { name: 'صلاحية REST API وWebhooks', unit: '' },
    custom_domain: { name: 'دومين مخصص لمساحة العمل', unit: '' },
    multi_currency: { name: 'التعامل بأكتر من عملة', unit: '' },
    priority_support: { name: 'دعم فني بأولوية 24/7 (SLA)', unit: '' },
  },
  planAddons: {
    extra_branch: {
      name: 'حزمة فرع إضافي',
      description: 'زوّد مساحة عملك بفرع بيع بالتجزئة أو عيادة إضافية (+1 فرع).',
    },
    extra_shipments_pack: {
      name: 'باقة 1,000 شحنة مدمجة',
      description: 'رصيد مسبق الدفع لـ 1,000 عملية شحن وتوصيل وتتبع مدمجة.',
    },
    dedicated_onboarding: {
      name: 'مهندس تأسيس وترحيل بيانات مخصوص',
      description: 'استيراد الأصناف، إعداد شجرة الحسابات، وتدريب عملي للفريق.',
    },
  },
  businessActivities: {
    retail_wholesale: {
      name: 'تجارة التجزئة والجملة',
      description: 'محلات متعددة الفروع، سوبرماركت، وموزعين جملة.',
    },
    restaurants_cafes: {
      name: 'المطاعم والكافيهات',
      description: 'مطاعم الخدمة السريعة، الكافيهات، والمطابخ السحابية.',
    },
    healthcare_clinics: {
      name: 'الرعاية الصحية والعيادات',
      description: 'العيادات الخارجية، مراكز الأسنان، ومعامل التحاليل.',
    },
    fitness_wellness: {
      name: 'الجيم واللياقة البدنية',
      description: 'النوادي الصحية، الجيمات، واستوديوهات التدريب.',
    },
    real_estate_property: {
      name: 'العقارات وإدارة الأملاك',
      description: 'التأجير التجاري، المحافظ السكنية، وشركات الوساطة العقارية.',
    },
    logistics_delivery: {
      name: 'اللوجستيات والتوصيل السريع',
      description: 'شركات النقل، مراكز التجهيز (Fulfillment)، وفرق التوصيل.',
    },
    manufacturing_distribution: {
      name: 'التصنيع والتوزيع',
      description: 'التجميع الخفيف، تتبع التشغيلات، والتوزيع الإقليمي.',
    },
    ecommerce_omnichannel: {
      name: 'التجارة الإلكترونية والبيع متعدد القنوات',
      description: 'متاجر أونلاين مربوطة لحظياً بمخزون الفروع والمحلات.',
    },
  },
  countries: {
    US: 'الولايات المتحدة',
    SA: 'السعودية',
    AE: 'الإمارات',
    EG: 'مصر',
    GB: 'المملكة المتحدة',
    DE: 'ألمانيا',
    KW: 'الكويت',
    JP: 'اليابان',
    CA: 'كندا',
    FR: 'فرنسا',
    QA: 'قطر',
    BH: 'البحرين',
    OM: 'عُمان',
    JO: 'الأردن',
  },
  currencies: {
    USD: 'دولار أمريكي',
    SAR: 'ريال سعودي',
    AED: 'درهم إماراتي',
    EUR: 'يورو',
    GBP: 'جنيه إسترليني',
    EGP: 'جنيه مصري',
    KWD: 'دينار كويتي',
    JPY: 'ين ياباني',
  },
  usageMetrics: {
    shipment_created: { name: 'الشحنات المنشأة', unit: 'شحنة' },
    order_created: { name: 'الأوردرات المرسلة', unit: 'أوردر' },
    tracking_request: { name: 'طلبات التتبع (API)', unit: 'طلب' },
  },
  usagePreview: {
    shipment_created: {
      title: 'أوامر الشحن المدمجة',
      unit: 'شحنة / شهر',
      summary: 'حصة شحنات شهرية مشمولة في كل باقة مع إمكانية شحن باقات إضافية مسبقة الدفع.',
    },
    tracking_request: {
      title: 'التتبع اللحظي وربط شركات الشحن',
      unit: 'أحداث التتبع',
      summary: 'تحديث لحظي لحالة الشحنة بين مناديب الشركة وشركات الشحن الخارجية.',
    },
    overage_metering: {
      title: 'تنبيهات واضحة قبل أي زيادة',
      unit: 'عند 80% و100%',
      summary: 'تنبيهات أوتوماتيكية عند استهلاك 80% و100% من الحصة مع باقات شحن اختيارية.',
    },
  },
  supportCategories: {
    onboarding: 'التأسيس وتفعيل المساحة',
    billing: 'الفوترة والفواتير',
    technical: 'الدعم الفني والربط البرمجي',
    feature_request: 'اقتراحات وتطوير المنتج',
  },
  supportPriorities: {
    urgent: 'عاجل جداً',
    high: 'عالي',
    normal: 'عادي',
    low: 'منخفض',
  },
  inquiryTypes: {
    general: 'استفسار عام',
    sales: 'المبيعات وتراخيص الشركات',
    product: 'إمكانيات المنتجات',
    pricing: 'الباقات وتسعير المؤسسات',
    demo: 'طلب عرض مباشر (Demo)',
    partnership: 'شراكات القنوات وشركات الشحن',
    technical: 'استفسار فني وربط API',
    custom_development: 'تطوير مخصص وتجهيز خاص',
  },
  paymentProviders: {
    manual_bank_transfer: 'تحويل بنكي / دفع يدوي',
    stripe: 'بوابة Stripe',
  },
  paymentMethods: {
    card: 'بطاقة ائتمان / خصم',
    bank_transfer: 'تحويل بنكي',
    cash: 'كاش',
    wire: 'حوالة بنكية',
    wallet: 'محفظة إلكترونية',
  },
}
