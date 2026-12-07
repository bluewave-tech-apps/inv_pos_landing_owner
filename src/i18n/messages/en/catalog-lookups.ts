export const enCatalogLookups = {
  platformModules: {
    dashboard: 'Executive Dashboard',
    registrations: 'Workspace Registrations',
    tenants: 'Tenants',
    products: 'Products',
    plans: 'Plans & Add-ons',
    features: 'Features Catalog',
    subscriptions: 'Subscriptions',
    invoices: 'Invoices & Credit Notes',
    payments: 'Payments & Refunds',
    usage: 'Shipping & Usage Metering',
    support: 'Support Tickets',
    inquiries: 'Public Inquiries',
    notifications: 'Notifications',
    rbac: 'RBAC & Staff',
    settings: 'Platform Settings',
    audit: 'Audit Logs',
    reports: 'Analytics & Reports',
  },
  platformScreens: {
    adm_dashboard: 'Dashboard',
    adm_tenants_list: 'Tenants',
    adm_tenant_detail: 'Tenant Detail',
    adm_tenant_subscription: 'Tenant Subscription',
    adm_tenant_usage: 'Tenant Usage',
    adm_tenant_billing: 'Tenant Billing',
    adm_registrations_list: 'Registrations',
    adm_registration_detail: 'Registration Detail',
    adm_products_list: 'Products',
    adm_product_detail: 'Product Detail',
    adm_plans_list: 'Plans',
    adm_plan_detail: 'Plan Detail',
    adm_features: 'Features',
    adm_addons: 'Add-ons',
    adm_subscriptions_list: 'Subscriptions',
    adm_subscription_detail: 'Subscription Detail',
    adm_invoices_list: 'Invoices',
    adm_invoice_detail: 'Invoice Detail',
    adm_payments_list: 'Payments',
    adm_payment_detail: 'Payment Detail',
    adm_usage_overview: 'Usage & Shipping',
    adm_usage_pricing: 'Usage Pricing',
    adm_usage_transactions: 'Usage Ledger',
    adm_support_list: 'Support Tickets',
    adm_support_detail: 'Ticket Detail',
    adm_inquiries: 'Public Inquiries',
    adm_notifications: 'Notifications',
    adm_platform_users: 'Platform Staff',
    adm_roles: 'Roles & Matrix',
    adm_permissions: 'Permissions & Overrides',
    adm_settings: 'Settings',
    adm_audit_logs: 'Audit Logs',
    adm_reports: 'Reports',
  },
  platformRoles: {
    sys_admin: {
      name: 'System Administrator',
      description:
        'Full control-plane authority including registration approval/rejection, RBAC, settings, and audit logs.',
    },
    app_owner: {
      name: 'Application Owner',
      description:
        'Commercial and product leadership across catalog, plans, tenants, billing, and registration approvals without audit/RBAC mutation.',
    },
    billing_manager: {
      name: 'Billing Manager',
      description:
        'Manages subscriptions, finalized invoices, credit notes, payments, refunds, and metered usage billing.',
    },
    support_agent: {
      name: 'Support Agent',
      description:
        'Handles tenant support tickets, SLA responses, internal notes, and public inquiry triage.',
    },
    sales_manager: {
      name: 'Sales Manager',
      description: 'Reviews prospects, public inquiries, trials, plans, and sales reporting.',
    },
    auditor: {
      name: 'Auditor',
      description:
        'Read-only compliance visibility across tenants, billing, RBAC configuration, settings, and immutable audit logs.',
    },
  },
  productCategories: {
    'core-operations': 'Core Operations',
    'logistics-shipping': 'Shipping & Logistics',
    'vertical-solutions': 'Industry Verticals',
  },
  products: {
    inventory: {
      name: 'Inventory Management',
      shortDescription:
        'Real-time multi-warehouse stock control, batch/serial tracking, and automated replenishment.',
      detailedDescription:
        'Manage unlimited warehouses, bin locations, barcode receiving, stock transfers, cycle counts, and supplier purchase orders with instant valuation visibility.',
      versionNotes: 'Multi-warehouse transfer wave planning and barcode cycle-count batching.',
    },
    pos: {
      name: 'Point of Sale (POS)',
      shortDescription:
        'High-speed omnichannel checkout with offline resilience, shifts, and instant stock sync.',
      detailedDescription:
        'Equip retail counters and pop-up branches with keyboard-first cashier terminals, split payments, tax-compliant receipts, returns, and real-time inventory deduction.',
      versionNotes: 'Offline IndexedDB queue sync and split tender tax summaries.',
    },
    erp: {
      name: 'Enterprise ERP',
      shortDescription:
        'Unified procurement, general ledger accounting, multi-branch approvals, and financial reporting.',
      detailedDescription:
        'Connect purchasing, payables, receivables, cost centers, and executive P&L reporting across every subsidiary in one governed multi-currency system.',
      versionNotes: 'Multi-currency trial balance and automated procurement approval routing.',
    },
    shipping_delivery: {
      name: 'Built-In Shipping & Delivery',
      shortDescription:
        'Native dispatch orchestration, driver routing, live tracking, and metered shipment billing.',
      detailedDescription:
        'Embed last-mile delivery and multi-carrier shipping directly inside your orders and inventory workflows. Generate labels, dispatch company fleets, expose live tracking portals, and track included + overage shipments transparently.',
      versionNotes: 'Built-in fleet routing, tracking webhooks, and prepaid shipment packs.',
    },
    clinic: {
      name: 'Clinic Management',
      shortDescription:
        'Patient scheduling, EMR workflows, pharmacy stock linkage, and clinic billing.',
      detailedDescription:
        'Streamline multi-practitioner appointment calendars, patient intake records, treatment plans, lab orders, and insurance-ready invoicing.',
      versionNotes: 'Integrated outpatient EMR templates and pharmacy stock deduction.',
    },
    gym: {
      name: 'Gym & Fitness Management',
      shortDescription:
        'Membership plans, access control check-ins, trainer schedules, and recurring renewals.',
      detailedDescription:
        'Automate recurring member subscriptions, class capacity bookings, trainer commissions, and front-desk retail POS inside one fitness workspace.',
      versionNotes: 'QR gate check-ins and class waitlist auto-promotion.',
    },
    property: {
      name: 'Property Management',
      shortDescription:
        'Lease lifecycle, maintenance work orders, utility metering, and automated rent invoicing.',
      detailedDescription:
        'Centralize multi-building units, tenant contracts, scheduled maintenance SLAs, and automated rent billing with full ledger reconciliation.',
      versionNotes: 'Early preview of lease lifecycle and maintenance work orders.',
    },
    real_estate: {
      name: 'Real Estate Management',
      shortDescription:
        'Listing pipelines, commission splits, reservation deposits, and developer installment plans.',
      detailedDescription:
        'Manage brokerage sales pipelines, unit reservations, installment schedules, and agent commission payouts from lead to handover.',
      versionNotes: 'Early preview of unit inventory and milestone installment plans.',
    },
  },
  productModules: {
    stock_ledger: {
      name: 'Multi-Warehouse Stock Ledger',
      description: 'Real-time quantities, transfers, and bin tracking across branches.',
    },
    procurement_po: {
      name: 'Purchase Orders & Receiving',
      description: 'Vendor RFQs, partial receiving, and landed cost allocation.',
    },
    batch_serial: {
      name: 'Batch & Expiry Control',
      description: 'Lot traceability, FIFO/FEFO picking, and expiry alerts.',
    },
    cashier_terminal: {
      name: 'Offline-Ready POS Terminal',
      description: 'Fast barcode checkout, holds, discounts, and shift Z-reports.',
    },
    omnibranch_sync: {
      name: 'Branch Price & Tax Sync',
      description: 'Centralized price lists and tax rules pushed to all registers.',
    },
    general_ledger: {
      name: 'General Ledger & Chart of Accounts',
      description: 'Automated journal entries from sales, stock, and payouts.',
    },
    ap_ar: {
      name: 'Payables & Receivables',
      description: 'Vendor bills, aging reports, and multi-currency reconciliation.',
    },
    dispatch_console: {
      name: 'Fleet & Carrier Dispatch',
      description: 'Auto-assign orders to internal drivers or external courier APIs.',
    },
    live_tracking: {
      name: 'Real-Time Tracking Portal',
      description: 'Branded shipment tracking links and milestone webhooks.',
    },
    usage_metering_link: {
      name: 'Metered Shipment Allowances',
      description: 'Included monthly shipments plus transparent overage tracking.',
    },
    patient_emr: {
      name: 'Patient Scheduling & EMR',
      description: 'Doctor calendars, visit notes, and prescription templates.',
    },
    member_billing: {
      name: 'Memberships & Check-Ins',
      description: 'QR access check-ins and recurring membership renewals.',
    },
    lease_ledger: {
      name: 'Leases & Rent Schedules',
      description: 'Unit occupancy, contract renewals, and automated rent invoices.',
    },
    installment_plans: {
      name: 'Installments & Commissions',
      description: 'Booking deposits, milestone schedules, and broker payouts.',
    },
  },
  plans: {
    starter: {
      name: 'Starter',
      description:
        'Essential Inventory, POS, and built-in shipping allowances for growing single-hub teams.',
    },
    growth: {
      name: 'Growth',
      description:
        'Full Inventory, POS, ERP, and scaled Built-In Shipping & Delivery for multi-branch operators.',
    },
    enterprise: {
      name: 'Enterprise',
      description:
        'Unlimited multi-entity operations, dedicated deployment options, and high-volume shipping metering.',
    },
  },
  features: {
    max_users: { name: 'Team Seats', unit: 'users' },
    max_branches: { name: 'Branches & Locations', unit: 'branches' },
    max_warehouses: { name: 'Warehouses', unit: 'warehouses' },
    'module.inventory': { name: 'Inventory Management Suite', unit: '' },
    'module.pos': { name: 'Point of Sale (POS)', unit: '' },
    'module.erp': { name: 'Enterprise ERP & Accounting', unit: '' },
    'shipping.builtin': { name: 'Built-In Shipping & Delivery Engine', unit: '' },
    'shipping.monthly_shipments': { name: 'Included Monthly Shipments', unit: 'shipments' },
    'api.access': { name: 'REST & Webhook API Access', unit: '' },
    custom_domain: { name: 'Custom Workspace Domain', unit: '' },
    multi_currency: { name: 'Multi-Currency Operations', unit: '' },
    priority_support: { name: '24/7 Priority SLA Support', unit: '' },
  },
  planAddons: {
    extra_branch: {
      name: 'Additional Branch Pack',
      description: 'Expand workspace capacity with +1 physical retail store or clinic branch.',
    },
    extra_shipments_pack: {
      name: '1,000 Built-In Shipments Pack',
      description: 'Prepaid bundle of 1,000 built-in shipping & tracking dispatches.',
    },
    dedicated_onboarding: {
      name: 'Dedicated Migration Engineer',
      description: 'Hands-on catalog import, chart-of-accounts setup, and staff training.',
    },
  },
  businessActivities: {
    retail_wholesale: {
      name: 'Retail & Wholesale',
      description: 'Multi-branch retail stores, supermarkets, and wholesale distributors.',
    },
    restaurants_cafes: {
      name: 'Restaurants & Cafes',
      description: 'Quick-service dining, cafes, and cloud kitchens.',
    },
    healthcare_clinics: {
      name: 'Healthcare & Clinics',
      description: 'Outpatient clinics, dental centers, and diagnostic labs.',
    },
    fitness_wellness: {
      name: 'Fitness & Wellness',
      description: 'Gyms, health clubs, and member training studios.',
    },
    real_estate_property: {
      name: 'Real Estate & Property',
      description: 'Commercial leasing, residential portfolios, and brokerage agencies.',
    },
    logistics_delivery: {
      name: 'Logistics & Last-Mile Delivery',
      description: 'Fleet operators, fulfillment hubs, and courier dispatch teams.',
    },
    manufacturing_distribution: {
      name: 'Manufacturing & Distribution',
      description: 'Light assembly, batch tracking, and regional distribution.',
    },
    ecommerce_omnichannel: {
      name: 'E-Commerce & Omnichannel',
      description: 'Direct-to-consumer storefronts synchronized with physical inventory.',
    },
  },
  countries: {
    US: 'United States',
    SA: 'Saudi Arabia',
    AE: 'United Arab Emirates',
    EG: 'Egypt',
    GB: 'United Kingdom',
    DE: 'Germany',
    KW: 'Kuwait',
    JP: 'Japan',
    CA: 'Canada',
    FR: 'France',
    QA: 'Qatar',
    BH: 'Bahrain',
    OM: 'Oman',
    JO: 'Jordan',
  },
  currencies: {
    USD: 'US Dollar',
    SAR: 'Saudi Riyal',
    AED: 'UAE Dirham',
    EUR: 'Euro',
    GBP: 'British Pound',
    EGP: 'Egyptian Pound',
    KWD: 'Kuwaiti Dinar',
    JPY: 'Japanese Yen',
  },
  usageMetrics: {
    shipment_created: { name: 'Shipments Created', unit: 'shipments' },
    order_created: { name: 'Orders Dispatched', unit: 'orders' },
    tracking_request: { name: 'Tracking API Calls', unit: 'requests' },
  },
  usagePreview: {
    shipment_created: {
      title: 'Built-In Shipment Dispatches',
      unit: 'shipments / month',
      summary: 'Included monthly shipment allowance per plan tier with prepaid top-up packs.',
    },
    tracking_request: {
      title: 'Live Tracking & Carrier Webhooks',
      unit: 'tracking events',
      summary: 'Real-time status synchronization across fleet drivers and external carriers.',
    },
    overage_metering: {
      title: 'Transparent Allowance Alerts',
      unit: '80% & 100% thresholds',
      summary:
        'Automated alerts at 80% and 100% consumption with optional prepaid shipment bundles.',
    },
  },
  supportCategories: {
    onboarding: 'Onboarding & Provisioning',
    billing: 'Billing & Invoices',
    technical: 'Technical & Integrations',
    feature_request: 'Product Feedback',
  },
  supportPriorities: {
    urgent: 'Urgent',
    high: 'High',
    normal: 'Normal',
    low: 'Low',
  },
  inquiryTypes: {
    general: 'General Question',
    sales: 'Sales & Enterprise Licensing',
    product: 'Product Capabilities',
    pricing: 'Plans & Enterprise Pricing',
    demo: 'Live Product Demo',
    partnership: 'Channel & Carrier Partnership',
    technical: 'Technical & API Integration',
    custom_development: 'Custom Development & Rollout',
  },
  paymentProviders: {
    manual_bank_transfer: 'Manual / Bank Transfer',
    stripe: 'Stripe Payments',
  },
  paymentMethods: {
    card: 'Credit / Debit Card',
    bank_transfer: 'Bank Transfer',
    cash: 'Cash',
    wire: 'Wire Transfer',
    wallet: 'Digital Wallet',
  },
} as const
