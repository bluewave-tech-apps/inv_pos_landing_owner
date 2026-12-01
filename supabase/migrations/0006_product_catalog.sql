-- 0006_product_catalog.sql
-- Product categories, products, modules, features, media, screenshots, versions,
-- status history, and tenant product/module assignments.

-- 1. product_categories
CREATE TABLE IF NOT EXISTS bluewave_core.product_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.product_categories IS 'Catalog categories grouping BlueWave Tech SaaS products';
COMMENT ON COLUMN bluewave_core.product_categories.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.product_categories.code IS 'Unique category code';
COMMENT ON COLUMN bluewave_core.product_categories.name IS 'Category display name';
COMMENT ON COLUMN bluewave_core.product_categories.slug IS 'URL-safe category slug';
COMMENT ON COLUMN bluewave_core.product_categories.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.product_categories.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.product_categories.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_product_categories_updated_at ON bluewave_core.product_categories;
CREATE TRIGGER trg_product_categories_updated_at
  BEFORE UPDATE ON bluewave_core.product_categories
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_categories FORCE ROW LEVEL SECURITY;

-- 2. products
CREATE TABLE IF NOT EXISTS bluewave_core.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NULL REFERENCES bluewave_core.product_categories(id) ON DELETE SET NULL,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  short_description text NOT NULL,
  detailed_description text NULL,
  logo_url text NULL,
  cover_image_url text NULL,
  product_type text NOT NULL CHECK (product_type IN ('core_app', 'integrated_suite', 'addon_service', 'shipping_platform')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'coming_soon', 'maintenance', 'discontinued')),
  is_public_visible boolean NOT NULL DEFAULT false,
  is_featured boolean NOT NULL DEFAULT false,
  display_order int NOT NULL DEFAULT 0,
  docs_url text NULL,
  demo_url text NULL,
  translations jsonb NOT NULL DEFAULT '{}'::jsonb,
  deleted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.products IS 'BlueWave Tech software products and integrated platforms (Inventory, POS, ERP, Shipping, Verticals)';
COMMENT ON COLUMN bluewave_core.products.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.products.category_id IS 'Optional parent product_categories UUID';
COMMENT ON COLUMN bluewave_core.products.code IS 'Unique machine-readable product code';
COMMENT ON COLUMN bluewave_core.products.name IS 'Product display name';
COMMENT ON COLUMN bluewave_core.products.slug IS 'URL-safe unique product slug';
COMMENT ON COLUMN bluewave_core.products.short_description IS 'Concise product summary for cards and SEO';
COMMENT ON COLUMN bluewave_core.products.detailed_description IS 'Full product overview for product detail page';
COMMENT ON COLUMN bluewave_core.products.logo_url IS 'Product icon or logo URL';
COMMENT ON COLUMN bluewave_core.products.cover_image_url IS 'Hero/Open Graph cover image URL';
COMMENT ON COLUMN bluewave_core.products.product_type IS 'Product classification (core_app, integrated_suite, addon_service, shipping_platform)';
COMMENT ON COLUMN bluewave_core.products.status IS 'Lifecycle publication status';
COMMENT ON COLUMN bluewave_core.products.is_public_visible IS 'Controls visibility on public catalog and views';
COMMENT ON COLUMN bluewave_core.products.is_featured IS 'Highlights product on public homepage';
COMMENT ON COLUMN bluewave_core.products.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.products.docs_url IS 'Optional documentation URL';
COMMENT ON COLUMN bluewave_core.products.demo_url IS 'Optional interactive demo URL';
COMMENT ON COLUMN bluewave_core.products.translations IS 'Locale-keyed translation overrides JSONB';
COMMENT ON COLUMN bluewave_core.products.deleted_at IS 'Soft deletion timestamp';
COMMENT ON COLUMN bluewave_core.products.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.products.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_products_updated_at ON bluewave_core.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON bluewave_core.products
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.products FORCE ROW LEVEL SECURITY;

-- 3. product_modules
CREATE TABLE IF NOT EXISTS bluewave_core.product_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES bluewave_core.products(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  description text NULL,
  is_core boolean NOT NULL DEFAULT false,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, code)
);

