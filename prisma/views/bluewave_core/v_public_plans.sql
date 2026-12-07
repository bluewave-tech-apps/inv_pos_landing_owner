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
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'id',
            pp.id,
            'billing_interval_code',
            pp.billing_interval_code,
            'billing_interval_name',
            bi.name,
            'months_count',
            bi.months_count,
            'currency_code',
            pp.currency_code,
            'unit_amount',
            pp.unit_amount
          )
          ORDER BY
            bi.display_order,
            pp.currency_code
        ) AS jsonb_agg
      FROM
        (
          bluewave_core.plan_prices pp
          JOIN bluewave_core.billing_intervals bi ON ((bi.code = pp.billing_interval_code))
        )
      WHERE
        (
          (pp.plan_version_id = pv.id)
          AND (pp.is_active = TRUE)
        )
    ),
    '[]' :: jsonb
  ) AS prices,
  COALESCE(
    (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'feature_id',
            f.id,
            'code',
            f.code,
            'name',
            f.name,
            'value_type',
            f.value_type,
            'is_enabled',
            pf.is_enabled,
            'tier_value',
            pf.tier_value,
            'display_label',
            pf.display_label,
            'category_name',
            fc.name
          )
          ORDER BY
            COALESCE(fc.display_order, 9999),
            f.name
        ) AS jsonb_agg
      FROM
        (
          (
            bluewave_core.plan_features pf
            JOIN bluewave_core.features f ON (
              (
                (f.id = pf.feature_id)
                AND (f.is_active = TRUE)
              )
            )
          )
          LEFT JOIN bluewave_core.feature_categories fc ON ((fc.id = f.category_id))
        )
      WHERE
        (pf.plan_version_id = pv.id)
    ),
    '[]' :: jsonb
  ) AS features,
  COALESCE(
    (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'feature_id',
            f.id,
            'code',
            f.code,
            'name',
            f.name,
            'limit_value',
            lmt.limit_value,
            'is_unlimited',
            lmt.is_unlimited,
            'default_unit',
            f.default_unit
          )
          ORDER BY
            f.name
        ) AS jsonb_agg
      FROM
        (
          bluewave_core.plan_limits lmt
          JOIN bluewave_core.features f ON (
            (
              (f.id = lmt.feature_id)
              AND (f.is_active = TRUE)
            )
          )
        )
      WHERE
        (lmt.plan_version_id = pv.id)
    ),
    '[]' :: jsonb
  ) AS limits,
  COALESCE(
    (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'id',
            pa.id,
            'plan_id',
            pa.plan_id,
            'code',
            pa.code,
            'name',
            pa.name,
            'description',
            pa.description,
            'quantity_increment',
            pa.quantity_increment,
            'prices',
            COALESCE(
              (
                SELECT
                  jsonb_agg(
                    jsonb_build_object(
                      'billing_interval_code',
                      pap.billing_interval_code,
                      'currency_code',
                      pap.currency_code,
                      'unit_amount',
                      pap.unit_amount
                    )
                    ORDER BY
                      pap.billing_interval_code,
                      pap.currency_code
                  ) AS jsonb_agg
                FROM
                  bluewave_core.plan_addon_prices pap
                WHERE
                  (pap.addon_id = pa.id)
              ),
              '[]' :: jsonb
            )
          )
          ORDER BY
            pa.name
        ) AS jsonb_agg
      FROM
        bluewave_core.plan_addons pa
      WHERE
        (
          (
            (pa.plan_id = pl.id)
            OR (pa.plan_id IS NULL)
          )
          AND (pa.is_public = TRUE)
          AND (pa.is_active = TRUE)
        )
    ),
    '[]' :: jsonb
  ) AS addons,
  COALESCE(
    (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'product_id',
            p.id,
            'code',
            p.code,
            'name',
            p.name,
            'slug',
            p.slug,
            'product_type',
            p.product_type,
            'modules',
            COALESCE(
              (
                SELECT
                  jsonb_agg(
                    jsonb_build_object(
                      'id',
                      pm.id,
                      'code',
                      pm.code,
                      'name',
                      pm.name,
                      'is_core',
                      pm.is_core
                    )
                    ORDER BY
                      pm.display_order,
                      pm.name
                  ) AS jsonb_agg
                FROM
                  (
                    bluewave_core.plan_version_product_modules pvpm
                    JOIN bluewave_core.product_modules pm ON ((pm.id = pvpm.product_module_id))
                  )
                WHERE
                  (
                    (pvpm.plan_version_product_id = pvp.id)
                    AND (pvpm.is_enabled = TRUE)
                  )
              ),
              '[]' :: jsonb
            )
          )
          ORDER BY
            p.display_order,
            p.name
        ) AS jsonb_agg
      FROM
        (
          bluewave_core.plan_version_products pvp
          JOIN bluewave_core.products p ON (
            (
              (p.id = pvp.product_id)
              AND (p.status = 'published' :: text)
              AND (p.deleted_at IS NULL)
            )
          )
        )
      WHERE
        (pvp.plan_version_id = pv.id)
    ),
    '[]' :: jsonb
  ) AS products
FROM
  (
    bluewave_core.plans pl
    JOIN LATERAL (
      SELECT
        v.id,
        v.plan_id,
        v.version_number,
        v.effective_from,
        v.effective_to,
        v.apply_to_existing_subscribers,
        v.is_active,
        v.created_by,
        v.created_at,
        v.updated_at
      FROM
        bluewave_core.plan_versions v
      WHERE
        (
          (v.plan_id = pl.id)
          AND (v.is_active = TRUE)
          AND (v.effective_from <= NOW())
          AND (
            (v.effective_to IS NULL)
            OR (v.effective_to > NOW())
          )
        )
      ORDER BY
        v.version_number DESC
      LIMIT
        1
    ) pv ON (TRUE)
  )
WHERE
  (
    (pl.status = 'published' :: text)
    AND (pl.is_public = TRUE)
    AND (pl.deleted_at IS NULL)
  );