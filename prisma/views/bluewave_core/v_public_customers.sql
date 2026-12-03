SELECT
  id,
  company_name,
  logo_url,
  public_website_url,
  (
    SELECT
      ba.name
    FROM
      (
        bluewave_core.tenant_business_activities tba
        JOIN bluewave_core.business_activities ba ON ((ba.id = tba.business_activity_id))
      )
    WHERE
      (
        (tba.tenant_id = t.id)
        AND (ba.is_active = TRUE)
      )
    ORDER BY
      tba.is_primary DESC,
      ba.display_order
    LIMIT
      1
  ) AS primary_business_activity
FROM
  bluewave_core.tenants t
WHERE
  (
    (is_public_reference = TRUE)
    AND (public_reference_approved_at IS NOT NULL)
    AND (public_reference_opted_out = false)
    AND (
      STATUS = ANY (ARRAY ['active'::text, 'trial'::text])
    )
    AND (deleted_at IS NULL)
  );