COMMENT ON TABLE bluewave_core.product_modules IS 'Functional modules composing each BlueWave Tech product';
COMMENT ON COLUMN bluewave_core.product_modules.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.product_modules.product_id IS 'Parent product UUID';
COMMENT ON COLUMN bluewave_core.product_modules.code IS 'Unique module code within product';
COMMENT ON COLUMN bluewave_core.product_modules.name IS 'Module display name';
COMMENT ON COLUMN bluewave_core.product_modules.description IS 'Module capability summary';
COMMENT ON COLUMN bluewave_core.product_modules.is_core IS 'Whether module is core (included by default) vs optional';
COMMENT ON COLUMN bluewave_core.product_modules.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.product_modules.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.product_modules.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_product_modules_updated_at ON bluewave_core.product_modules;
CREATE TRIGGER trg_product_modules_updated_at
  BEFORE UPDATE ON bluewave_core.product_modules
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.product_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_modules FORCE ROW LEVEL SECURITY;

-- 4. product_features
CREATE TABLE IF NOT EXISTS bluewave_core.product_features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES bluewave_core.products(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NULL,
  icon_name text NULL,
  is_highlighted boolean NOT NULL DEFAULT false,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.product_features IS 'Marketing and capability feature items displayed per product';
COMMENT ON COLUMN bluewave_core.product_features.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.product_features.product_id IS 'Parent product UUID';
COMMENT ON COLUMN bluewave_core.product_features.title IS 'Feature headline';
COMMENT ON COLUMN bluewave_core.product_features.description IS 'Feature supporting description';
COMMENT ON COLUMN bluewave_core.product_features.icon_name IS 'Lucide icon identifier for UI rendering';
COMMENT ON COLUMN bluewave_core.product_features.is_highlighted IS 'Whether feature is highlighted on summary cards';
COMMENT ON COLUMN bluewave_core.product_features.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.product_features.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.product_features.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_product_features_updated_at ON bluewave_core.product_features;
CREATE TRIGGER trg_product_features_updated_at
  BEFORE UPDATE ON bluewave_core.product_features
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.product_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_features FORCE ROW LEVEL SECURITY;

-- 5. product_media
CREATE TABLE IF NOT EXISTS bluewave_core.product_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES bluewave_core.products(id) ON DELETE CASCADE,
  media_type text NOT NULL CHECK (media_type IN ('image', 'video', 'document')),
  url text NOT NULL,
  alt_text text NULL,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.product_media IS 'Rich media assets (images, videos, brochures) attached to products';
COMMENT ON COLUMN bluewave_core.product_media.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.product_media.product_id IS 'Parent product UUID';
COMMENT ON COLUMN bluewave_core.product_media.media_type IS 'Asset type (image, video, document)';
COMMENT ON COLUMN bluewave_core.product_media.url IS 'Asset URL';
COMMENT ON COLUMN bluewave_core.product_media.alt_text IS 'Accessible alternative text';
COMMENT ON COLUMN bluewave_core.product_media.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.product_media.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.product_media.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_product_media_updated_at ON bluewave_core.product_media;
CREATE TRIGGER trg_product_media_updated_at
  BEFORE UPDATE ON bluewave_core.product_media
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.product_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_media FORCE ROW LEVEL SECURITY;

-- 6. product_screenshots
CREATE TABLE IF NOT EXISTS bluewave_core.product_screenshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES bluewave_core.products(id) ON DELETE CASCADE,
  title text NOT NULL,
  caption text NULL,
  image_url text NOT NULL,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.product_screenshots IS 'Annotated UI screenshot gallery items for product detail pages';
COMMENT ON COLUMN bluewave_core.product_screenshots.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.product_screenshots.product_id IS 'Parent product UUID';
COMMENT ON COLUMN bluewave_core.product_screenshots.title IS 'Screenshot title';
COMMENT ON COLUMN bluewave_core.product_screenshots.caption IS 'Optional screenshot caption';
COMMENT ON COLUMN bluewave_core.product_screenshots.image_url IS 'Screenshot asset URL';
COMMENT ON COLUMN bluewave_core.product_screenshots.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.product_screenshots.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.product_screenshots.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_product_screenshots_updated_at ON bluewave_core.product_screenshots;
CREATE TRIGGER trg_product_screenshots_updated_at
  BEFORE UPDATE ON bluewave_core.product_screenshots
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.product_screenshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_screenshots FORCE ROW LEVEL SECURITY;

-- 7. product_versions
CREATE TABLE IF NOT EXISTS bluewave_core.product_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES bluewave_core.products(id) ON DELETE CASCADE,
  version_tag text NOT NULL,
  release_notes text NULL,
  is_current boolean NOT NULL DEFAULT false,
  released_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, version_tag)
);

