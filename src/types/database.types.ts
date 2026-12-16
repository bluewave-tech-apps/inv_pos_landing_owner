
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "bluewave_core": {
          Tables: {
            "background_job_runs": {
                  Row: {
                    "attempt_number": number,"duration_ms": number | null,"error_message": string | null,"finished_at": string | null,"id": string,"idempotency_key": string,"items_failed": number,"items_processed": number,"job_id": string,"result_summary": NonNullable<Json>,"started_at": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_number"?: number,"duration_ms"?: number | null,"error_message"?: string | null,"finished_at"?: string | null,"id"?: string,"idempotency_key": string,"items_failed"?: number,"items_processed"?: number,"job_id": string,"result_summary"?: NonNullable<Json>,"started_at"?: string,"status": string
                  }
                  Update: {
                    "attempt_number"?: number,"duration_ms"?: number | null,"error_message"?: string | null,"finished_at"?: string | null,"id"?: string,"idempotency_key"?: string,"items_failed"?: number,"items_processed"?: number,"job_id"?: string,"result_summary"?: NonNullable<Json>,"started_at"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "background_job_runs_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "background_jobs"
      referencedColumns: ["id"]
    }
                  ]
                },"background_jobs": {
                  Row: {
                    "created_at": string,"cron_expression": string,"description": string | null,"id": string,"is_enabled": boolean,"job_key": string,"last_run_at": string | null,"last_status": string | null,"max_retries": number,"name": string,"next_run_at": string | null,"queue_name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"cron_expression": string,"description"?: string | null,"id"?: string,"is_enabled"?: boolean,"job_key": string,"last_run_at"?: string | null,"last_status"?: string | null,"max_retries"?: number,"name": string,"next_run_at"?: string | null,"queue_name"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"cron_expression"?: string,"description"?: string | null,"id"?: string,"is_enabled"?: boolean,"job_key"?: string,"last_run_at"?: string | null,"last_status"?: string | null,"max_retries"?: number,"name"?: string,"next_run_at"?: string | null,"queue_name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"billing_customers": {
                  Row: {
                    "created_at": string,"default_currency_code": string,"external_provider_customer_ids": NonNullable<Json>,"id": string,"tax_exempt": boolean,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"default_currency_code"?: string,"external_provider_customer_ids"?: NonNullable<Json>,"id"?: string,"tax_exempt"?: boolean,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"default_currency_code"?: string,"external_provider_customer_ids"?: NonNullable<Json>,"id"?: string,"tax_exempt"?: boolean,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_customers_default_currency_code_fkey"
      columns: ["default_currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "billing_customers_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "billing_customers_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_documents": {
                  Row: {
                    "created_at": string,"credit_note_id": string | null,"document_type": string,"generated_at": string,"id": string,"invoice_id": string | null,"storage_path": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"credit_note_id"?: string | null,"document_type": string,"generated_at"?: string,"id"?: string,"invoice_id"?: string | null,"storage_path": string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"credit_note_id"?: string | null,"document_type"?: string,"generated_at"?: string,"id"?: string,"invoice_id"?: string | null,"storage_path"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_documents_credit_note_id_fkey"
      columns: ["credit_note_id"]
isOneToOne: false
      referencedRelation: "credit_notes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "billing_documents_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "billing_documents_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "billing_documents_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_intervals": {
                  Row: {
                    "code": string,"created_at": string,"display_order": number,"months_count": number,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"display_order"?: number,"months_count": number,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"display_order"?: number,"months_count"?: number,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"billing_profiles": {
                  Row: {
                    "billing_address": NonNullable<Json>,"billing_customer_id": string,"billing_email": string,"billing_name": string,"created_at": string,"id": string,"tax_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_address"?: NonNullable<Json>,"billing_customer_id": string,"billing_email": string,"billing_name": string,"created_at"?: string,"id"?: string,"tax_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "billing_address"?: NonNullable<Json>,"billing_customer_id"?: string,"billing_email"?: string,"billing_name"?: string,"created_at"?: string,"id"?: string,"tax_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_profiles_billing_customer_id_fkey"
      columns: ["billing_customer_id"]
isOneToOne: true
      referencedRelation: "billing_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"business_activities": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"display_order": number,"id": string,"is_active": boolean,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"countries": {
                  Row: {
                    "created_at": string,"default_currency_code": string | null,"id": string,"is_active": boolean,"iso2": string,"iso3": string,"name": string,"phone_code": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"default_currency_code"?: string | null,"id"?: string,"is_active"?: boolean,"iso2": string,"iso3": string,"name": string,"phone_code"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"default_currency_code"?: string | null,"id"?: string,"is_active"?: boolean,"iso2"?: string,"iso3"?: string,"name"?: string,"phone_code"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "countries_default_currency_code_fkey"
      columns: ["default_currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    }
                  ]
                },"coupon_redemptions": {
                  Row: {
                    "coupon_id": string,"created_at": string,"id": string,"invoice_id": string | null,"redeemed_at": string,"subscription_id": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "coupon_id": string,"created_at"?: string,"id"?: string,"invoice_id"?: string | null,"redeemed_at"?: string,"subscription_id"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "coupon_id"?: string,"created_at"?: string,"id"?: string,"invoice_id"?: string | null,"redeemed_at"?: string,"subscription_id"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "coupon_redemptions_coupon_id_fkey"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupon_redemptions_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupon_redemptions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "coupon_redemptions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fk_coupon_redemptions_invoice_id"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    }
                  ]
                },"coupons": {
                  Row: {
                    "code": string,"created_at": string,"currency_code": string | null,"discount_type": string,"discount_value": number,"id": string,"is_active": boolean,"max_redemptions": number | null,"name": string,"redeemed_count": number,"updated_at": string,"valid_from": string,"valid_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"currency_code"?: string | null,"discount_type": string,"discount_value": number,"id"?: string,"is_active"?: boolean,"max_redemptions"?: number | null,"name": string,"redeemed_count"?: number,"updated_at"?: string,"valid_from"?: string,"valid_until"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"currency_code"?: string | null,"discount_type"?: string,"discount_value"?: number,"id"?: string,"is_active"?: boolean,"max_redemptions"?: number | null,"name"?: string,"redeemed_count"?: number,"updated_at"?: string,"valid_from"?: string,"valid_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "coupons_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    }
                  ]
                },"credit_note_lines": {
                  Row: {
                    "created_at": string,"credit_note_id": string,"description": string,"id": string,"invoice_line_id": string | null,"line_total": number,"quantity": number,"tax_amount": number,"unit_amount": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"credit_note_id": string,"description": string,"id"?: string,"invoice_line_id"?: string | null,"line_total"?: number,"quantity"?: number,"tax_amount"?: number,"unit_amount"?: number
                  }
                  Update: {
                    "created_at"?: string,"credit_note_id"?: string,"description"?: string,"id"?: string,"invoice_line_id"?: string | null,"line_total"?: number,"quantity"?: number,"tax_amount"?: number,"unit_amount"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_note_lines_credit_note_id_fkey"
      columns: ["credit_note_id"]
isOneToOne: false
      referencedRelation: "credit_notes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_note_lines_invoice_line_id_fkey"
      columns: ["invoice_line_id"]
isOneToOne: false
      referencedRelation: "invoice_lines"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_notes": {
                  Row: {
                    "created_at": string,"credit_note_number": string,"currency_code": string,"id": string,"invoice_id": string,"issued_at": string | null,"reason": string,"status": string,"subtotal_amount": number,"tax_amount": number,"tenant_id": string,"total_amount": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"credit_note_number": string,"currency_code": string,"id"?: string,"invoice_id": string,"issued_at"?: string | null,"reason": string,"status"?: string,"subtotal_amount": number,"tax_amount"?: number,"tenant_id": string,"total_amount": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"credit_note_number"?: string,"currency_code"?: string,"id"?: string,"invoice_id"?: string,"issued_at"?: string | null,"reason"?: string,"status"?: string,"subtotal_amount"?: number,"tax_amount"?: number,"tenant_id"?: string,"total_amount"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_notes_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "credit_notes_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_notes_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_notes_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"currencies": {
                  Row: {
                    "code": string,"created_at": string,"decimal_places": number,"is_active": boolean,"name": string,"symbol": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"decimal_places"?: number,"is_active"?: boolean,"name": string,"symbol": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"decimal_places"?: number,"is_active"?: boolean,"name"?: string,"symbol"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"currency_rates": {
                  Row: {
                    "base_currency_code": string,"created_at": string,"effective_from": string,"effective_to": string | null,"id": string,"rate": number,"target_currency_code": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base_currency_code": string,"created_at"?: string,"effective_from": string,"effective_to"?: string | null,"id"?: string,"rate": number,"target_currency_code": string,"updated_at"?: string
                  }
                  Update: {
                    "base_currency_code"?: string,"created_at"?: string,"effective_from"?: string,"effective_to"?: string | null,"id"?: string,"rate"?: number,"target_currency_code"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "currency_rates_base_currency_code_fkey"
      columns: ["base_currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "currency_rates_target_currency_code_fkey"
      columns: ["target_currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    }
                  ]
                },"entitlement_history": {
                  Row: {
                    "action": string,"actor_platform_user_id": string | null,"created_at": string,"feature_id": string,"id": string,"new_state": Json | null,"previous_state": Json | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_platform_user_id"?: string | null,"created_at"?: string,"feature_id": string,"id"?: string,"new_state"?: Json | null,"previous_state"?: Json | null,"tenant_id": string
                  }
                  Update: {
                    "action"?: string,"actor_platform_user_id"?: string | null,"created_at"?: string,"feature_id"?: string,"id"?: string,"new_state"?: Json | null,"previous_state"?: Json | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entitlement_history_actor_platform_user_id_fkey"
      columns: ["actor_platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entitlement_history_feature_id_fkey"
      columns: ["feature_id"]
isOneToOne: false
      referencedRelation: "features"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entitlement_history_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entitlement_history_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"feature_categories": {
                  Row: {
                    "code": string,"created_at": string,"display_order": number,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"display_order"?: number,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"display_order"?: number,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"features": {
                  Row: {
                    "category_id": string | null,"code": string,"created_at": string,"default_unit": string | null,"id": string,"is_active": boolean,"name": string,"product_id": string | null,"updated_at": string,"value_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id"?: string | null,"code": string,"created_at"?: string,"default_unit"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"product_id"?: string | null,"updated_at"?: string,"value_type": string
                  }
                  Update: {
                    "category_id"?: string | null,"code"?: string,"created_at"?: string,"default_unit"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"product_id"?: string | null,"updated_at"?: string,"value_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "features_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "feature_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "features_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "features_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"inquiry_history": {
                  Row: {
                    "changed_by": string | null,"created_at": string,"from_status": string | null,"id": string,"inquiry_id": string,"note": string | null,"to_status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"inquiry_id": string,"note"?: string | null,"to_status": string
                  }
                  Update: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"inquiry_id"?: string,"note"?: string | null,"to_status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inquiry_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inquiry_history_inquiry_id_fkey"
      columns: ["inquiry_id"]
isOneToOne: false
      referencedRelation: "public_inquiries"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_adjustments": {
                  Row: {
                    "adjustment_type": string,"amount": number,"created_at": string,"created_by": string | null,"id": string,"invoice_id": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "adjustment_type": string,"amount": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"invoice_id": string,"reason": string
                  }
                  Update: {
                    "adjustment_type"?: string,"amount"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"invoice_id"?: string,"reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_adjustments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_adjustments_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_events": {
                  Row: {
                    "actor_platform_user_id": string | null,"created_at": string,"event_type": string,"id": string,"invoice_id": string,"payload": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_platform_user_id"?: string | null,"created_at"?: string,"event_type": string,"id"?: string,"invoice_id": string,"payload"?: NonNullable<Json>
                  }
                  Update: {
                    "actor_platform_user_id"?: string | null,"created_at"?: string,"event_type"?: string,"id"?: string,"invoice_id"?: string,"payload"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_events_actor_platform_user_id_fkey"
      columns: ["actor_platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_events_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_line_taxes": {
                  Row: {
                    "created_at": string,"id": string,"invoice_line_id": string,"rate_percent": number,"tax_amount": number,"tax_name": string,"tax_rate_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"invoice_line_id": string,"rate_percent": number,"tax_amount": number,"tax_name": string,"tax_rate_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"invoice_line_id"?: string,"rate_percent"?: number,"tax_amount"?: number,"tax_name"?: string,"tax_rate_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_line_taxes_invoice_line_id_fkey"
      columns: ["invoice_line_id"]
isOneToOne: false
      referencedRelation: "invoice_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_line_taxes_tax_rate_id_fkey"
      columns: ["tax_rate_id"]
isOneToOne: false
      referencedRelation: "tax_rates"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_lines": {
                  Row: {
                    "created_at": string,"description": string,"discount_amount": number,"id": string,"invoice_id": string,"line_total": number,"line_type": string,"metadata": NonNullable<Json>,"period_end": string | null,"period_start": string | null,"quantity": number,"tax_amount": number,"unit_amount": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"discount_amount"?: number,"id"?: string,"invoice_id": string,"line_total"?: number,"line_type": string,"metadata"?: NonNullable<Json>,"period_end"?: string | null,"period_start"?: string | null,"quantity"?: number,"tax_amount"?: number,"unit_amount"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"discount_amount"?: number,"id"?: string,"invoice_id"?: string,"line_total"?: number,"line_type"?: string,"metadata"?: NonNullable<Json>,"period_end"?: string | null,"period_start"?: string | null,"quantity"?: number,"tax_amount"?: number,"unit_amount"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_lines_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_sequences": {
                  Row: {
                    "created_at": string,"fiscal_year": number,"id": string,"last_number": number,"prefix": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"fiscal_year": number,"id"?: string,"last_number"?: number,"prefix": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"fiscal_year"?: number,"id"?: string,"last_number"?: number,"prefix"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"invoice_taxes": {
                  Row: {
                    "created_at": string,"id": string,"invoice_id": string,"rate_percent": number,"tax_amount": number,"tax_name": string,"tax_rate_id": string | null,"taxable_amount": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"invoice_id": string,"rate_percent": number,"tax_amount": number,"tax_name": string,"tax_rate_id"?: string | null,"taxable_amount": number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"invoice_id"?: string,"rate_percent"?: number,"tax_amount"?: number,"tax_name"?: string,"tax_rate_id"?: string | null,"taxable_amount"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_taxes_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_taxes_tax_rate_id_fkey"
      columns: ["tax_rate_id"]
isOneToOne: false
      referencedRelation: "tax_rates"
      referencedColumns: ["id"]
    }
                  ]
                },"invoices": {
                  Row: {
                    "amount_due": number,"amount_paid": number,"billing_customer_id": string,"billing_snapshot": NonNullable<Json>,"created_at": string,"currency_code": string,"discount_amount": number,"due_at": string | null,"finalized_at": string | null,"id": string,"invoice_number": string | null,"invoice_type": string,"issued_at": string | null,"paid_at": string | null,"status": string,"subscription_id": string | null,"subtotal_amount": number,"tax_amount": number,"tenant_id": string,"total_amount": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_due"?: number,"amount_paid"?: number,"billing_customer_id": string,"billing_snapshot"?: NonNullable<Json>,"created_at"?: string,"currency_code": string,"discount_amount"?: number,"due_at"?: string | null,"finalized_at"?: string | null,"id"?: string,"invoice_number"?: string | null,"invoice_type": string,"issued_at"?: string | null,"paid_at"?: string | null,"status"?: string,"subscription_id"?: string | null,"subtotal_amount"?: number,"tax_amount"?: number,"tenant_id": string,"total_amount"?: number,"updated_at"?: string
                  }
                  Update: {
                    "amount_due"?: number,"amount_paid"?: number,"billing_customer_id"?: string,"billing_snapshot"?: NonNullable<Json>,"created_at"?: string,"currency_code"?: string,"discount_amount"?: number,"due_at"?: string | null,"finalized_at"?: string | null,"id"?: string,"invoice_number"?: string | null,"invoice_type"?: string,"issued_at"?: string | null,"paid_at"?: string | null,"status"?: string,"subscription_id"?: string | null,"subtotal_amount"?: number,"tax_amount"?: number,"tenant_id"?: string,"total_amount"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_billing_customer_id_fkey"
      columns: ["billing_customer_id"]
isOneToOne: false
      referencedRelation: "billing_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "invoices_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_channels": {
                  Row: {
                    "code": string,"config": NonNullable<Json>,"created_at": string,"id": string,"is_active": boolean,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"config"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"config"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notification_delivery_logs": {
                  Row: {
                    "attempted_at": string,"channel_code": string,"error_message": string | null,"id": string,"notification_id": string,"provider_message_id": string | null,"recipient_address": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempted_at"?: string,"channel_code": string,"error_message"?: string | null,"id"?: string,"notification_id": string,"provider_message_id"?: string | null,"recipient_address": string,"status": string
                  }
                  Update: {
                    "attempted_at"?: string,"channel_code"?: string,"error_message"?: string | null,"id"?: string,"notification_id"?: string,"provider_message_id"?: string | null,"recipient_address"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_delivery_logs_notification_id_fkey"
      columns: ["notification_id"]
isOneToOne: false
      referencedRelation: "notifications"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_events": {
                  Row: {
                    "created_at": string,"dedup_key": string | null,"entity_id": string | null,"entity_type": string | null,"event_type": string,"id": string,"payload": NonNullable<Json>,"processed_at": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"dedup_key"?: string | null,"entity_id"?: string | null,"entity_type"?: string | null,"event_type": string,"id"?: string,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"status"?: string
                  }
                  Update: {
                    "created_at"?: string,"dedup_key"?: string | null,"entity_id"?: string | null,"entity_type"?: string | null,"event_type"?: string,"id"?: string,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notification_preferences": {
                  Row: {
                    "created_at": string,"email_enabled": boolean,"event_type": string,"id": string,"in_app_enabled": boolean,"platform_user_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email_enabled"?: boolean,"event_type": string,"id"?: string,"in_app_enabled"?: boolean,"platform_user_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email_enabled"?: boolean,"event_type"?: string,"id"?: string,"in_app_enabled"?: boolean,"platform_user_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_preferences_platform_user_id_fkey"
      columns: ["platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_recipients": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": string,"notification_id": string,"read_at": string | null,"recipient_platform_user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"notification_id": string,"read_at"?: string | null,"recipient_platform_user_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"notification_id"?: string,"read_at"?: string | null,"recipient_platform_user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_recipients_notification_id_fkey"
      columns: ["notification_id"]
isOneToOne: false
      referencedRelation: "notifications"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_recipients_recipient_platform_user_id_fkey"
      columns: ["recipient_platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_templates": {
                  Row: {
                    "body_template": string,"code": string,"created_at": string,"default_channels": (string)[],"event_type": string,"id": string,"is_active": boolean,"name": string,"subject_template": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body_template": string,"code": string,"created_at"?: string,"default_channels"?: (string)[],"event_type": string,"id"?: string,"is_active"?: boolean,"name": string,"subject_template": string,"updated_at"?: string
                  }
                  Update: {
                    "body_template"?: string,"code"?: string,"created_at"?: string,"default_channels"?: (string)[],"event_type"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"subject_template"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notifications": {
                  Row: {
                    "action_url": string | null,"body": string,"created_at": string,"event_id": string | null,"id": string,"metadata": NonNullable<Json>,"severity": string,"template_id": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action_url"?: string | null,"body": string,"created_at"?: string,"event_id"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"severity"?: string,"template_id"?: string | null,"title": string
                  }
                  Update: {
                    "action_url"?: string | null,"body"?: string,"created_at"?: string,"event_id"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"severity"?: string,"template_id"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "notification_events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_template_id_fkey"
      columns: ["template_id"]
isOneToOne: false
      referencedRelation: "notification_templates"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_allocations": {
                  Row: {
                    "allocated_at": string,"allocated_by": string | null,"amount": number,"created_at": string,"id": string,"invoice_id": string,"payment_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allocated_at"?: string,"allocated_by"?: string | null,"amount": number,"created_at"?: string,"id"?: string,"invoice_id": string,"payment_id": string
                  }
                  Update: {
                    "allocated_at"?: string,"allocated_by"?: string | null,"amount"?: number,"created_at"?: string,"id"?: string,"invoice_id"?: string,"payment_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_allocations_allocated_by_fkey"
      columns: ["allocated_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_allocations_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_allocations_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_methods": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"payment_provider_accounts": {
                  Row: {
                    "account_label": string,"created_at": string,"environment": string,"id": string,"is_active": boolean,"is_default": boolean,"provider_id": string,"public_config": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_label": string,"created_at"?: string,"environment": string,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"provider_id": string,"public_config"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "account_label"?: string,"created_at"?: string,"environment"?: string,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"provider_id"?: string,"public_config"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_provider_accounts_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "payment_providers"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_providers": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"supports_refunds": boolean,"supports_webhooks": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"supports_refunds"?: boolean,"supports_webhooks"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"supports_refunds"?: boolean,"supports_webhooks"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"payment_transactions": {
                  Row: {
                    "amount": number,"created_at": string,"failure_code": string | null,"failure_message": string | null,"id": string,"payment_id": string,"provider_transaction_id": string | null,"raw_metadata": NonNullable<Json>,"status": string,"transaction_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"failure_code"?: string | null,"failure_message"?: string | null,"id"?: string,"payment_id": string,"provider_transaction_id"?: string | null,"raw_metadata"?: NonNullable<Json>,"status": string,"transaction_type": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"failure_code"?: string | null,"failure_message"?: string | null,"id"?: string,"payment_id"?: string,"provider_transaction_id"?: string | null,"raw_metadata"?: NonNullable<Json>,"status"?: string,"transaction_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_transactions_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_webhook_events": {
                  Row: {
                    "created_at": string,"error_message": string | null,"event_type": string,"external_event_id": string,"id": string,"processed_at": string | null,"processing_status": string,"provider_id": string,"retry_count": number,"sanitized_payload": NonNullable<Json>,"signature_verified": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"error_message"?: string | null,"event_type": string,"external_event_id": string,"id"?: string,"processed_at"?: string | null,"processing_status"?: string,"provider_id": string,"retry_count"?: number,"sanitized_payload"?: NonNullable<Json>,"signature_verified"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"error_message"?: string | null,"event_type"?: string,"external_event_id"?: string,"id"?: string,"processed_at"?: string | null,"processing_status"?: string,"provider_id"?: string,"retry_count"?: number,"sanitized_payload"?: NonNullable<Json>,"signature_verified"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_webhook_events_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "payment_providers"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "allocated_amount": number,"amount": number,"billing_customer_id": string,"created_at": string,"currency_code": string,"external_reference": string | null,"id": string,"payment_method_id": string,"payment_number": string,"provider_id": string,"received_at": string | null,"recorded_by": string | null,"refunded_amount": number,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allocated_amount"?: number,"amount": number,"billing_customer_id": string,"created_at"?: string,"currency_code": string,"external_reference"?: string | null,"id"?: string,"payment_method_id": string,"payment_number": string,"provider_id": string,"received_at"?: string | null,"recorded_by"?: string | null,"refunded_amount"?: number,"status": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "allocated_amount"?: number,"amount"?: number,"billing_customer_id"?: string,"created_at"?: string,"currency_code"?: string,"external_reference"?: string | null,"id"?: string,"payment_method_id"?: string,"payment_number"?: string,"provider_id"?: string,"received_at"?: string | null,"recorded_by"?: string | null,"refunded_amount"?: number,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_billing_customer_id_fkey"
      columns: ["billing_customer_id"]
isOneToOne: false
      referencedRelation: "billing_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "payments_payment_method_id_fkey"
      columns: ["payment_method_id"]
isOneToOne: false
      referencedRelation: "payment_methods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "payment_providers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"plan_addon_prices": {
                  Row: {
                    "addon_id": string,"billing_interval_code": string,"created_at": string,"currency_code": string,"id": string,"unit_amount": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "addon_id": string,"billing_interval_code": string,"created_at"?: string,"currency_code": string,"id"?: string,"unit_amount": number,"updated_at"?: string
                  }
                  Update: {
                    "addon_id"?: string,"billing_interval_code"?: string,"created_at"?: string,"currency_code"?: string,"id"?: string,"unit_amount"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_addon_prices_addon_id_fkey"
      columns: ["addon_id"]
isOneToOne: false
      referencedRelation: "plan_addons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_addon_prices_billing_interval_code_fkey"
      columns: ["billing_interval_code"]
isOneToOne: false
      referencedRelation: "billing_intervals"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "plan_addon_prices_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    }
                  ]
                },"plan_addons": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"feature_id": string | null,"id": string,"is_active": boolean,"is_public": boolean,"name": string,"plan_id": string | null,"quantity_increment": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"feature_id"?: string | null,"id"?: string,"is_active"?: boolean,"is_public"?: boolean,"name": string,"plan_id"?: string | null,"quantity_increment"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"feature_id"?: string | null,"id"?: string,"is_active"?: boolean,"is_public"?: boolean,"name"?: string,"plan_id"?: string | null,"quantity_increment"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_addons_feature_id_fkey"
      columns: ["feature_id"]
isOneToOne: false
      referencedRelation: "features"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_addons_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_addons_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["id"]
    }
                  ]
                },"plan_change_history": {
                  Row: {
                    "change_summary": string,"changed_by": string | null,"created_at": string,"id": string,"plan_id": string,"plan_version_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "change_summary": string,"changed_by"?: string | null,"created_at"?: string,"id"?: string,"plan_id": string,"plan_version_id"?: string | null
                  }
                  Update: {
                    "change_summary"?: string,"changed_by"?: string | null,"created_at"?: string,"id"?: string,"plan_id"?: string,"plan_version_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_change_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_change_history_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_change_history_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_change_history_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_change_history_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    }
                  ]
                },"plan_features": {
                  Row: {
                    "created_at": string,"display_label": string | null,"feature_id": string,"id": string,"is_enabled": boolean,"plan_version_id": string,"tier_value": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_label"?: string | null,"feature_id": string,"id"?: string,"is_enabled"?: boolean,"plan_version_id": string,"tier_value"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"display_label"?: string | null,"feature_id"?: string,"id"?: string,"is_enabled"?: boolean,"plan_version_id"?: string,"tier_value"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_features_feature_id_fkey"
      columns: ["feature_id"]
isOneToOne: false
      referencedRelation: "features"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_features_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_features_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    }
                  ]
                },"plan_limits": {
                  Row: {
                    "created_at": string,"feature_id": string,"id": string,"is_unlimited": boolean,"limit_value": number | null,"plan_version_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"feature_id": string,"id"?: string,"is_unlimited"?: boolean,"limit_value"?: number | null,"plan_version_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"feature_id"?: string,"id"?: string,"is_unlimited"?: boolean,"limit_value"?: number | null,"plan_version_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_limits_feature_id_fkey"
      columns: ["feature_id"]
isOneToOne: false
      referencedRelation: "features"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_limits_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_limits_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    }
                  ]
                },"plan_prices": {
                  Row: {
                    "billing_interval_code": string,"created_at": string,"currency_code": string,"id": string,"is_active": boolean,"plan_version_id": string,"unit_amount": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_interval_code": string,"created_at"?: string,"currency_code": string,"id"?: string,"is_active"?: boolean,"plan_version_id": string,"unit_amount": number,"updated_at"?: string
                  }
                  Update: {
                    "billing_interval_code"?: string,"created_at"?: string,"currency_code"?: string,"id"?: string,"is_active"?: boolean,"plan_version_id"?: string,"unit_amount"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_prices_billing_interval_code_fkey"
      columns: ["billing_interval_code"]
isOneToOne: false
      referencedRelation: "billing_intervals"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "plan_prices_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "plan_prices_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_prices_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    }
                  ]
                },"plan_version_product_modules": {
                  Row: {
                    "created_at": string,"id": string,"is_enabled": boolean,"plan_version_product_id": string,"product_module_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_enabled"?: boolean,"plan_version_product_id": string,"product_module_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_enabled"?: boolean,"plan_version_product_id"?: string,"product_module_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_version_product_modules_plan_version_product_id_fkey"
      columns: ["plan_version_product_id"]
isOneToOne: false
      referencedRelation: "plan_version_products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_version_product_modules_product_module_id_fkey"
      columns: ["product_module_id"]
isOneToOne: false
      referencedRelation: "product_modules"
      referencedColumns: ["id"]
    }
                  ]
                },"plan_version_products": {
                  Row: {
                    "created_at": string,"id": string,"plan_version_id": string,"product_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"plan_version_id": string,"product_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"plan_version_id"?: string,"product_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_version_products_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_version_products_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    },{
      foreignKeyName: "plan_version_products_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_version_products_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"plan_versions": {
                  Row: {
                    "apply_to_existing_subscribers": boolean,"created_at": string,"created_by": string | null,"effective_from": string,"effective_to": string | null,"id": string,"is_active": boolean,"plan_id": string,"updated_at": string,"version_number": number
                  }
                  ComputedFields: never
                  Insert: {
                    "apply_to_existing_subscribers"?: boolean,"created_at"?: string,"created_by"?: string | null,"effective_from": string,"effective_to"?: string | null,"id"?: string,"is_active"?: boolean,"plan_id": string,"updated_at"?: string,"version_number": number
                  }
                  Update: {
                    "apply_to_existing_subscribers"?: boolean,"created_at"?: string,"created_by"?: string | null,"effective_from"?: string,"effective_to"?: string | null,"id"?: string,"is_active"?: boolean,"plan_id"?: string,"updated_at"?: string,"version_number"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "plan_versions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_versions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "plan_versions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "code": string,"created_at": string,"deleted_at": string | null,"description": string | null,"display_order": number,"id": string,"is_featured": boolean,"is_public": boolean,"name": string,"pricing_model": string,"slug": string,"status": string,"translations": NonNullable<Json>,"trial_days": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"deleted_at"?: string | null,"description"?: string | null,"display_order"?: number,"id"?: string,"is_featured"?: boolean,"is_public"?: boolean,"name": string,"pricing_model": string,"slug": string,"status"?: string,"translations"?: NonNullable<Json>,"trial_days"?: number,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"deleted_at"?: string | null,"description"?: string | null,"display_order"?: number,"id"?: string,"is_featured"?: boolean,"is_public"?: boolean,"name"?: string,"pricing_model"?: string,"slug"?: string,"status"?: string,"translations"?: NonNullable<Json>,"trial_days"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_audit_logs": {
                  Row: {
                    "action": string,"actor_platform_user_id": string | null,"actor_role_code": string | null,"after_data": Json | null,"before_data": Json | null,"correlation_id": string | null,"created_at": string,"entity_id": string | null,"entity_type": string,"id": string,"ip_address": unknown,"metadata": NonNullable<Json>,"module_code": string,"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_platform_user_id"?: string | null,"actor_role_code"?: string | null,"after_data"?: Json | null,"before_data"?: Json | null,"correlation_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type": string,"id"?: string,"ip_address"?: unknown,"metadata"?: NonNullable<Json>,"module_code": string,"user_agent"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_platform_user_id"?: string | null,"actor_role_code"?: string | null,"after_data"?: Json | null,"before_data"?: Json | null,"correlation_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"id"?: string,"ip_address"?: unknown,"metadata"?: NonNullable<Json>,"module_code"?: string,"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_audit_logs_actor_platform_user_id_fkey"
      columns: ["actor_platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_modules": {
                  Row: {
                    "code": string,"created_at": string,"display_order": number,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"display_order"?: number,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"display_order"?: number,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_permissions": {
                  Row: {
                    "action": string,"code": string,"created_at": string,"description": string | null,"id": string,"module_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"code": string,"created_at"?: string,"description"?: string | null,"id"?: string,"module_id": string,"updated_at"?: string
                  }
                  Update: {
                    "action"?: string,"code"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"module_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_permissions_module_id_fkey"
      columns: ["module_id"]
isOneToOne: false
      referencedRelation: "platform_modules"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_role_permissions": {
                  Row: {
                    "permission_id": string,"role_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "permission_id": string,"role_id": string
                  }
                  Update: {
                    "permission_id"?: string,"role_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_role_permissions_permission_id_fkey"
      columns: ["permission_id"]
isOneToOne: false
      referencedRelation: "platform_permissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_role_permissions_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "platform_roles"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_roles": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"id": string,"is_active": boolean,"is_system": boolean,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"is_system"?: boolean,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"is_active"?: boolean,"is_system"?: boolean,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_screens": {
                  Row: {
                    "code": string,"created_at": string,"display_order": number,"id": string,"is_sidebar_visible": boolean,"module_id": string,"required_permission_code": string | null,"route_path": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"display_order"?: number,"id"?: string,"is_sidebar_visible"?: boolean,"module_id": string,"required_permission_code"?: string | null,"route_path": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"display_order"?: number,"id"?: string,"is_sidebar_visible"?: boolean,"module_id"?: string,"required_permission_code"?: string | null,"route_path"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_screens_module_id_fkey"
      columns: ["module_id"]
isOneToOne: false
      referencedRelation: "platform_modules"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_settings": {
                  Row: {
                    "cancellation_policy": string,"created_at": string,"default_currency_code": string,"default_invoice_due_days": number,"default_locale": string,"default_tax_rate_id": string | null,"default_timezone": string,"default_trial_days": number,"email_from_address": string,"email_from_name": string,"grace_period_days": number,"id": string,"invoice_number_prefix": string,"logo_url": string | null,"payment_retry_interval_hours": number,"payment_retry_max_attempts": number,"platform_name": string,"setting_key": string,"support_email": string,"support_phone": string | null,"supported_locales": (string)[],"updated_at": string,"updated_by": string | null,"usage_overage_policy": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancellation_policy"?: string,"created_at"?: string,"default_currency_code"?: string,"default_invoice_due_days"?: number,"default_locale"?: string,"default_tax_rate_id"?: string | null,"default_timezone"?: string,"default_trial_days"?: number,"email_from_address"?: string,"email_from_name"?: string,"grace_period_days"?: number,"id"?: string,"invoice_number_prefix"?: string,"logo_url"?: string | null,"payment_retry_interval_hours"?: number,"payment_retry_max_attempts"?: number,"platform_name"?: string,"setting_key"?: string,"support_email"?: string,"support_phone"?: string | null,"supported_locales"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"usage_overage_policy"?: string
                  }
                  Update: {
                    "cancellation_policy"?: string,"created_at"?: string,"default_currency_code"?: string,"default_invoice_due_days"?: number,"default_locale"?: string,"default_tax_rate_id"?: string | null,"default_timezone"?: string,"default_trial_days"?: number,"email_from_address"?: string,"email_from_name"?: string,"grace_period_days"?: number,"id"?: string,"invoice_number_prefix"?: string,"logo_url"?: string | null,"payment_retry_interval_hours"?: number,"payment_retry_max_attempts"?: number,"platform_name"?: string,"setting_key"?: string,"support_email"?: string,"support_phone"?: string | null,"supported_locales"?: (string)[],"updated_at"?: string,"updated_by"?: string | null,"usage_overage_policy"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fk_platform_settings_default_currency"
      columns: ["default_currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "fk_platform_settings_default_tax_rate"
      columns: ["default_tax_rate_id"]
isOneToOne: false
      referencedRelation: "tax_rates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fk_platform_settings_updated_by"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_user_permission_overrides": {
                  Row: {
                    "created_at": string,"effect": string,"expires_at": string | null,"granted_by": string | null,"id": string,"permission_id": string,"platform_user_id": string,"reason": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"effect": string,"expires_at"?: string | null,"granted_by"?: string | null,"id"?: string,"permission_id": string,"platform_user_id": string,"reason": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"effect"?: string,"expires_at"?: string | null,"granted_by"?: string | null,"id"?: string,"permission_id"?: string,"platform_user_id"?: string,"reason"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_user_permission_overrides_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_user_permission_overrides_permission_id_fkey"
      columns: ["permission_id"]
isOneToOne: false
      referencedRelation: "platform_permissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_user_permission_overrides_platform_user_id_fkey"
      columns: ["platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_user_roles": {
                  Row: {
                    "assigned_at": string,"assigned_by": string | null,"id": string,"platform_user_id": string,"role_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"id"?: string,"platform_user_id": string,"role_id": string
                  }
                  Update: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"id"?: string,"platform_user_id"?: string,"role_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_user_roles_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_user_roles_platform_user_id_fkey"
      columns: ["platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_user_roles_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "platform_roles"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_users": {
                  Row: {
                    "auth_user_id": string,"avatar_url": string | null,"created_at": string,"email": string,"full_name": string,"id": string,"is_active": boolean,"last_login_at": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id": string,"avatar_url"?: string | null,"created_at"?: string,"email": string,"full_name": string,"id"?: string,"is_active"?: boolean,"last_login_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "auth_user_id"?: string,"avatar_url"?: string | null,"created_at"?: string,"email"?: string,"full_name"?: string,"id"?: string,"is_active"?: boolean,"last_login_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"product_categories": {
                  Row: {
                    "code": string,"created_at": string,"display_order": number,"id": string,"name": string,"slug": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"display_order"?: number,"id"?: string,"name": string,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"display_order"?: number,"id"?: string,"name"?: string,"slug"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"product_features": {
                  Row: {
                    "created_at": string,"description": string | null,"display_order": number,"icon_name": string | null,"id": string,"is_highlighted": boolean,"product_id": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"display_order"?: number,"icon_name"?: string | null,"id"?: string,"is_highlighted"?: boolean,"product_id": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"display_order"?: number,"icon_name"?: string | null,"id"?: string,"is_highlighted"?: boolean,"product_id"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_features_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_features_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_media": {
                  Row: {
                    "alt_text": string | null,"created_at": string,"display_order": number,"id": string,"media_type": string,"product_id": string,"updated_at": string,"url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alt_text"?: string | null,"created_at"?: string,"display_order"?: number,"id"?: string,"media_type": string,"product_id": string,"updated_at"?: string,"url": string
                  }
                  Update: {
                    "alt_text"?: string | null,"created_at"?: string,"display_order"?: number,"id"?: string,"media_type"?: string,"product_id"?: string,"updated_at"?: string,"url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_media_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_media_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_modules": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"display_order": number,"id": string,"is_core": boolean,"name": string,"product_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"display_order"?: number,"id"?: string,"is_core"?: boolean,"name": string,"product_id": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"display_order"?: number,"id"?: string,"is_core"?: boolean,"name"?: string,"product_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_modules_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_modules_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_screenshots": {
                  Row: {
                    "caption": string | null,"created_at": string,"display_order": number,"id": string,"image_url": string,"product_id": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "caption"?: string | null,"created_at"?: string,"display_order"?: number,"id"?: string,"image_url": string,"product_id": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "caption"?: string | null,"created_at"?: string,"display_order"?: number,"id"?: string,"image_url"?: string,"product_id"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_screenshots_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_screenshots_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_status_history": {
                  Row: {
                    "changed_by": string | null,"created_at": string,"from_status": string | null,"id": string,"product_id": string,"reason": string | null,"to_status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"product_id": string,"reason"?: string | null,"to_status": string
                  }
                  Update: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"product_id"?: string,"reason"?: string | null,"to_status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_status_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_status_history_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_status_history_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"product_versions": {
                  Row: {
                    "created_at": string,"id": string,"is_current": boolean,"product_id": string,"release_notes": string | null,"released_at": string,"updated_at": string,"version_tag": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_current"?: boolean,"product_id": string,"release_notes"?: string | null,"released_at"?: string,"updated_at"?: string,"version_tag": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_current"?: boolean,"product_id"?: string,"release_notes"?: string | null,"released_at"?: string,"updated_at"?: string,"version_tag"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_versions_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_versions_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "category_id": string | null,"code": string,"cover_image_url": string | null,"created_at": string,"deleted_at": string | null,"demo_url": string | null,"detailed_description": string | null,"display_order": number,"docs_url": string | null,"id": string,"is_featured": boolean,"is_public_visible": boolean,"logo_url": string | null,"name": string,"product_type": string,"short_description": string,"slug": string,"status": string,"translations": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id"?: string | null,"code": string,"cover_image_url"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"demo_url"?: string | null,"detailed_description"?: string | null,"display_order"?: number,"docs_url"?: string | null,"id"?: string,"is_featured"?: boolean,"is_public_visible"?: boolean,"logo_url"?: string | null,"name": string,"product_type": string,"short_description": string,"slug": string,"status"?: string,"translations"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "category_id"?: string | null,"code"?: string,"cover_image_url"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"demo_url"?: string | null,"detailed_description"?: string | null,"display_order"?: number,"docs_url"?: string | null,"id"?: string,"is_featured"?: boolean,"is_public_visible"?: boolean,"logo_url"?: string | null,"name"?: string,"product_type"?: string,"short_description"?: string,"slug"?: string,"status"?: string,"translations"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "product_categories"
      referencedColumns: ["id"]
    }
                  ]
                },"public_inquiries": {
                  Row: {
                    "assigned_to": string | null,"company_name": string | null,"created_at": string,"email": string,"full_name": string,"id": string,"inquiry_code": string,"inquiry_type": string,"message": string,"phone": string | null,"source_ip": unknown,"status": string,"subject": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"company_name"?: string | null,"created_at"?: string,"email": string,"full_name": string,"id"?: string,"inquiry_code": string,"inquiry_type": string,"message": string,"phone"?: string | null,"source_ip"?: unknown,"status"?: string,"subject": string,"updated_at"?: string
                  }
                  Update: {
                    "assigned_to"?: string | null,"company_name"?: string | null,"created_at"?: string,"email"?: string,"full_name"?: string,"id"?: string,"inquiry_code"?: string,"inquiry_type"?: string,"message"?: string,"phone"?: string | null,"source_ip"?: unknown,"status"?: string,"subject"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_inquiries_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"public_services": {
                  Row: {
                    "code": string,"created_at": string,"deliverables": NonNullable<Json>,"detailed_description": string | null,"display_order": number,"icon_name": string,"id": string,"is_featured": boolean,"is_public_visible": boolean,"short_description": string,"slug": string,"title": string,"translations": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"deliverables"?: NonNullable<Json>,"detailed_description"?: string | null,"display_order"?: number,"icon_name"?: string,"id"?: string,"is_featured"?: boolean,"is_public_visible"?: boolean,"short_description": string,"slug": string,"title": string,"translations"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"deliverables"?: NonNullable<Json>,"detailed_description"?: string | null,"display_order"?: number,"icon_name"?: string,"id"?: string,"is_featured"?: boolean,"is_public_visible"?: boolean,"short_description"?: string,"slug"?: string,"title"?: string,"translations"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"public_site_settings": {
                  Row: {
                    "about_summary": string,"about_title": string,"brand_name": string,"contact_email": string,"contact_phone": string | null,"created_at": string,"hero_badge": string,"hero_primary_cta_label": string,"hero_secondary_cta_label": string,"hero_subtitle": string,"hero_title": string,"id": string,"office_address": string | null,"seo_description": string,"seo_title": string,"setting_key": string,"shipping_highlight": NonNullable<Json>,"show_public_customers": boolean,"social_links": NonNullable<Json>,"translations": NonNullable<Json>,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "about_summary"?: string,"about_title"?: string,"brand_name"?: string,"contact_email"?: string,"contact_phone"?: string | null,"created_at"?: string,"hero_badge"?: string,"hero_primary_cta_label"?: string,"hero_secondary_cta_label"?: string,"hero_subtitle"?: string,"hero_title"?: string,"id"?: string,"office_address"?: string | null,"seo_description"?: string,"seo_title"?: string,"setting_key"?: string,"shipping_highlight"?: NonNullable<Json>,"show_public_customers"?: boolean,"social_links"?: NonNullable<Json>,"translations"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "about_summary"?: string,"about_title"?: string,"brand_name"?: string,"contact_email"?: string,"contact_phone"?: string | null,"created_at"?: string,"hero_badge"?: string,"hero_primary_cta_label"?: string,"hero_secondary_cta_label"?: string,"hero_subtitle"?: string,"hero_title"?: string,"id"?: string,"office_address"?: string | null,"seo_description"?: string,"seo_title"?: string,"setting_key"?: string,"shipping_highlight"?: NonNullable<Json>,"show_public_customers"?: boolean,"social_links"?: NonNullable<Json>,"translations"?: NonNullable<Json>,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_site_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_limit_buckets": {
                  Row: {
                    "bucket_key": string,"expires_at": string,"hit_count": number,"updated_at": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bucket_key": string,"expires_at": string,"hit_count"?: number,"updated_at"?: string,"window_start"?: string
                  }
                  Update: {
                    "bucket_key"?: string,"expires_at"?: string,"hit_count"?: number,"updated_at"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"refunds": {
                  Row: {
                    "amount": number,"created_at": string,"currency_code": string,"external_refund_id": string | null,"id": string,"invoice_id": string | null,"payment_id": string,"processed_at": string | null,"processed_by": string | null,"reason": string,"refund_number": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"currency_code": string,"external_refund_id"?: string | null,"id"?: string,"invoice_id"?: string | null,"payment_id": string,"processed_at"?: string | null,"processed_by"?: string | null,"reason": string,"refund_number": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"currency_code"?: string,"external_refund_id"?: string | null,"id"?: string,"invoice_id"?: string | null,"payment_id"?: string,"processed_at"?: string | null,"processed_by"?: string | null,"reason"?: string,"refund_number"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "refunds_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "refunds_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "refunds_processed_by_fkey"
      columns: ["processed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_cancellations": {
                  Row: {
                    "cancel_mode": string,"created_at": string,"effective_at": string,"id": string,"reason_code": string | null,"reason_note": string | null,"requested_by": string | null,"subscription_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_mode": string,"created_at"?: string,"effective_at": string,"id"?: string,"reason_code"?: string | null,"reason_note"?: string | null,"requested_by"?: string | null,"subscription_id": string,"updated_at"?: string
                  }
                  Update: {
                    "cancel_mode"?: string,"created_at"?: string,"effective_at"?: string,"id"?: string,"reason_code"?: string | null,"reason_note"?: string | null,"requested_by"?: string | null,"subscription_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_cancellations_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_cancellations_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_changes": {
                  Row: {
                    "change_type": string,"created_at": string,"created_by": string | null,"effective_at": string,"from_plan_version_id": string | null,"id": string,"proration_amount": number,"subscription_id": string,"to_plan_version_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "change_type": string,"created_at"?: string,"created_by"?: string | null,"effective_at": string,"from_plan_version_id"?: string | null,"id"?: string,"proration_amount"?: number,"subscription_id": string,"to_plan_version_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "change_type"?: string,"created_at"?: string,"created_by"?: string | null,"effective_at"?: string,"from_plan_version_id"?: string | null,"id"?: string,"proration_amount"?: number,"subscription_id"?: string,"to_plan_version_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_changes_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_changes_from_plan_version_id_fkey"
      columns: ["from_plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_changes_from_plan_version_id_fkey"
      columns: ["from_plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    },{
      foreignKeyName: "subscription_changes_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_changes_to_plan_version_id_fkey"
      columns: ["to_plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_changes_to_plan_version_id_fkey"
      columns: ["to_plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    }
                  ]
                },"subscription_discounts": {
                  Row: {
                    "coupon_id": string | null,"created_at": string,"discount_type": string,"discount_value": number,"ends_at": string | null,"id": string,"starts_at": string,"subscription_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "coupon_id"?: string | null,"created_at"?: string,"discount_type": string,"discount_value": number,"ends_at"?: string | null,"id"?: string,"starts_at"?: string,"subscription_id": string,"updated_at"?: string
                  }
                  Update: {
                    "coupon_id"?: string | null,"created_at"?: string,"discount_type"?: string,"discount_value"?: number,"ends_at"?: string | null,"id"?: string,"starts_at"?: string,"subscription_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fk_subscription_discounts_coupon_id"
      columns: ["coupon_id"]
isOneToOne: false
      referencedRelation: "coupons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_discounts_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_history": {
                  Row: {
                    "changed_by": string | null,"created_at": string,"from_status": string | null,"id": string,"note": string | null,"subscription_id": string,"to_status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"note"?: string | null,"subscription_id": string,"to_status": string
                  }
                  Update: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"note"?: string | null,"subscription_id"?: string,"to_status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_history_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_items": {
                  Row: {
                    "addon_id": string | null,"created_at": string,"id": string,"is_active": boolean,"item_type": string,"quantity": number,"subscription_id": string,"unit_amount": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "addon_id"?: string | null,"created_at"?: string,"id"?: string,"is_active"?: boolean,"item_type": string,"quantity"?: number,"subscription_id": string,"unit_amount": number,"updated_at"?: string
                  }
                  Update: {
                    "addon_id"?: string | null,"created_at"?: string,"id"?: string,"is_active"?: boolean,"item_type"?: string,"quantity"?: number,"subscription_id"?: string,"unit_amount"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_items_addon_id_fkey"
      columns: ["addon_id"]
isOneToOne: false
      referencedRelation: "plan_addons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_items_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_pauses": {
                  Row: {
                    "created_at": string,"id": string,"paused_at": string,"paused_by": string | null,"reason": string | null,"resume_scheduled_at": string | null,"resumed_at": string | null,"subscription_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"paused_at"?: string,"paused_by"?: string | null,"reason"?: string | null,"resume_scheduled_at"?: string | null,"resumed_at"?: string | null,"subscription_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"paused_at"?: string,"paused_by"?: string | null,"reason"?: string | null,"resume_scheduled_at"?: string | null,"resumed_at"?: string | null,"subscription_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_pauses_paused_by_fkey"
      columns: ["paused_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_pauses_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    }
                  ]
                },"subscription_schedules": {
                  Row: {
                    "created_at": string,"id": string,"scheduled_effective_at": string,"status": string,"subscription_id": string,"target_billing_interval_code": string,"target_plan_version_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"scheduled_effective_at": string,"status"?: string,"subscription_id": string,"target_billing_interval_code": string,"target_plan_version_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"scheduled_effective_at"?: string,"status"?: string,"subscription_id"?: string,"target_billing_interval_code"?: string,"target_plan_version_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_schedules_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_schedules_target_billing_interval_code_fkey"
      columns: ["target_billing_interval_code"]
isOneToOne: false
      referencedRelation: "billing_intervals"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "subscription_schedules_target_plan_version_id_fkey"
      columns: ["target_plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscription_schedules_target_plan_version_id_fkey"
      columns: ["target_plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    }
                  ]
                },"subscription_trials": {
                  Row: {
                    "converted_at": string | null,"created_at": string,"expired_at": string | null,"id": string,"subscription_id": string,"trial_ends_at": string,"trial_starts_at": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "converted_at"?: string | null,"created_at"?: string,"expired_at"?: string | null,"id"?: string,"subscription_id": string,"trial_ends_at": string,"trial_starts_at": string,"updated_at"?: string
                  }
                  Update: {
                    "converted_at"?: string | null,"created_at"?: string,"expired_at"?: string | null,"id"?: string,"subscription_id"?: string,"trial_ends_at"?: string,"trial_starts_at"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_trials_subscription_id_fkey"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    }
                  ]
                },"subscriptions": {
                  Row: {
                    "billing_interval_code": string,"cancel_at_period_end": boolean,"cancelled_at": string | null,"created_at": string,"currency_code": string,"current_period_end": string,"current_period_start": string,"ended_at": string | null,"grace_until": string | null,"id": string,"is_primary": boolean,"plan_id": string,"plan_version_id": string,"proration_behavior": string,"status": string,"tenant_id": string,"trial_end_at": string | null,"trial_start_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_interval_code": string,"cancel_at_period_end"?: boolean,"cancelled_at"?: string | null,"created_at"?: string,"currency_code": string,"current_period_end": string,"current_period_start": string,"ended_at"?: string | null,"grace_until"?: string | null,"id"?: string,"is_primary"?: boolean,"plan_id": string,"plan_version_id": string,"proration_behavior"?: string,"status": string,"tenant_id": string,"trial_end_at"?: string | null,"trial_start_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "billing_interval_code"?: string,"cancel_at_period_end"?: boolean,"cancelled_at"?: string | null,"created_at"?: string,"currency_code"?: string,"current_period_end"?: string,"current_period_start"?: string,"ended_at"?: string | null,"grace_until"?: string | null,"id"?: string,"is_primary"?: boolean,"plan_id"?: string,"plan_version_id"?: string,"proration_behavior"?: string,"status"?: string,"tenant_id"?: string,"trial_end_at"?: string | null,"trial_start_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscriptions_billing_interval_code_fkey"
      columns: ["billing_interval_code"]
isOneToOne: false
      referencedRelation: "billing_intervals"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "subscriptions_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "subscriptions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    },{
      foreignKeyName: "subscriptions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "subscriptions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"support_assignments": {
                  Row: {
                    "assigned_by": string | null,"created_at": string,"from_platform_user_id": string | null,"id": string,"note": string | null,"ticket_id": string,"to_platform_user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_by"?: string | null,"created_at"?: string,"from_platform_user_id"?: string | null,"id"?: string,"note"?: string | null,"ticket_id": string,"to_platform_user_id"?: string | null
                  }
                  Update: {
                    "assigned_by"?: string | null,"created_at"?: string,"from_platform_user_id"?: string | null,"id"?: string,"note"?: string | null,"ticket_id"?: string,"to_platform_user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_assignments_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_assignments_from_platform_user_id_fkey"
      columns: ["from_platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_assignments_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_assignments_to_platform_user_id_fkey"
      columns: ["to_platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"support_categories": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"display_order": number,"id": string,"is_active": boolean,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"display_order"?: number,"id"?: string,"is_active"?: boolean,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_priorities": {
                  Row: {
                    "code": string,"color_token": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"severity_rank": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"color_token"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"severity_rank"?: number,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"color_token"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"severity_rank"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"support_sla_policies": {
                  Row: {
                    "code": string,"created_at": string,"first_response_minutes": number,"id": string,"is_active": boolean,"name": string,"priority_id": string,"resolution_minutes": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"first_response_minutes": number,"id"?: string,"is_active"?: boolean,"name": string,"priority_id": string,"resolution_minutes": number,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"first_response_minutes"?: number,"id"?: string,"is_active"?: boolean,"name"?: string,"priority_id"?: string,"resolution_minutes"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_sla_policies_priority_id_fkey"
      columns: ["priority_id"]
isOneToOne: true
      referencedRelation: "support_priorities"
      referencedColumns: ["id"]
    }
                  ]
                },"support_ticket_attachments": {
                  Row: {
                    "byte_size": number,"created_at": string,"file_name": string,"id": string,"message_id": string | null,"mime_type": string,"storage_path": string,"ticket_id": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "byte_size": number,"created_at"?: string,"file_name": string,"id"?: string,"message_id"?: string | null,"mime_type": string,"storage_path": string,"ticket_id": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "byte_size"?: number,"created_at"?: string,"file_name"?: string,"id"?: string,"message_id"?: string | null,"mime_type"?: string,"storage_path"?: string,"ticket_id"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_ticket_attachments_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "support_ticket_messages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_ticket_attachments_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_ticket_attachments_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"support_ticket_messages": {
                  Row: {
                    "author_name": string,"author_platform_user_id": string | null,"author_type": string,"body": string,"created_at": string,"id": string,"is_internal_note": boolean,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_name": string,"author_platform_user_id"?: string | null,"author_type": string,"body": string,"created_at"?: string,"id"?: string,"is_internal_note"?: boolean,"ticket_id": string
                  }
                  Update: {
                    "author_name"?: string,"author_platform_user_id"?: string | null,"author_type"?: string,"body"?: string,"created_at"?: string,"id"?: string,"is_internal_note"?: boolean,"ticket_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_ticket_messages_author_platform_user_id_fkey"
      columns: ["author_platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_ticket_messages_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "support_tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"support_tickets": {
                  Row: {
                    "assigned_to": string | null,"category_id": string,"closed_at": string | null,"created_at": string,"created_by": string | null,"first_responded_at": string | null,"first_response_due_at": string | null,"id": string,"priority_id": string,"requester_email": string,"requester_name": string,"resolution_due_at": string | null,"resolved_at": string | null,"sla_breached": boolean,"sla_policy_id": string | null,"status": string,"subject": string,"tenant_id": string | null,"ticket_number": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"category_id": string,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"first_responded_at"?: string | null,"first_response_due_at"?: string | null,"id"?: string,"priority_id": string,"requester_email": string,"requester_name": string,"resolution_due_at"?: string | null,"resolved_at"?: string | null,"sla_breached"?: boolean,"sla_policy_id"?: string | null,"status"?: string,"subject": string,"tenant_id"?: string | null,"ticket_number": string,"updated_at"?: string
                  }
                  Update: {
                    "assigned_to"?: string | null,"category_id"?: string,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"first_responded_at"?: string | null,"first_response_due_at"?: string | null,"id"?: string,"priority_id"?: string,"requester_email"?: string,"requester_name"?: string,"resolution_due_at"?: string | null,"resolved_at"?: string | null,"sla_breached"?: boolean,"sla_policy_id"?: string | null,"status"?: string,"subject"?: string,"tenant_id"?: string | null,"ticket_number"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_tickets_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "support_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_priority_id_fkey"
      columns: ["priority_id"]
isOneToOne: false
      referencedRelation: "support_priorities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_sla_policy_id_fkey"
      columns: ["sla_policy_id"]
isOneToOne: false
      referencedRelation: "support_sla_policies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tax_jurisdictions": {
                  Row: {
                    "code": string,"country_id": string | null,"created_at": string,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"country_id"?: string | null,"created_at"?: string,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"country_id"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tax_jurisdictions_country_id_fkey"
      columns: ["country_id"]
isOneToOne: false
      referencedRelation: "countries"
      referencedColumns: ["id"]
    }
                  ]
                },"tax_rates": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"is_active": boolean,"is_inclusive": boolean,"jurisdiction_id": string,"name": string,"rate_percent": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"is_inclusive"?: boolean,"jurisdiction_id": string,"name": string,"rate_percent": number,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"is_inclusive"?: boolean,"jurisdiction_id"?: string,"name"?: string,"rate_percent"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tax_rates_jurisdiction_id_fkey"
      columns: ["jurisdiction_id"]
isOneToOne: false
      referencedRelation: "tax_jurisdictions"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_addons": {
                  Row: {
                    "addon_id": string,"created_at": string,"id": string,"quantity": number,"status": string,"subscription_id": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "addon_id": string,"created_at"?: string,"id"?: string,"quantity"?: number,"status"?: string,"subscription_id"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "addon_id"?: string,"created_at"?: string,"id"?: string,"quantity"?: number,"status"?: string,"subscription_id"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fk_tenant_addons_subscription_id"
      columns: ["subscription_id"]
isOneToOne: false
      referencedRelation: "subscriptions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_addons_addon_id_fkey"
      columns: ["addon_id"]
isOneToOne: false
      referencedRelation: "plan_addons"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_addons_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_addons_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_business_activities": {
                  Row: {
                    "business_activity_id": string,"created_at": string,"is_primary": boolean,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_activity_id": string,"created_at"?: string,"is_primary"?: boolean,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "business_activity_id"?: string,"created_at"?: string,"is_primary"?: boolean,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_business_activities_business_activity_id_fkey"
      columns: ["business_activity_id"]
isOneToOne: false
      referencedRelation: "business_activities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_business_activities_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_business_activities_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_contacts": {
                  Row: {
                    "created_at": string,"email": string,"full_name": string,"id": string,"is_billing_contact": boolean,"is_primary_owner": boolean,"is_technical_contact": boolean,"phone": string | null,"role_title": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"full_name": string,"id"?: string,"is_billing_contact"?: boolean,"is_primary_owner"?: boolean,"is_technical_contact"?: boolean,"phone"?: string | null,"role_title"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"full_name"?: string,"id"?: string,"is_billing_contact"?: boolean,"is_primary_owner"?: boolean,"is_technical_contact"?: boolean,"phone"?: string | null,"role_title"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_contacts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_contacts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_data_exports": {
                  Row: {
                    "created_at": string,"expires_at": string | null,"id": string,"requested_by": string | null,"status": string,"storage_path": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at"?: string | null,"id"?: string,"requested_by"?: string | null,"status"?: string,"storage_path"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string | null,"id"?: string,"requested_by"?: string | null,"status"?: string,"storage_path"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_data_exports_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_data_exports_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_data_exports_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_deletion_requests": {
                  Row: {
                    "created_at": string,"id": string,"reason": string,"requested_by": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"scheduled_for": string | null,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"reason": string,"requested_by"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"scheduled_for"?: string | null,"status"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"reason"?: string,"requested_by"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"scheduled_for"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_deletion_requests_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_deletion_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_deletion_requests_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_deletion_requests_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_deployments": {
                  Row: {
                    "created_at": string,"database_ref": string | null,"deployment_mode": string,"external_company_id": number | null,"id": string,"last_error": string | null,"provision_status": string,"provisioned_at": string | null,"schema_name": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"database_ref"?: string | null,"deployment_mode"?: string,"external_company_id"?: number | null,"id"?: string,"last_error"?: string | null,"provision_status"?: string,"provisioned_at"?: string | null,"schema_name"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"database_ref"?: string | null,"deployment_mode"?: string,"external_company_id"?: number | null,"id"?: string,"last_error"?: string | null,"provision_status"?: string,"provisioned_at"?: string | null,"schema_name"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_deployments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_deployments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_domains": {
                  Row: {
                    "created_at": string,"domain": string,"id": string,"is_primary": boolean,"tenant_id": string,"updated_at": string,"verification_status": string,"verified_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"domain": string,"id"?: string,"is_primary"?: boolean,"tenant_id": string,"updated_at"?: string,"verification_status"?: string,"verified_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"domain"?: string,"id"?: string,"is_primary"?: boolean,"tenant_id"?: string,"updated_at"?: string,"verification_status"?: string,"verified_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_domains_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_domains_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_entitlement_overrides": {
                  Row: {
                    "created_at": string,"expires_at": string | null,"feature_id": string,"granted_by": string,"id": string,"override_is_enabled": boolean | null,"override_is_unlimited": boolean | null,"override_limit_value": number | null,"reason": string,"revoked_at": string | null,"starts_at": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at"?: string | null,"feature_id": string,"granted_by": string,"id"?: string,"override_is_enabled"?: boolean | null,"override_is_unlimited"?: boolean | null,"override_limit_value"?: number | null,"reason": string,"revoked_at"?: string | null,"starts_at"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string | null,"feature_id"?: string,"granted_by"?: string,"id"?: string,"override_is_enabled"?: boolean | null,"override_is_unlimited"?: boolean | null,"override_limit_value"?: number | null,"reason"?: string,"revoked_at"?: string | null,"starts_at"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_entitlement_overrides_feature_id_fkey"
      columns: ["feature_id"]
isOneToOne: false
      referencedRelation: "features"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_entitlement_overrides_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_entitlement_overrides_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_entitlement_overrides_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_entitlements": {
                  Row: {
                    "created_at": string,"feature_code": string,"feature_id": string,"id": string,"is_enabled": boolean,"is_unlimited": boolean,"limit_value": number | null,"resolved_at": string,"source": string,"tenant_id": string,"tier_value": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"feature_code": string,"feature_id": string,"id"?: string,"is_enabled"?: boolean,"is_unlimited"?: boolean,"limit_value"?: number | null,"resolved_at"?: string,"source": string,"tenant_id": string,"tier_value"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"feature_code"?: string,"feature_id"?: string,"id"?: string,"is_enabled"?: boolean,"is_unlimited"?: boolean,"limit_value"?: number | null,"resolved_at"?: string,"source"?: string,"tenant_id"?: string,"tier_value"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_entitlements_feature_id_fkey"
      columns: ["feature_id"]
isOneToOne: false
      referencedRelation: "features"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_entitlements_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_entitlements_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_metadata": {
                  Row: {
                    "created_at": string,"id": string,"meta_key": string,"meta_value": NonNullable<Json>,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"meta_key": string,"meta_value"?: NonNullable<Json>,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"meta_key"?: string,"meta_value"?: NonNullable<Json>,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_metadata_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_metadata_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_onboarding_steps": {
                  Row: {
                    "completed_at": string | null,"completed_by": string | null,"created_at": string,"id": string,"status": string,"step_code": string,"step_order": number,"tenant_id": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"id"?: string,"status"?: string,"step_code": string,"step_order"?: number,"tenant_id": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"id"?: string,"status"?: string,"step_code"?: string,"step_order"?: number,"tenant_id"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_onboarding_steps_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_onboarding_steps_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_onboarding_steps_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_payment_methods": {
                  Row: {
                    "created_at": string,"expiry_month": number | null,"expiry_year": number | null,"id": string,"is_active": boolean,"is_default": boolean,"masked_label": string,"payment_method_id": string,"provider_id": string,"provider_token_ref": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expiry_month"?: number | null,"expiry_year"?: number | null,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"masked_label": string,"payment_method_id": string,"provider_id": string,"provider_token_ref"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"expiry_month"?: number | null,"expiry_year"?: number | null,"id"?: string,"is_active"?: boolean,"is_default"?: boolean,"masked_label"?: string,"payment_method_id"?: string,"provider_id"?: string,"provider_token_ref"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_payment_methods_payment_method_id_fkey"
      columns: ["payment_method_id"]
isOneToOne: false
      referencedRelation: "payment_methods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_payment_methods_provider_id_fkey"
      columns: ["provider_id"]
isOneToOne: false
      referencedRelation: "payment_providers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_payment_methods_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_payment_methods_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_product_modules": {
                  Row: {
                    "created_at": string,"id": string,"is_enabled": boolean,"product_module_id": string,"tenant_product_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_enabled"?: boolean,"product_module_id": string,"tenant_product_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_enabled"?: boolean,"product_module_id"?: string,"tenant_product_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_product_modules_product_module_id_fkey"
      columns: ["product_module_id"]
isOneToOne: false
      referencedRelation: "product_modules"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_product_modules_tenant_product_id_fkey"
      columns: ["tenant_product_id"]
isOneToOne: false
      referencedRelation: "tenant_products"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_products": {
                  Row: {
                    "created_at": string,"enabled_at": string | null,"id": string,"product_id": string,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"enabled_at"?: string | null,"id"?: string,"product_id": string,"status"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"enabled_at"?: string | null,"id"?: string,"product_id"?: string,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_products_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_products_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_products_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_products_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_registration_attachments": {
                  Row: {
                    "byte_size": number,"created_at": string,"file_name": string,"id": string,"mime_type": string,"request_id": string,"storage_path": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "byte_size": number,"created_at"?: string,"file_name": string,"id"?: string,"mime_type": string,"request_id": string,"storage_path": string,"updated_at"?: string
                  }
                  Update: {
                    "byte_size"?: number,"created_at"?: string,"file_name"?: string,"id"?: string,"mime_type"?: string,"request_id"?: string,"storage_path"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_registration_attachments_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "tenant_registration_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_registration_request_activities": {
                  Row: {
                    "business_activity_id": string,"created_at": string,"request_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_activity_id": string,"created_at"?: string,"request_id": string
                  }
                  Update: {
                    "business_activity_id"?: string,"created_at"?: string,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_registration_request_activitie_business_activity_id_fkey"
      columns: ["business_activity_id"]
isOneToOne: false
      referencedRelation: "business_activities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_registration_request_activities_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "tenant_registration_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_registration_request_history": {
                  Row: {
                    "changed_by": string | null,"created_at": string,"from_status": string | null,"id": string,"note": string | null,"request_id": string,"to_status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"note"?: string | null,"request_id": string,"to_status": string
                  }
                  Update: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"note"?: string | null,"request_id"?: string,"to_status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_registration_request_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_registration_request_history_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "tenant_registration_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_registration_request_products": {
                  Row: {
                    "created_at": string,"product_id": string,"request_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"product_id": string,"request_id": string
                  }
                  Update: {
                    "created_at"?: string,"product_id"?: string,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fk_reg_req_products_product_id"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fk_reg_req_products_product_id"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_registration_request_products_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "tenant_registration_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_registration_requests": {
                  Row: {
                    "additional_notes": string | null,"approved_tenant_id": string | null,"company_name": string,"contact_name": string,"country_id": string | null,"created_at": string,"desired_plan_id": string | null,"email": string,"employee_count_range": string | null,"first_name": string | null,"id": string,"last_name": string | null,"phone": string,"rejection_reason": string | null,"request_code": string,"reviewed_at": string | null,"reviewed_by": string | null,"source_ip": unknown,"status": string,"tenant_schema_name": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "additional_notes"?: string | null,"approved_tenant_id"?: string | null,"company_name": string,"contact_name": string,"country_id"?: string | null,"created_at"?: string,"desired_plan_id"?: string | null,"email": string,"employee_count_range"?: string | null,"first_name"?: string | null,"id"?: string,"last_name"?: string | null,"phone": string,"rejection_reason"?: string | null,"request_code": string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"source_ip"?: unknown,"status"?: string,"tenant_schema_name"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "additional_notes"?: string | null,"approved_tenant_id"?: string | null,"company_name"?: string,"contact_name"?: string,"country_id"?: string | null,"created_at"?: string,"desired_plan_id"?: string | null,"email"?: string,"employee_count_range"?: string | null,"first_name"?: string | null,"id"?: string,"last_name"?: string | null,"phone"?: string,"rejection_reason"?: string | null,"request_code"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"source_ip"?: unknown,"status"?: string,"tenant_schema_name"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fk_reg_requests_desired_plan_id"
      columns: ["desired_plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fk_reg_requests_desired_plan_id"
      columns: ["desired_plan_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_registration_requests_approved_tenant_id_fkey"
      columns: ["approved_tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_registration_requests_approved_tenant_id_fkey"
      columns: ["approved_tenant_id"]
isOneToOne: true
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_registration_requests_country_id_fkey"
      columns: ["country_id"]
isOneToOne: false
      referencedRelation: "countries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_registration_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_settings": {
                  Row: {
                    "allow_marketing_showcase": boolean,"auto_renew_enabled": boolean,"created_at": string,"expiry_warning_days": (number)[],"invoice_email": string | null,"locale": string,"notify_staff_operational_alerts": boolean,"overage_policy_override": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_marketing_showcase"?: boolean,"auto_renew_enabled"?: boolean,"created_at"?: string,"expiry_warning_days"?: (number)[],"invoice_email"?: string | null,"locale"?: string,"notify_staff_operational_alerts"?: boolean,"overage_policy_override"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "allow_marketing_showcase"?: boolean,"auto_renew_enabled"?: boolean,"created_at"?: string,"expiry_warning_days"?: (number)[],"invoice_email"?: string | null,"locale"?: string,"notify_staff_operational_alerts"?: boolean,"overage_policy_override"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_settings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_settings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_status_history": {
                  Row: {
                    "changed_by": string | null,"created_at": string,"from_status": string | null,"id": string,"reason": string | null,"tenant_id": string,"to_status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"reason"?: string | null,"tenant_id": string,"to_status": string
                  }
                  Update: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"reason"?: string | null,"tenant_id"?: string,"to_status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_status_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_status_history_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_status_history_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_support_sessions": {
                  Row: {
                    "access_level": string,"created_at": string,"expires_at": string,"id": string,"platform_user_id": string,"reason": string,"revoked_at": string | null,"target_tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "access_level"?: string,"created_at"?: string,"expires_at": string,"id"?: string,"platform_user_id": string,"reason": string,"revoked_at"?: string | null,"target_tenant_id": string
                  }
                  Update: {
                    "access_level"?: string,"created_at"?: string,"expires_at"?: string,"id"?: string,"platform_user_id"?: string,"reason"?: string,"revoked_at"?: string | null,"target_tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_support_sessions_platform_user_id_fkey"
      columns: ["platform_user_id"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_support_sessions_target_tenant_id_fkey"
      columns: ["target_tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_support_sessions_target_tenant_id_fkey"
      columns: ["target_tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_usage_balances": {
                  Row: {
                    "created_at": string,"id": string,"included_remaining": number,"metric_id": string,"overage_accrued": number,"period_end": string,"period_start": string,"prepaid_remaining": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"included_remaining"?: number,"metric_id": string,"overage_accrued"?: number,"period_end": string,"period_start": string,"prepaid_remaining"?: number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"included_remaining"?: number,"metric_id"?: string,"overage_accrued"?: number,"period_end"?: string,"period_start"?: string,"prepaid_remaining"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_usage_balances_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_usage_balances_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_usage_balances_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_usage_packages": {
                  Row: {
                    "created_at": string,"currency_code": string,"expires_at": string | null,"id": string,"metric_id": string,"package_name": string,"price_paid": number,"purchased_units": number,"remaining_units": number,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency_code": string,"expires_at"?: string | null,"id"?: string,"metric_id": string,"package_name": string,"price_paid"?: number,"purchased_units": number,"remaining_units": number,"status"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"currency_code"?: string,"expires_at"?: string | null,"id"?: string,"metric_id"?: string,"package_name"?: string,"price_paid"?: number,"purchased_units"?: number,"remaining_units"?: number,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_usage_packages_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "tenant_usage_packages_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_usage_packages_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_usage_packages_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_usage_transactions": {
                  Row: {
                    "created_at": string,"id": string,"metric_id": string,"reference_id": string | null,"tenant_id": string,"transaction_type": string,"units_delta": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"metric_id": string,"reference_id"?: string | null,"tenant_id": string,"transaction_type": string,"units_delta": number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"metric_id"?: string,"reference_id"?: string | null,"tenant_id"?: string,"transaction_type"?: string,"units_delta"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_usage_transactions_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_usage_transactions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_usage_transactions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_users": {
                  Row: {
                    "auth_user_id": string,"created_at": string,"email": string,"external_employee_id": number | null,"id": string,"parent_tenant_id": string,"status": string,"updated_at": string,"user_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id": string,"created_at"?: string,"email": string,"external_employee_id"?: number | null,"id"?: string,"parent_tenant_id": string,"status"?: string,"updated_at"?: string,"user_type": string
                  }
                  Update: {
                    "auth_user_id"?: string,"created_at"?: string,"email"?: string,"external_employee_id"?: number | null,"id"?: string,"parent_tenant_id"?: string,"status"?: string,"updated_at"?: string,"user_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_users_parent_tenant_id_fkey"
      columns: ["parent_tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenant_users_parent_tenant_id_fkey"
      columns: ["parent_tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"tenants": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"city": string | null,"company_name": string,"country_id": string | null,"created_at": string,"default_currency_code": string,"deleted_at": string | null,"email": string,"id": string,"is_public_reference": boolean,"legal_name": string,"logo_url": string | null,"owner_auth_user_id": string | null,"owner_email": string | null,"owner_name": string | null,"phone": string | null,"postal_code": string | null,"public_reference_approved_at": string | null,"public_reference_approved_by": string | null,"public_reference_opted_out": boolean,"public_website_url": string | null,"registered_at": string,"slug": string,"status": string,"tax_registration_number": string | null,"tenant_code": string,"tenant_schema_name": string | null,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"company_name": string,"country_id"?: string | null,"created_at"?: string,"default_currency_code"?: string,"deleted_at"?: string | null,"email": string,"id"?: string,"is_public_reference"?: boolean,"legal_name": string,"logo_url"?: string | null,"owner_auth_user_id"?: string | null,"owner_email"?: string | null,"owner_name"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"public_reference_approved_at"?: string | null,"public_reference_approved_by"?: string | null,"public_reference_opted_out"?: boolean,"public_website_url"?: string | null,"registered_at"?: string,"slug": string,"status"?: string,"tax_registration_number"?: string | null,"tenant_code": string,"tenant_schema_name"?: string | null,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"company_name"?: string,"country_id"?: string | null,"created_at"?: string,"default_currency_code"?: string,"deleted_at"?: string | null,"email"?: string,"id"?: string,"is_public_reference"?: boolean,"legal_name"?: string,"logo_url"?: string | null,"owner_auth_user_id"?: string | null,"owner_email"?: string | null,"owner_name"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"public_reference_approved_at"?: string | null,"public_reference_approved_by"?: string | null,"public_reference_opted_out"?: boolean,"public_website_url"?: string | null,"registered_at"?: string,"slug"?: string,"status"?: string,"tax_registration_number"?: string | null,"tenant_code"?: string,"tenant_schema_name"?: string | null,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenants_country_id_fkey"
      columns: ["country_id"]
isOneToOne: false
      referencedRelation: "countries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tenants_default_currency_code_fkey"
      columns: ["default_currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "tenants_public_reference_approved_by_fkey"
      columns: ["public_reference_approved_by"]
isOneToOne: false
      referencedRelation: "platform_users"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_aggregations": {
                  Row: {
                    "created_at": string,"id": string,"included_quantity": number,"invoice_id": string | null,"metric_id": string,"overage_amount": number,"overage_quantity": number,"period_end": string,"period_start": string,"prepaid_used_quantity": number,"tenant_id": string,"total_quantity": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"included_quantity"?: number,"invoice_id"?: string | null,"metric_id": string,"overage_amount"?: number,"overage_quantity"?: number,"period_end": string,"period_start": string,"prepaid_used_quantity"?: number,"tenant_id": string,"total_quantity"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"included_quantity"?: number,"invoice_id"?: string | null,"metric_id"?: string,"overage_amount"?: number,"overage_quantity"?: number,"period_end"?: string,"period_start"?: string,"prepaid_used_quantity"?: number,"tenant_id"?: string,"total_quantity"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_aggregations_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_aggregations_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_aggregations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_aggregations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_alerts": {
                  Row: {
                    "created_at": string,"id": string,"metric_id": string,"notification_id": string | null,"period_start": string,"tenant_id": string,"threshold_percent": number,"triggered_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"metric_id": string,"notification_id"?: string | null,"period_start": string,"tenant_id": string,"threshold_percent": number,"triggered_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"metric_id"?: string,"notification_id"?: string | null,"period_start"?: string,"tenant_id"?: string,"threshold_percent"?: number,"triggered_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_alerts_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_alerts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_alerts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_events": {
                  Row: {
                    "created_at": string,"id": string,"idempotency_key": string,"metadata": NonNullable<Json>,"metric_id": string,"occurred_at": string,"product_id": string | null,"quantity": number,"source_system": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"idempotency_key": string,"metadata"?: NonNullable<Json>,"metric_id": string,"occurred_at": string,"product_id"?: string | null,"quantity": number,"source_system": string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"idempotency_key"?: string,"metadata"?: NonNullable<Json>,"metric_id"?: string,"occurred_at"?: string,"product_id"?: string | null,"quantity"?: number,"source_system"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_events_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_events_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_events_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_limits": {
                  Row: {
                    "created_at": string,"enforcement_mode": string,"hard_limit": number | null,"id": string,"metric_id": string,"soft_alert_thresholds": (number)[],"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"enforcement_mode"?: string,"hard_limit"?: number | null,"id"?: string,"metric_id": string,"soft_alert_thresholds"?: (number)[],"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"enforcement_mode"?: string,"hard_limit"?: number | null,"id"?: string,"metric_id"?: string,"soft_alert_thresholds"?: (number)[],"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_limits_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_limits_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_limits_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_metrics": {
                  Row: {
                    "aggregation_method": string,"code": string,"created_at": string,"id": string,"is_active": boolean,"name": string,"product_id": string | null,"unit_label": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "aggregation_method"?: string,"code": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"product_id"?: string | null,"unit_label": string,"updated_at"?: string
                  }
                  Update: {
                    "aggregation_method"?: string,"code"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"product_id"?: string | null,"unit_label"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_metrics_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_metrics_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "v_public_products"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_overages": {
                  Row: {
                    "aggregation_id": string,"billed_invoice_id": string | null,"created_at": string,"currency_code": string,"id": string,"metric_id": string,"overage_quantity": number,"tenant_id": string,"total_amount": number,"unit_price": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "aggregation_id": string,"billed_invoice_id"?: string | null,"created_at"?: string,"currency_code": string,"id"?: string,"metric_id": string,"overage_quantity"?: number,"tenant_id": string,"total_amount"?: number,"unit_price"?: number,"updated_at"?: string
                  }
                  Update: {
                    "aggregation_id"?: string,"billed_invoice_id"?: string | null,"created_at"?: string,"currency_code"?: string,"id"?: string,"metric_id"?: string,"overage_quantity"?: number,"tenant_id"?: string,"total_amount"?: number,"unit_price"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_overages_aggregation_id_fkey"
      columns: ["aggregation_id"]
isOneToOne: true
      referencedRelation: "usage_aggregations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_overages_billed_invoice_id_fkey"
      columns: ["billed_invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_overages_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "usage_overages_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_overages_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_overages_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_pricing_rules": {
                  Row: {
                    "created_at": string,"currency_code": string,"enforcement_mode": string,"id": string,"included_quantity": number,"is_active": boolean,"metric_id": string,"overage_block_size": number,"overage_unit_price": number,"plan_version_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency_code": string,"enforcement_mode"?: string,"id"?: string,"included_quantity"?: number,"is_active"?: boolean,"metric_id": string,"overage_block_size"?: number,"overage_unit_price"?: number,"plan_version_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"currency_code"?: string,"enforcement_mode"?: string,"id"?: string,"included_quantity"?: number,"is_active"?: boolean,"metric_id"?: string,"overage_block_size"?: number,"overage_unit_price"?: number,"plan_version_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_pricing_rules_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "usage_pricing_rules_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_pricing_rules_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "plan_versions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_pricing_rules_plan_version_id_fkey"
      columns: ["plan_version_id"]
isOneToOne: false
      referencedRelation: "v_public_plans"
      referencedColumns: ["active_version_id"]
    }
                  ]
                },"usage_records": {
                  Row: {
                    "billable_quantity": number,"created_at": string,"currency_code": string,"id": string,"metric_id": string,"period_end": string,"period_start": string,"rated_amount": number,"tenant_id": string,"usage_event_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billable_quantity"?: number,"created_at"?: string,"currency_code": string,"id"?: string,"metric_id": string,"period_end": string,"period_start": string,"rated_amount"?: number,"tenant_id": string,"usage_event_id": string
                  }
                  Update: {
                    "billable_quantity"?: number,"created_at"?: string,"currency_code"?: string,"id"?: string,"metric_id"?: string,"period_end"?: string,"period_start"?: string,"rated_amount"?: number,"tenant_id"?: string,"usage_event_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_records_currency_code_fkey"
      columns: ["currency_code"]
isOneToOne: false
      referencedRelation: "currencies"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "usage_records_metric_id_fkey"
      columns: ["metric_id"]
isOneToOne: false
      referencedRelation: "usage_metrics"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "v_public_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "usage_records_usage_event_id_fkey"
      columns: ["usage_event_id"]
isOneToOne: true
      referencedRelation: "usage_events"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "v_public_customers": {
                  Row: {
                    "company_name": string,"id": string,"logo_url": string | null,"primary_business_activity": string | null,"public_website_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                           "company_name"?: string | null,"id"?: string | null,"logo_url"?: string | null,"primary_business_activity"?: never,"public_website_url"?: string | null
                         }
                        Update: {
                           "company_name"?: string | null,"id"?: string | null,"logo_url"?: string | null,"primary_business_activity"?: never,"public_website_url"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"v_public_plans": {
                  Row: {
                    "active_version_id": string,"addons": Json | null,"code": string,"description": string | null,"display_order": number,"effective_from": string,"features": Json | null,"id": string,"is_featured": boolean,"limits": Json | null,"name": string,"prices": Json | null,"pricing_model": string,"products": Json | null,"slug": string,"translations": NonNullable<Json>,"trial_days": number,"version_number": number
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"v_public_products": {
                  Row: {
                    "category": Json | null,"code": string,"cover_image_url": string | null,"current_version": Json | null,"demo_url": string | null,"detailed_description": string | null,"display_order": number,"docs_url": string | null,"features": Json | null,"id": string,"is_featured": boolean,"logo_url": string | null,"media": Json | null,"modules": Json | null,"name": string,"product_type": string,"screenshots": Json | null,"short_description": string,"slug": string,"status": string,"translations": NonNullable<Json>,"updated_at": string,"versions": Json | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "actor_has_platform_permission":
{ Args: { "p_permission_code": string,"p_platform_user_id": string }; Returns: boolean
                           },
"allocate_payment_to_invoice_atomic":
{ Args: { "p_actor_platform_user_id"?: string,"p_amount": number,"p_invoice_id": string,"p_payment_id": string }; Returns: {
              "allocation_id": string,"invoice_amount_due": number,"invoice_status": string,"payment_allocated_amount": number
            }[]
                           },
"approve_tenant_registration":
{ Args: { "p_actor_platform_user_id": string,"p_deployment_mode"?: string,"p_request_id": string }; Returns: {
              "request_status": string,"tenant_code": string,"tenant_id": string,"tenant_schema_name": string,"was_already_approved": boolean
            }[]
                           },
"consume_rate_limit":
{ Args: { "p_bucket_key": string,"p_limit": number,"p_window_ms": number }; Returns: {
              "allowed": boolean,"remaining": number,"retry_after_seconds": number
            }[]
                           },
"create_tenant_with_provisioning":
{ Args: { "p_actor_platform_user_id": string,"p_company_name": string,"p_country_id"?: string,"p_default_currency_code"?: string,"p_deployment_mode"?: string,"p_email"?: string,"p_legal_name"?: string,"p_owner_email"?: string,"p_owner_name"?: string,"p_phone"?: string,"p_timezone"?: string }; Returns: {
              "deployment_mode": string,"tenant_code": string,"tenant_id": string,"tenant_schema_name": string
            }[]
                           },
"current_platform_user_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"deprovision_tenant_schema":
{ Args: { "p_actor_platform_user_id"?: string,"p_confirm_schema_name": string,"p_tenant_id": string }; Returns: Json
                           },
"enqueue_due_background_jobs":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"finalize_invoice":
{ Args: { "p_actor_platform_user_id": string,"p_invoice_id": string }; Returns: {
              "invoice_id": string,"invoice_number": string,"status": string,"total_amount": number,"was_already_finalized": boolean
            }[]
                           },
"finalize_payment_refund_atomic":
{ Args: { "p_external_refund_id"?: string,"p_refund_id": string,"p_status": string }; Returns: {
              "payment_refunded_amount": number,"payment_status": string,"refund_id": string,"refund_status": string
            }[]
                           },
"generate_tenant_schema_name":
{ Args: { "p_slug": string,"p_tenant_id": string }; Returns: string
                           },
"grant_usage_package_atomic":
{ Args: { "p_currency_code": string,"p_expires_at"?: string,"p_metric_id": string,"p_package_name": string,"p_price_paid": number,"p_purchased_units": number,"p_tenant_id": string }; Returns: {
              "package_id": string,"remaining_units": number
            }[]
                           },
"has_platform_permission":
{ Args: { "p_permission_code": string }; Returns: boolean
                           },
"is_active_platform_user":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"provision_tenant_schema":
{ Args: { "p_tenant_request_id": string }; Returns: Json
                           },
"provision_tenant_schema_for_tenant":
{ Args: { "p_tenant_id": string }; Returns: Json
                           },
"record_usage_event":
{ Args: { "p_idempotency_key": string,"p_metadata"?: Json,"p_metric_code": string,"p_occurred_at"?: string,"p_product_id"?: string,"p_quantity": number,"p_source_system"?: string,"p_tenant_id": string }; Returns: {
              "allocation_source": string,"billable_quantity": number,"deduplicated": boolean,"event_id": string,"included_remaining": number,"overage_accrued": number,"prepaid_remaining": number,"rated_amount": number,"triggered_thresholds": (number)[]
            }[]
                           },
"redeem_coupon_atomic":
{ Args: { "p_coupon_id": string,"p_invoice_id"?: string,"p_subscription_id"?: string,"p_tenant_id": string }; Returns: string
                           },
"reject_tenant_registration":
{ Args: { "p_actor_platform_user_id": string,"p_rejection_reason": string,"p_request_id": string }; Returns: {
              "request_id": string,"request_status": string
            }[]
                           },
"release_job_lock":
{ Args: { "p_job_code": string }; Returns: boolean
                           },
"replace_role_permissions_atomic":
{ Args: { "p_permission_ids": (string)[],"p_role_id": string }; Returns: number
                           },
"reserve_payment_refund_atomic":
{ Args: { "p_actor_platform_user_id"?: string,"p_amount": number,"p_invoice_id"?: string,"p_payment_id": string,"p_reason": string,"p_refund_number": string }; Returns: {
              "currency_code": string,"external_reference": string,"provider_code": string,"refund_id": string,"refund_number": string
            }[]
                           },
"resolve_tenant_entitlements":
{ Args: { "p_tenant_id": string }; Returns: {
              "feature_code": string,"feature_id": string,"is_enabled": boolean,"is_unlimited": boolean,"limit_value": number,"override_expires_at": string,"source": string,"tier_value": string,"value_type": string
            }[]
                           },
"resolve_user_tenant_context_raw":
{ Args: { "p_auth_user_id": string,"p_email"?: string }; Returns: Json
                           },
"try_acquire_job_lock":
{ Args: { "p_job_code": string }; Returns: boolean
                           },
"validate_tenant_schema_ready":
{ Args: { "p_schema_name": string }; Returns: {
              "is_ready": boolean,"missing_tables": (string)[],"schema_exists": boolean,"valid_name": boolean
            }[]
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "bluewave_core">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "bluewave_core": {
          Enums: {
            
          }
        }
} as const
