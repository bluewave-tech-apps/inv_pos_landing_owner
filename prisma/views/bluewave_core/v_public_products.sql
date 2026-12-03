SELECT
  p.id,
  p.code,
  p.name,
  p.slug,
  p.short_description,
  p.detailed_description,
  p.logo_url,
  p.cover_image_url,
  p.product_type,
  p.status,
  p.is_featured,
  p.display_order,
  p.docs_url,
  p.demo_url,
  p.translations,
  p.updated_at,
  CASE
    WHEN (pc.id IS NOT NULL) THEN jsonb_build_object(
      'id',
      pc.id,
      'code',
      pc.code,
      'name',
      pc.name,
      'slug',
      pc.slug
    )
    ELSE NULL :: jsonb
  END AS category,
  COALESCE(
    (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'id',
            pf.id,
            'title',
            pf.title,
            'description',
            pf.description,
            'icon_name',
            pf.icon_name,
            'is_highlighted',
            pf.is_highlighted,
            'display_order',
            pf.display_order
          )
          ORDER BY
            pf.display_order,
            pf.title
        ) AS jsonb_agg
      FROM
        bluewave_core.product_features pf
      WHERE
        (pf.product_id = p.id)
    ),
    '[]' :: jsonb
  ) AS features,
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
            'description',
            pm.description,
            'is_core',
            pm.is_core,
            'display_order',
            pm.display_order
          )
          ORDER BY
            pm.display_order,
            pm.name
        ) AS jsonb_agg
      FROM
        bluewave_core.product_modules pm
      WHERE
        (pm.product_id = p.id)
    ),
    '[]' :: jsonb
  ) AS modules,
  COALESCE(
    (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'id',
            ps.id,
            'title',
            ps.title,
            'caption',
            ps.caption,
            'image_url',
            ps.image_url,
            'display_order',
            ps.display_order
          )
          ORDER BY
            ps.display_order,
            ps.title
        ) AS jsonb_agg
      FROM
        bluewave_core.product_screenshots ps
      WHERE
        (ps.product_id = p.id)
    ),
    '[]' :: jsonb
  ) AS screenshots,
  COALESCE(
    (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'id',
            pmd.id,
            'media_type',
            pmd.media_type,
            'url',
            pmd.url,
            'alt_text',
            pmd.alt_text,
            'display_order',
            pmd.display_order
          )
          ORDER BY
            pmd.display_order
        ) AS jsonb_agg
      FROM
        bluewave_core.product_media pmd
      WHERE
        (pmd.product_id = p.id)
    ),
    '[]' :: jsonb
  ) AS media,
  (
    SELECT
      jsonb_build_object(
        'id',
        pv.id,
        'version_tag',
        pv.version_tag,
        'release_notes',
        pv.release_notes,
        'released_at',
        pv.released_at
      ) AS jsonb_build_object
    FROM
      bluewave_core.product_versions pv
    WHERE
      (
        (pv.product_id = p.id)
        AND (pv.is_current = TRUE)
      )
    ORDER BY
      pv.released_at DESC
    LIMIT
      1
  ) AS current_version,
  COALESCE(
    (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'id',
            pv.id,
            'version_tag',
            pv.version_tag,
            'release_notes',
            pv.release_notes,
            'is_current',
            pv.is_current,
            'released_at',
            pv.released_at
          )
          ORDER BY
            pv.released_at DESC
        ) AS jsonb_agg
      FROM
        bluewave_core.product_versions pv
      WHERE
        (pv.product_id = p.id)
    ),
    '[]' :: jsonb
  ) AS versions
FROM
  (
    bluewave_core.products p
    LEFT JOIN bluewave_core.product_categories pc ON ((pc.id = p.category_id))
  )
WHERE
  (
    (
      p.status = ANY (ARRAY ['published'::text, 'coming_soon'::text])
    )
    AND (p.is_public_visible = TRUE)
    AND (p.deleted_at IS NULL)
  );