COMMENT ON TABLE bluewave_core.product_versions IS 'Release version history and current version markers per product';
COMMENT ON COLUMN bluewave_core.product_versions.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.product_versions.product_id IS 'Parent product UUID';
COMMENT ON COLUMN bluewave_core.product_versions.version_tag IS 'Semantic release tag (e.g., v1.4.0)';
COMMENT ON COLUMN bluewave_core.product_versions.release_notes IS 'Markdown or text release summary';
COMMENT ON COLUMN bluewave_core.product_versions.is_current IS 'Whether this is the current active release';
COMMENT ON COLUMN bluewave_core.product_versions.released_at IS 'Release publication timestamp';
COMMENT ON COLUMN bluewave_core.product_versions.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.product_versions.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_product_versions_updated_at ON bluewave_core.product_versions;
CREATE TRIGGER trg_product_versions_updated_at
  BEFORE UPDATE ON bluewave_core.product_versions
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.product_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_versions FORCE ROW LEVEL SECURITY;

-- 8. product_status_history
CREATE TABLE IF NOT EXISTS bluewave_core.product_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES bluewave_core.products(id) ON DELETE CASCADE,
  from_status text NULL,
  to_status text NOT NULL CHECK (to_status IN ('draft', 'published', 'coming_soon', 'maintenance', 'discontinued')),
  reason text NULL,
  changed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.product_status_history IS 'Append-only history of product publication status transitions';
COMMENT ON COLUMN bluewave_core.product_status_history.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.product_status_history.product_id IS 'Parent product UUID';
COMMENT ON COLUMN bluewave_core.product_status_history.from_status IS 'Previous product status';
COMMENT ON COLUMN bluewave_core.product_status_history.to_status IS 'New product status';
COMMENT ON COLUMN bluewave_core.product_status_history.reason IS 'Optional status change rationale';
COMMENT ON COLUMN bluewave_core.product_status_history.changed_by IS 'Platform user UUID who changed product status';
COMMENT ON COLUMN bluewave_core.product_status_history.created_at IS 'Event timestamp';

DROP TRIGGER IF EXISTS trg_product_status_history_immutable ON bluewave_core.product_status_history;
CREATE TRIGGER trg_product_status_history_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.product_status_history
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.product_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_status_history FORCE ROW LEVEL SECURITY;

-- 9. tenant_products
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES bluewave_core.products(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'enabled', 'disabled', 'suspended')),
  enabled_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, product_id)
);

COMMENT ON TABLE bluewave_core.tenant_products IS 'Products provisioned or enabled for each tenant workspace';
COMMENT ON COLUMN bluewave_core.tenant_products.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_products.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_products.product_id IS 'Assigned product UUID';
COMMENT ON COLUMN bluewave_core.tenant_products.status IS 'Tenant product enablement status';
COMMENT ON COLUMN bluewave_core.tenant_products.enabled_at IS 'Timestamp when product was enabled for tenant';
COMMENT ON COLUMN bluewave_core.tenant_products.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_products.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_products_updated_at ON bluewave_core.tenant_products;
CREATE TRIGGER trg_tenant_products_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_products
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_products FORCE ROW LEVEL SECURITY;

-- 10. tenant_product_modules
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_product_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_product_id uuid NOT NULL REFERENCES bluewave_core.tenant_products(id) ON DELETE CASCADE,
  product_module_id uuid NOT NULL REFERENCES bluewave_core.product_modules(id) ON DELETE RESTRICT,
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_product_id, product_module_id)
);

COMMENT ON TABLE bluewave_core.tenant_product_modules IS 'Granular module enablement flags per tenant product assignment';
COMMENT ON COLUMN bluewave_core.tenant_product_modules.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_product_modules.tenant_product_id IS 'Parent tenant_products UUID';
COMMENT ON COLUMN bluewave_core.tenant_product_modules.product_module_id IS 'Product module UUID';
COMMENT ON COLUMN bluewave_core.tenant_product_modules.is_enabled IS 'Whether module is active for this tenant';
COMMENT ON COLUMN bluewave_core.tenant_product_modules.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_product_modules.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_product_modules_updated_at ON bluewave_core.tenant_product_modules;
CREATE TRIGGER trg_tenant_product_modules_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_product_modules
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_product_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_product_modules FORCE ROW LEVEL SECURITY;

-- Defensive forward FK attachment for clean 0001..0020 replay if 0005 already created tenant_registration_request_products
DO $$
BEGIN
  IF to_regclass('bluewave_core.tenant_registration_request_products') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM pg_constraint
       WHERE conname = 'fk_reg_req_products_product_id'
         AND conrelid = 'bluewave_core.tenant_registration_request_products'::regclass
     ) THEN
    ALTER TABLE bluewave_core.tenant_registration_request_products
      ADD CONSTRAINT fk_reg_req_products_product_id
      FOREIGN KEY (product_id) REFERENCES bluewave_core.products(id) ON DELETE RESTRICT;
  END IF;
END;
$$;
