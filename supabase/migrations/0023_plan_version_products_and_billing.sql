-- 0023_plan_version_products_and_billing.sql
-- Versioned plan-to-product and plan-to-module assignments + v_public_plans products column.

-- 1. plan_version_products
CREATE TABLE IF NOT EXISTS bluewave_core.plan_version_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_version_id uuid NOT NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES bluewave_core.products(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_version_id, product_id)
);

COMMENT ON TABLE bluewave_core.plan_version_products IS 'Published products included in a specific plan version';
COMMENT ON COLUMN bluewave_core.plan_version_products.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_version_products.plan_version_id IS 'Parent plan_versions UUID';
COMMENT ON COLUMN bluewave_core.plan_version_products.product_id IS 'Included published product UUID';
COMMENT ON COLUMN bluewave_core.plan_version_products.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plan_version_products.updated_at IS 'Row last modification timestamp';

CREATE INDEX IF NOT EXISTS idx_plan_version_products_version
  ON bluewave_core.plan_version_products (plan_version_id, product_id);

DROP TRIGGER IF EXISTS trg_plan_version_products_updated_at ON bluewave_core.plan_version_products;
CREATE TRIGGER trg_plan_version_products_updated_at
  BEFORE UPDATE ON bluewave_core.plan_version_products
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plan_version_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_version_products FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plan_version_products_select ON bluewave_core.plan_version_products;
DROP POLICY IF EXISTS plan_version_products_write ON bluewave_core.plan_version_products;
CREATE POLICY plan_version_products_select ON bluewave_core.plan_version_products
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_version_products_write ON bluewave_core.plan_version_products
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

-- 2. plan_version_product_modules
CREATE TABLE IF NOT EXISTS bluewave_core.plan_version_product_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_version_product_id uuid NOT NULL REFERENCES bluewave_core.plan_version_products(id) ON DELETE CASCADE,
  product_module_id uuid NOT NULL REFERENCES bluewave_core.product_modules(id) ON DELETE RESTRICT,
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_version_product_id, product_module_id)
);

COMMENT ON TABLE bluewave_core.plan_version_product_modules IS 'Granular product module selections for a plan version product assignment';
COMMENT ON COLUMN bluewave_core.plan_version_product_modules.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_version_product_modules.plan_version_product_id IS 'Parent plan_version_products UUID';
COMMENT ON COLUMN bluewave_core.plan_version_product_modules.product_module_id IS 'Included product_modules UUID';
COMMENT ON COLUMN bluewave_core.plan_version_product_modules.is_enabled IS 'Whether this module is enabled in this plan version';
COMMENT ON COLUMN bluewave_core.plan_version_product_modules.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plan_version_product_modules.updated_at IS 'Row last modification timestamp';

CREATE INDEX IF NOT EXISTS idx_plan_version_product_modules_pvp
  ON bluewave_core.plan_version_product_modules (plan_version_product_id, product_module_id);

DROP TRIGGER IF EXISTS trg_plan_version_product_modules_updated_at ON bluewave_core.plan_version_product_modules;
CREATE TRIGGER trg_plan_version_product_modules_updated_at
  BEFORE UPDATE ON bluewave_core.plan_version_product_modules
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plan_version_product_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_version_product_modules FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plan_version_product_modules_select ON bluewave_core.plan_version_product_modules;
DROP POLICY IF EXISTS plan_version_product_modules_write ON bluewave_core.plan_version_product_modules;
CREATE POLICY plan_version_product_modules_select ON bluewave_core.plan_version_product_modules
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_version_product_modules_write ON bluewave_core.plan_version_product_modules
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON
  bluewave_core.plan_version_products,
  bluewave_core.plan_version_product_modules
TO authenticated, service_role;

-- 3. Update v_public_plans (append products column after addons to preserve column order)
CREATE OR REPLACE VIEW bluewave_core.v_public_plans
WITH (security_invoker = false, security_barrier = true) AS
SELECT
  pl.id,
  pl.code,
  pl.name,
  pl.slug,
  pl.description,
  pl.pricing_model,
  pl.is_featured,
  pl.trial_days,
  pl.display_order,
  pl.translations,
  pv.id AS active_version_id,
  pv.version_number,
  pv.effective_from,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pp.id,
          'billing_interval_code', pp.billing_interval_code,
          'billing_interval_name', bi.name,
          'months_count', bi.months_count,
          'currency_code', pp.currency_code,
          'unit_amount', pp.unit_amount
        )
        ORDER BY bi.display_order ASC, pp.currency_code ASC
      )
      FROM bluewave_core.plan_prices pp
      JOIN bluewave_core.billing_intervals bi ON bi.code = pp.billing_interval_code
      WHERE pp.plan_version_id = pv.id
        AND pp.is_active = true
    ),
    '[]'::jsonb
  ) AS prices,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'feature_id', f.id,
          'code', f.code,
          'name', f.name,
          'value_type', f.value_type,
          'is_enabled', pf.is_enabled,
          'tier_value', pf.tier_value,
          'display_label', pf.display_label,
          'category_name', fc.name
        )
        ORDER BY COALESCE(fc.display_order, 9999) ASC, f.name ASC
      )
      FROM bluewave_core.plan_features pf
      JOIN bluewave_core.features f ON f.id = pf.feature_id AND f.is_active = true
      LEFT JOIN bluewave_core.feature_categories fc ON fc.id = f.category_id
      WHERE pf.plan_version_id = pv.id
    ),
    '[]'::jsonb
  ) AS features,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'feature_id', f.id,
          'code', f.code,
          'name', f.name,
          'limit_value', lmt.limit_value,
          'is_unlimited', lmt.is_unlimited,
          'default_unit', f.default_unit
        )
        ORDER BY f.name ASC
      )
      FROM bluewave_core.plan_limits lmt
      JOIN bluewave_core.features f ON f.id = lmt.feature_id AND f.is_active = true
      WHERE lmt.plan_version_id = pv.id
    ),
    '[]'::jsonb
  ) AS limits,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pa.id,
          'plan_id', pa.plan_id,
          'code', pa.code,
          'name', pa.name,
          'description', pa.description,
          'quantity_increment', pa.quantity_increment,
          'prices', COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'billing_interval_code', pap.billing_interval_code,
                  'currency_code', pap.currency_code,
                  'unit_amount', pap.unit_amount
                )
                ORDER BY pap.billing_interval_code ASC, pap.currency_code ASC
              )
              FROM bluewave_core.plan_addon_prices pap
              WHERE pap.addon_id = pa.id
            ),
            '[]'::jsonb
          )
        )
        ORDER BY pa.name ASC
      )
      FROM bluewave_core.plan_addons pa
      WHERE (pa.plan_id = pl.id OR pa.plan_id IS NULL)
        AND pa.is_public = true
        AND pa.is_active = true
    ),
    '[]'::jsonb
  ) AS addons,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'product_id', p.id,
          'code', p.code,
          'name', p.name,
          'slug', p.slug,
          'product_type', p.product_type,
          'modules', COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', pm.id,
                  'code', pm.code,
                  'name', pm.name,
                  'is_core', pm.is_core
                )
                ORDER BY pm.display_order ASC, pm.name ASC
              )
              FROM bluewave_core.plan_version_product_modules pvpm
              JOIN bluewave_core.product_modules pm ON pm.id = pvpm.product_module_id
              WHERE pvpm.plan_version_product_id = pvp.id
                AND pvpm.is_enabled = true
            ),
            '[]'::jsonb
          )
        )
        ORDER BY p.display_order ASC, p.name ASC
      )
      FROM bluewave_core.plan_version_products pvp
      JOIN bluewave_core.products p
        ON p.id = pvp.product_id
       AND p.status = 'published'
       AND p.deleted_at IS NULL
      WHERE pvp.plan_version_id = pv.id
    ),
    '[]'::jsonb
  ) AS products
FROM bluewave_core.plans pl
JOIN LATERAL (
  SELECT v.*
  FROM bluewave_core.plan_versions v
  WHERE v.plan_id = pl.id
    AND v.is_active = true
    AND v.effective_from <= now()
    AND (v.effective_to IS NULL OR v.effective_to > now())
  ORDER BY v.version_number DESC
  LIMIT 1
) pv ON true
WHERE pl.status = 'published'
  AND pl.is_public = true
  AND pl.deleted_at IS NULL;

COMMENT ON VIEW bluewave_core.v_public_plans IS 'Read-only public view exposing only published public plans with active effective plan version pricing, features, limits, public add-ons, and published products/modules';

GRANT SELECT ON bluewave_core.v_public_plans TO anon, authenticated, service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON bluewave_core.v_public_plans FROM anon, authenticated;
