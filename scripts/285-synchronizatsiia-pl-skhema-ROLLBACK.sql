-- ROLLBACK 285: повертає структуру до стану перед синхронізацією. УВАГА: видаляє нові таблиці й колонки разом з даними.
SET LOCAL check_function_bodies = off;
DROP TRIGGER IF EXISTS company_users_share_cascade ON public.company_users;
DROP TRIGGER IF EXISTS projects_check_parent ON public.projects;
DROP TRIGGER IF EXISTS trg_companies_delete_guard ON public.companies;
DROP TRIGGER IF EXISTS trg_companies_truncate_guard ON public.companies;
DROP TRIGGER IF EXISTS trg_company_activity_log_guard ON public.company_activity_log;
DROP TRIGGER IF EXISTS trg_company_activity_log_truncate ON public.company_activity_log;
DROP TRIGGER IF EXISTS trg_company_admin_events_guard ON public.company_admin_events;
DROP TRIGGER IF EXISTS trg_company_admin_events_truncate ON public.company_admin_events;
DROP TRIGGER IF EXISTS trg_fixed_assets_undo_guard ON public.fixed_assets;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.cit_adjustments;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.cit_settings;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.fixed_asset_changes;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.fixed_assets;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.gl_accounts;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.gl_entries;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.gl_fiscal_years;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.gl_jpk_settings;
DROP TRIGGER IF EXISTS trg_gl_audit ON public.gl_lines;
DROP TRIGGER IF EXISTS trg_gl_entries_balance_guard ON public.gl_entries;
DROP TRIGGER IF EXISTS trg_gl_entries_guard ON public.gl_entries;
DROP TRIGGER IF EXISTS trg_gl_fiscal_years_delete_guard ON public.gl_fiscal_years;
DROP TRIGGER IF EXISTS trg_gl_fiscal_years_guard ON public.gl_fiscal_years;
DROP TRIGGER IF EXISTS trg_gl_lines_guard ON public.gl_lines;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.authority_inspections;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.booking_resources;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.business_trip_items;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.hr_required_documents;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.invoice_stores;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.project_budget_assignments;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.project_diary_entries;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.tax_obligation_payments;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.tire_locations;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.tire_vehicles;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.vehicle_routes;
DROP TRIGGER IF EXISTS trg_misk_activity ON public.warehouse_categories;
DROP TRIGGER IF EXISTS trg_misk_correction_changed ON public.sales_invoices;
DROP TRIGGER IF EXISTS trg_office_price_version ON public.recurring_invoices;
DROP TRIGGER IF EXISTS trg_recurring_guard ON public.recurring_invoices;
DROP TRIGGER IF EXISTS trg_sales_invoice_issued_guard ON public.sales_invoices;
DROP TRIGGER IF EXISTS trg_sales_invoice_items_issued_guard ON public.sales_invoice_items;
DROP TRIGGER IF EXISTS trg_sales_invoice_payment_bank_dupe_guard ON public.sales_invoice_payments;
DROP TRIGGER IF EXISTS trg_sales_invoice_rate_guard ON public.sales_invoices;
DROP TRIGGER IF EXISTS trg_service_period_guard ON public.sales_invoices;
DROP TRIGGER IF EXISTS trg_site_assignment_same_company ON public.site_worker_assignments;
DROP TRIGGER IF EXISTS trg_tax_obligations_replace_bank_history ON public.tax_obligations;
DROP TRIGGER IF EXISTS trg_zz_car_split_follows_booking ON public.ksef_imported_invoices;
DROP TRIGGER IF EXISTS users_share_cascade ON public.users;
DROP POLICY IF EXISTS "misk_user_read" ON public.invoice_contractors;
DROP POLICY IF EXISTS "misk_user_read" ON public.ksef_imported_invoices;
DROP POLICY IF EXISTS "misk_user_read" ON public.sales_invoices;
DROP VIEW IF EXISTS public.accounting_ai_instructions_active CASCADE;
DROP VIEW IF EXISTS public.accounting_decisions_current CASCADE;
ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS documents_bundle_id_fkey;
ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS documents_company_contract_id_fkey;
ALTER TABLE public.gl_entries DROP CONSTRAINT IF EXISTS gl_entries_reversal_of_fkey;
ALTER TABLE public.mf_submissions DROP CONSTRAINT IF EXISTS mf_submissions_user_id_fkey;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_parent_id_fkey;
ALTER TABLE public.site_protocols DROP CONSTRAINT IF EXISTS site_protocols_ksef_invoice_id_fkey;
ALTER TABLE public.site_worker_assignments DROP CONSTRAINT IF EXISTS site_worker_assignments_custom_role_id_fkey;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_wa_default_company_id_fkey;
ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS documents_bundle_status_check;
ALTER TABLE public.employees DROP CONSTRAINT IF EXISTS employees_tax_office_code_chk;
ALTER TABLE public.employment_contracts DROP CONSTRAINT IF EXISTS employment_contracts_employment_kind_check;
ALTER TABLE public.employment_contracts DROP CONSTRAINT IF EXISTS employment_contracts_payment_method_check;
ALTER TABLE public.fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_acquisition_type_check;
ALTER TABLE public.fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_book_method_check;
ALTER TABLE public.fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_book_rate_check;
ALTER TABLE public.fixed_assets DROP CONSTRAINT IF EXISTS fixed_assets_disposal_type_check;
ALTER TABLE public.gl_entries DROP CONSTRAINT IF EXISTS gl_entries_ai_confidence_check;
ALTER TABLE public.kpir_overrides DROP CONSTRAINT IF EXISTS kpir_overrides_ryczalt_kind_check;
ALTER TABLE public.kpir_overrides DROP CONSTRAINT IF EXISTS kpir_overrides_ryczalt_subject_check;
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_car_split_check;
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_not_mine_reason_check;
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_own_check_check;
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_wz_status_check;
ALTER TABLE public.mf_submissions DROP CONSTRAINT IF EXISTS mf_submissions_owner_chk;
ALTER TABLE public.miska_knowledge DROP CONSTRAINT IF EXISTS miska_knowledge_source_chk;
ALTER TABLE public.miska_knowledge DROP CONSTRAINT IF EXISTS miska_knowledge_validity_chk;
ALTER TABLE public.office_commission_offices DROP CONSTRAINT IF EXISTS office_commission_offices_status_check;
ALTER TABLE public.pit_settings DROP CONSTRAINT IF EXISTS pit_settings_ryczalt_default_kind_check;
ALTER TABLE public.pit_settings DROP CONSTRAINT IF EXISTS pit_settings_ryczalt_default_subject_check;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_country_check;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_kind_check;
ALTER TABLE public.recurring_invoices DROP CONSTRAINT IF EXISTS recurring_invoices_service_price_mode_check;
ALTER TABLE public.site_worker_assignments DROP CONSTRAINT IF EXISTS site_worker_assignments_role_name_check;
ALTER TABLE public.zus_client_settings DROP CONSTRAINT IF EXISTS zus_client_settings_mzp_months_used_check;
ALTER TABLE public.zus_client_settings DROP CONSTRAINT IF EXISTS zus_client_settings_mzp_used_until_check;
ALTER TABLE public.zus_months DROP CONSTRAINT IF EXISTS zus_months_title_code_check;
DROP INDEX IF EXISTS public.ai_token_usage_created_idx;
DROP INDEX IF EXISTS public.ai_token_usage_user_private_idx;
DROP INDEX IF EXISTS public.aml_reports_company_id_fk_idx;
DROP INDEX IF EXISTS public.aml_tx_reviews_company_item_office_key;
DROP INDEX IF EXISTS public.authority_inspections_created_by_fk_idx;
DROP INDEX IF EXISTS public.authority_inspections_notice_document_id_fk_idx;
DROP INDEX IF EXISTS public.bank_imports_bank_account_id_fk_idx;
DROP INDEX IF EXISTS public.bank_transactions_account_sums_idx;
DROP INDEX IF EXISTS public.bank_transactions_company_date_id_idx;
DROP INDEX IF EXISTS public.bank_transactions_counter_account_id_fk_idx;
DROP INDEX IF EXISTS public.bank_transactions_new_by_date_idx;
DROP INDEX IF EXISTS public.bank_transactions_new_company_id_idx;
DROP INDEX IF EXISTS public.booking_appointments_resource_id_fk_idx;
DROP INDEX IF EXISTS public.booking_appointments_service_id_fk_idx;
DROP INDEX IF EXISTS public.booking_messages_appointment_id_fk_idx;
DROP INDEX IF EXISTS public.booking_messages_offer_id_fk_idx;
DROP INDEX IF EXISTS public.booking_offers_appointment_id_fk_idx;
DROP INDEX IF EXISTS public.booking_offers_reschedule_of_fk_idx;
DROP INDEX IF EXISTS public.booking_offers_resource_id_fk_idx;
DROP INDEX IF EXISTS public.booking_offers_service_id_fk_idx;
DROP INDEX IF EXISTS public.booking_waitlist_resource_id_fk_idx;
DROP INDEX IF EXISTS public.booking_waitlist_service_id_fk_idx;
DROP INDEX IF EXISTS public.business_trips_employee_id_fk_idx;
DROP INDEX IF EXISTS public.business_trips_worker_id_fk_idx;
DROP INDEX IF EXISTS public.client_notifications_company_created_idx;
DROP INDEX IF EXISTS public.client_notifications_notification_history_id_fk_idx;
DROP INDEX IF EXISTS public.comm_company_packages_package_id_fk_idx;
DROP INDEX IF EXISTS public.comm_topup_requests_package_id_fk_idx;
DROP INDEX IF EXISTS public.company_activity_log_company_actor_idx;
DROP INDEX IF EXISTS public.company_cash_entries_request_key;
DROP INDEX IF EXISTS public.company_financing_files_company_id_fk_idx;
DROP INDEX IF EXISTS public.company_grants_project_id_fk_idx;
DROP INDEX IF EXISTS public.company_invitations_custom_role_id_fk_idx;
DROP INDEX IF EXISTS public.company_invitations_one_pending_invite;
DROP INDEX IF EXISTS public.company_invitations_user_id_fk_idx;
DROP INDEX IF EXISTS public.company_licenses_created_by_fk_idx;
DROP INDEX IF EXISTS public.company_users_user_role_idx;
DROP INDEX IF EXISTS public.costing_kit_items_material_id_fk_idx;
DROP INDEX IF EXISTS public.documents_bundle_id_idx;
DROP INDEX IF EXISTS public.documents_bundle_pending_idx;
DROP INDEX IF EXISTS public.documents_company_file_sha256_uq;
DROP INDEX IF EXISTS public.documents_refund_status_idx;
DROP INDEX IF EXISTS public.email_inbound_log_processing_idx;
DROP INDEX IF EXISTS public.employees_request_key;
DROP INDEX IF EXISTS public.equipment_inspections_created_by_fk_idx;
DROP INDEX IF EXISTS public.equipment_inspections_document_id_fk_idx;
DROP INDEX IF EXISTS public.fixed_asset_skips_ksef_invoice_id_fk_idx;
DROP INDEX IF EXISTS public.fixed_assets_ksef_invoice_id_fk_idx;
DROP INDEX IF EXISTS public.hr_contract_register_scan_document_id_fk_idx;
DROP INDEX IF EXISTS public.hr_postings_created_by_fk_idx;
DROP INDEX IF EXISTS public.hr_timesheet_events_company_id_fk_idx;
DROP INDEX IF EXISTS public.idx_client_notifications_company_status_created;
DROP INDEX IF EXISTS public.idx_company_activity_company_action;
DROP INDEX IF EXISTS public.idx_documents_company_contract;
DROP INDEX IF EXISTS public.idx_documents_folder;
DROP INDEX IF EXISTS public.idx_email_inbound_log_from;
DROP INDEX IF EXISTS public.idx_employment_contracts_company_employee;
DROP INDEX IF EXISTS public.idx_gl_entries_company_year_id;
DROP INDEX IF EXISTS public.idx_kii_wz_status;
DROP INDEX IF EXISTS public.idx_ksef_imported_invoices_car_split;
DROP INDEX IF EXISTS public.idx_mf_submissions_user_source;
DROP INDEX IF EXISTS public.idx_sales_invoices_service_client;
DROP INDEX IF EXISTS public.idx_tax_obligations_bank_source;
DROP INDEX IF EXISTS public.insurance_history_requests_company_id_fk_idx;
DROP INDEX IF EXISTS public.insurance_periods_company_id_fk_idx;
DROP INDEX IF EXISTS public.investor_flows_project_id_fk_idx;
DROP INDEX IF EXISTS public.invoice_deductions_company_id_fk_idx;
DROP INDEX IF EXISTS public.invoice_deductions_payment_id_fk_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_client_question_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_document_id_fk_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_fx_missing_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_not_mine_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_open_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_own_check_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_pay_requested_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_purchase_created_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_seller_nip_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_storage_date_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_submitted_by_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_suggested_project_id_fk_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_unpaid_no_method_idx;
DROP INDEX IF EXISTS public.ksef_imported_invoices_xml_missing_idx;
DROP INDEX IF EXISTS public.late_document_alerts_document_id_fk_idx;
DROP INDEX IF EXISTS public.leases_fixed_asset_id_fk_idx;
DROP INDEX IF EXISTS public.mail_account_hidden_company_id_fk_idx;
DROP INDEX IF EXISTS public.mail_account_members_added_by_fk_idx;
DROP INDEX IF EXISTS public.mail_accounts_company_id_fk_idx;
DROP INDEX IF EXISTS public.mail_accounts_user_email_private_uidx;
DROP INDEX IF EXISTS public.mail_misk_inbox_access_set_by_fk_idx;
DROP INDEX IF EXISTS public.message_attachments_company_id_fk_idx;
DROP INDEX IF EXISTS public.message_attachments_message_id_fk_idx;
DROP INDEX IF EXISTS public.message_threads_assigned_to_fk_idx;
DROP INDEX IF EXISTS public.message_threads_taken_over_by_fk_idx;
DROP INDEX IF EXISTS public.messages_company_id_fk_idx;
DROP INDEX IF EXISTS public.misk_ai_assistant_answers_user_id_idx;
DROP INDEX IF EXISTS public.misk_attendance_worker_documents_replaced_by_idx;
DROP INDEX IF EXISTS public.misk_attendance_worker_documents_signed_from_id_idx;
DROP INDEX IF EXISTS public.misk_bank_transactions_bank_account_id_idx;
DROP INDEX IF EXISTS public.misk_bank_transactions_paired_tx_id_idx;
DROP INDEX IF EXISTS public.misk_comm_wallets_plan_code_idx;
DROP INDEX IF EXISTS public.misk_company_invitations_shared_by_idx;
DROP INDEX IF EXISTS public.misk_company_users_shared_by_idx;
DROP INDEX IF EXISTS public.misk_demo_leads_user_id_idx;
DROP INDEX IF EXISTS public.misk_documents_company_id_bundle_status_idx;
DROP INDEX IF EXISTS public.misk_documents_duplicate_of_idx;
DROP INDEX IF EXISTS public.misk_documents_file_url_idx;
DROP INDEX IF EXISTS public.misk_documents_ksef_invoice_id_idx;
DROP INDEX IF EXISTS public.misk_documents_sales_invoice_id_idx;
DROP INDEX IF EXISTS public.misk_email_signatures_user_id_idx;
DROP INDEX IF EXISTS public.misk_fixed_asset_changes_company_id_idx;
DROP INDEX IF EXISTS public.misk_hr_contract_register_pdf_document_id_idx;
DROP INDEX IF EXISTS public.misk_invoice_products_kit_id_idx;
DROP INDEX IF EXISTS public.misk_leases_document_id_idx;
DROP INDEX IF EXISTS public.misk_mail_misk_inbox_access_user_id_idx;
DROP INDEX IF EXISTS public.misk_message_attachments_uploaded_by_idx;
DROP INDEX IF EXISTS public.misk_message_signatures_thread_id_idx;
DROP INDEX IF EXISTS public.misk_message_signatures_user_id_idx;
DROP INDEX IF EXISTS public.misk_message_threads_created_by_idx;
DROP INDEX IF EXISTS public.misk_messages_sender_id_idx;
DROP INDEX IF EXISTS public.misk_miska_suggestions_user_id_idx;
DROP INDEX IF EXISTS public.misk_office_commissions_corrects_commission_id_idx;
DROP INDEX IF EXISTS public.misk_planned_absences_user_id_idx;
DROP INDEX IF EXISTS public.misk_public_tender_marks_offer_id_idx;
DROP INDEX IF EXISTS public.misk_public_tender_marks_tender_id_idx;
DROP INDEX IF EXISTS public.misk_received_delivery_note_lines_project_id_idx;
DROP INDEX IF EXISTS public.misk_recurring_invoices_template_invoice_id_idx;
DROP INDEX IF EXISTS public.misk_recurring_invoices_usage_company_id_idx;
DROP INDEX IF EXISTS public.misk_sales_invoices_company_id_status_issue_date_idx;
DROP INDEX IF EXISTS public.misk_sales_invoices_corrected_invoice_id_idx;
DROP INDEX IF EXISTS public.misk_shop_settlement_ops_bank_transaction_id_idx;
DROP INDEX IF EXISTS public.misk_shop_settlement_ops_order_id_idx;
DROP INDEX IF EXISTS public.misk_site_worker_assignments_company_id_idx;
DROP INDEX IF EXISTS public.misk_tire_appointments_customer_id_idx;
DROP INDEX IF EXISTS public.misk_tire_charges_invoice_id_idx;
DROP INDEX IF EXISTS public.misk_tire_charges_set_id_idx;
DROP INDEX IF EXISTS public.misk_tire_sets_location_id_idx;
DROP INDEX IF EXISTS public.misk_user_activity_daily_user_id_idx;
DROP INDEX IF EXISTS public.misk_warehouse_stocktake_lines_item_id_idx;
DROP INDEX IF EXISTS public.misk_whatsapp_messages_from_number_direction_created_at_idx;
DROP INDEX IF EXISTS public.misk_whatsapp_messages_media_url_idx;
DROP INDEX IF EXISTS public.misk_whatsapp_messages_stored_file_url_idx;
DROP INDEX IF EXISTS public.misk_whatsapp_messages_user_phone_direction_created_at_idx;
DROP INDEX IF EXISTS public.miska_document_decisions_document_id_fk_idx;
DROP INDEX IF EXISTS public.miska_learning_events_invoice_id_fk_idx;
DROP INDEX IF EXISTS public.miska_reminders_user_end_idx;
DROP INDEX IF EXISTS public.monthly_checklists_client_confirmed_by_fk_idx;
DROP INDEX IF EXISTS public.office_client_settings_id_key;
DROP INDEX IF EXISTS public.office_commission_offices_suspended_idx;
DROP INDEX IF EXISTS public.office_commissions_client_company_id_fk_idx;
DROP INDEX IF EXISTS public.office_commissions_open_correction_uq;
DROP INDEX IF EXISTS public.office_commissions_planned_invoice_uq;
DROP INDEX IF EXISTS public.office_staff_rates_user_id_idx;
DROP INDEX IF EXISTS public.office_time_entries_request_key;
DROP INDEX IF EXISTS public.personal_access_grants_advisor_id_fk_idx;
DROP INDEX IF EXISTS public.phone_verifications_requested_by_fk_idx;
DROP INDEX IF EXISTS public.planned_absences_created_by_fk_idx;
DROP INDEX IF EXISTS public.project_budget_lines_category_id_fk_idx;
DROP INDEX IF EXISTS public.project_budget_lines_offer_id_fk_idx;
DROP INDEX IF EXISTS public.project_budget_lines_scope_id_fk_idx;
DROP INDEX IF EXISTS public.project_diary_entries_budget_line_id_fk_idx;
DROP INDEX IF EXISTS public.projects_budget_offer_id_fk_idx;
DROP INDEX IF EXISTS public.projects_parent_idx;
DROP INDEX IF EXISTS public.protocol_project_requests_project_id_fk_idx;
DROP INDEX IF EXISTS public.protocol_writer_offers_company_id_fk_idx;
DROP INDEX IF EXISTS public.protocol_writer_offers_from_user_id_fk_idx;
DROP INDEX IF EXISTS public.protocol_writer_offers_writer_id_fk_idx;
DROP INDEX IF EXISTS public.protocol_writer_projects_project_id_fk_idx;
DROP INDEX IF EXISTS public.protocol_writers_invited_email_idx;
DROP INDEX IF EXISTS public.purchase_notices_project_id_fk_idx;
DROP INDEX IF EXISTS public.referral_codes_credit_company_id_fk_idx;
DROP INDEX IF EXISTS public.sales_invoice_attachments_company_id_fk_idx;
DROP INDEX IF EXISTS public.sales_invoice_items_product_id_fk_idx;
DROP INDEX IF EXISTS public.sales_invoice_payments_request_key;
DROP INDEX IF EXISTS public.sales_invoices_bank_account_id_fk_idx;
DROP INDEX IF EXISTS public.sales_invoices_print_logo_id_fk_idx;
DROP INDEX IF EXISTS public.sales_invoices_request_key;
DROP INDEX IF EXISTS public.sales_offers_project_id_fk_idx;
DROP INDEX IF EXISTS public.sales_offers_source_id_fk_idx;
DROP INDEX IF EXISTS public.shop_orders_connection_id_fk_idx;
DROP INDEX IF EXISTS public.shop_settlement_ops_connection_id_fk_idx;
DROP INDEX IF EXISTS public.shop_settlement_ops_sales_payment_id_fk_idx;
DROP INDEX IF EXISTS public.site_protocols_ksef_invoice_id_idx;
DROP INDEX IF EXISTS public.site_work_entries_document_id_fk_idx;
DROP INDEX IF EXISTS public.site_worker_assignments_custom_role_id_idx;
DROP INDEX IF EXISTS public.tax_advisors_user_id_fk_idx;
DROP INDEX IF EXISTS public.tire_appointments_set_id_fk_idx;
DROP INDEX IF EXISTS public.tire_charges_stay_id_fk_idx;
DROP INDEX IF EXISTS public.tire_events_company_id_fk_idx;
DROP INDEX IF EXISTS public.tire_intake_drafts_customer_id_fk_idx;
DROP INDEX IF EXISTS public.tire_intake_drafts_set_id_fk_idx;
DROP INDEX IF EXISTS public.tire_messages_customer_id_fk_idx;
DROP INDEX IF EXISTS public.tire_messages_set_id_fk_idx;
DROP INDEX IF EXISTS public.tire_set_photos_company_id_fk_idx;
DROP INDEX IF EXISTS public.tire_sets_vehicle_id_fk_idx;
DROP INDEX IF EXISTS public.tire_stays_company_id_fk_idx;
DROP INDEX IF EXISTS public.tire_stays_location_id_fk_idx;
DROP INDEX IF EXISTS public.uq_gl_entries_reversal;
DROP INDEX IF EXISTS public.uq_mf_submissions_sending;
DROP INDEX IF EXISTS public.uq_mf_submissions_user_sending;
DROP INDEX IF EXISTS public.uq_personal_accounts_inbox_token;
DROP INDEX IF EXISTS public.uq_sales_invoices_recurring_run;
DROP INDEX IF EXISTS public.uq_sales_invoices_shop_order;
DROP INDEX IF EXISTS public.uq_site_worker_open_assignment;
DROP INDEX IF EXISTS public.user_accountants_referral_code_id_fk_idx;
DROP INDEX IF EXISTS public.user_action_daily_company_id_fk_idx;
DROP INDEX IF EXISTS public.user_action_daily_user_id_fk_idx;
DROP INDEX IF EXISTS public.users_wa_default_company_id_idx;
DROP INDEX IF EXISTS public.value_survey_company_id_fk_idx;
DROP INDEX IF EXISTS public.vehicle_events_document_id_fk_idx;
DROP INDEX IF EXISTS public.vehicle_events_ksef_invoice_id_fk_idx;
DROP INDEX IF EXISTS public.vehicle_mileage_months_company_id_fk_idx;
DROP INDEX IF EXISTS public.warehouse_moves_shop_order_id_fk_idx;
DROP INDEX IF EXISTS public.whatsapp_pending_invoices_company_id_fk_idx;
DROP TABLE IF EXISTS public.whatsapp_webhook_claims CASCADE;
DROP TABLE IF EXISTS public.vehicle_history_workers CASCADE;
DROP TABLE IF EXISTS public.vehicle_history_vehicles CASCADE;
DROP TABLE IF EXISTS public.vehicle_history_photos CASCADE;
DROP TABLE IF EXISTS public.vehicle_history_entries CASCADE;
DROP TABLE IF EXISTS public.vat_bad_debts CASCADE;
DROP TABLE IF EXISTS public.user_passkeys CASCADE;
DROP TABLE IF EXISTS public.user_nav_daily CASCADE;
DROP TABLE IF EXISTS public.user_feature_prefs CASCADE;
DROP TABLE IF EXISTS public.tutorial_voice_spend CASCADE;
DROP TABLE IF EXISTS public.tutorial_voice_clips CASCADE;
DROP TABLE IF EXISTS public.tax_form_reviews CASCADE;
DROP TABLE IF EXISTS public.superadmin_action_log CASCADE;
DROP TABLE IF EXISTS public.site_traffic_events CASCADE;
DROP TABLE IF EXISTS public.signup_sources CASCADE;
DROP TABLE IF EXISTS public.service_passes CASCADE;
DROP TABLE IF EXISTS public.service_pass_types CASCADE;
DROP TABLE IF EXISTS public.service_orders CASCADE;
DROP TABLE IF EXISTS public.service_order_lines CASCADE;
DROP TABLE IF EXISTS public.ryczalt_related_party_history CASCADE;
DROP TABLE IF EXISTS public.ryczalt_related_parties CASCADE;
DROP TABLE IF EXISTS public.rental_tenancies CASCADE;
DROP TABLE IF EXISTS public.rental_premises CASCADE;
DROP TABLE IF EXISTS public.rental_months CASCADE;
DROP TABLE IF EXISTS public.rental_equipment CASCADE;
DROP TABLE IF EXISTS public.related_party_state CASCADE;
DROP TABLE IF EXISTS public.related_party_checks CASCADE;
DROP TABLE IF EXISTS public.related_party_alerts CASCADE;
DROP TABLE IF EXISTS public.recurring_invoice_periods CASCADE;
DROP TABLE IF EXISTS public.recipes CASCADE;
DROP TABLE IF EXISTS public.recipe_sales CASCADE;
DROP TABLE IF EXISTS public.purchase_orders CASCADE;
DROP TABLE IF EXISTS public.purchase_order_settings CASCADE;
DROP TABLE IF EXISTS public.project_services CASCADE;
DROP TABLE IF EXISTS public.project_service_secrets CASCADE;
DROP TABLE IF EXISTS public.project_service_invoices CASCADE;
DROP TABLE IF EXISTS public.project_service_costs CASCADE;
DROP TABLE IF EXISTS public.product_units CASCADE;
DROP TABLE IF EXISTS public.product_unit_steps CASCADE;
DROP TABLE IF EXISTS public.product_unit_materials CASCADE;
DROP TABLE IF EXISTS public.product_faq CASCADE;
DROP TABLE IF EXISTS public.payu_transactions CASCADE;
DROP TABLE IF EXISTS public.payu_settings CASCADE;
DROP TABLE IF EXISTS public.payu_reports CASCADE;
DROP TABLE IF EXISTS public.office_time_segments CASCADE;
DROP TABLE IF EXISTS public.office_time_approvals CASCADE;
DROP TABLE IF EXISTS public.office_tasks CASCADE;
DROP TABLE IF EXISTS public.office_substitutions CASCADE;
DROP TABLE IF EXISTS public.office_price_versions CASCADE;
DROP TABLE IF EXISTS public.office_invoice_specs CASCADE;
DROP TABLE IF EXISTS public.office_broadcasts CASCADE;
DROP TABLE IF EXISTS public.office_broadcast_templates CASCADE;
DROP TABLE IF EXISTS public.office_broadcast_targets CASCADE;
DROP TABLE IF EXISTS public.obligation_alerts CASCADE;
DROP TABLE IF EXISTS public.nonconformities CASCADE;
DROP TABLE IF EXISTS public.module_requests CASCADE;
DROP TABLE IF EXISTS public.missing_requests CASCADE;
DROP TABLE IF EXISTS public.miska_pending_writes CASCADE;
DROP TABLE IF EXISTS public.misk_speed_samples CASCADE;
DROP TABLE IF EXISTS public.misk_service_operators CASCADE;
DROP TABLE IF EXISTS public.misk_sent_mail CASCADE;
DROP TABLE IF EXISTS public.misk_packages CASCADE;
DROP TABLE IF EXISTS public.misk_package_prices CASCADE;
DROP TABLE IF EXISTS public.misk_package_invoices CASCADE;
DROP TABLE IF EXISTS public.misk_outside_accounting_invoices CASCADE;
DROP TABLE IF EXISTS public.misk_office_promotions CASCADE;
DROP TABLE IF EXISTS public.misk_jobs CASCADE;
DROP TABLE IF EXISTS public.misk_infra_samples CASCADE;
DROP TABLE IF EXISTS public.misk_company_promotions CASCADE;
DROP TABLE IF EXISTS public.misk_company_packages CASCADE;
DROP TABLE IF EXISTS public.misk_company_package_history CASCADE;
DROP TABLE IF EXISTS public.misk_company_addons CASCADE;
DROP TABLE IF EXISTS public.misk_backup_runs CASCADE;
DROP TABLE IF EXISTS public.mailing_templates CASCADE;
DROP TABLE IF EXISTS public.mailing_settings CASCADE;
DROP TABLE IF EXISTS public.mailing_messages CASCADE;
DROP TABLE IF EXISTS public.mailing_contacts CASCADE;
DROP TABLE IF EXISTS public.mail_templates CASCADE;
DROP TABLE IF EXISTS public.mail_invitation_accounts CASCADE;
DROP TABLE IF EXISTS public.mail_contacts CASCADE;
DROP TABLE IF EXISTS public.mail_account_companies CASCADE;
DROP TABLE IF EXISTS public.ksef_permission_snapshots CASCADE;
DROP TABLE IF EXISTS public.ksef_office_user_prefs CASCADE;
DROP TABLE IF EXISTS public.job_time_entries CASCADE;
DROP TABLE IF EXISTS public.infra_costs_daily CASCADE;
DROP TABLE IF EXISTS public.gl_statement_data CASCADE;
DROP TABLE IF EXISTS public.gl_prepayments CASCADE;
DROP TABLE IF EXISTS public.gl_posting_rules CASCADE;
DROP TABLE IF EXISTS public.gl_periods CASCADE;
DROP TABLE IF EXISTS public.gl_period_snapshots CASCADE;
DROP TABLE IF EXISTS public.gl_jpk_files CASCADE;
DROP TABLE IF EXISTS public.gl_audit_log CASCADE;
DROP TABLE IF EXISTS public.fuel_cards CASCADE;
DROP TABLE IF EXISTS public.fuel_card_transactions CASCADE;
DROP TABLE IF EXISTS public.equipment_rentals CASCADE;
DROP TABLE IF EXISTS public.employee_sport_cards CASCADE;
DROP TABLE IF EXISTS public.email_inbound_rejected CASCADE;
DROP TABLE IF EXISTS public.email_inbound_quarantine CASCADE;
DROP TABLE IF EXISTS public.email_inbound_global_block CASCADE;
DROP TABLE IF EXISTS public.email_inbound_events CASCADE;
DROP TABLE IF EXISTS public.domain_events CASCADE;
DROP TABLE IF EXISTS public.doc_reviews CASCADE;
DROP TABLE IF EXISTS public.data_migration_items CASCADE;
DROP TABLE IF EXISTS public.data_migration_files CASCADE;
DROP TABLE IF EXISTS public.dashboard_layouts CASCADE;
DROP TABLE IF EXISTS public.czuwanie_dismissed CASCADE;
DROP TABLE IF EXISTS public.cron_heartbeats CASCADE;
DROP TABLE IF EXISTS public.complaints CASCADE;
DROP TABLE IF EXISTS public.company_tax_form_years CASCADE;
DROP TABLE IF EXISTS public.company_registry_state CASCADE;
DROP TABLE IF EXISTS public.company_registry_changes CASCADE;
DROP TABLE IF EXISTS public.company_obligations CASCADE;
DROP TABLE IF EXISTS public.company_krs_watch CASCADE;
DROP TABLE IF EXISTS public.company_files CASCADE;
DROP TABLE IF EXISTS public.company_duty_profile CASCADE;
DROP TABLE IF EXISTS public.company_duty_items CASCADE;
DROP TABLE IF EXISTS public.company_doc_folders CASCADE;
DROP TABLE IF EXISTS public.client_owner_invites CASCADE;
DROP TABLE IF EXISTS public.bank_transactions_removed CASCADE;
DROP TABLE IF EXISTS public.bank_statement_reminders CASCADE;
DROP TABLE IF EXISTS public.bank_statement_files CASCADE;
DROP TABLE IF EXISTS public.bank_connections CASCADE;
DROP TABLE IF EXISTS public.bank_connection_events CASCADE;
DROP TABLE IF EXISTS public.bank_connection_accounts CASCADE;
DROP TABLE IF EXISTS public.balance_confirmations CASCADE;
DROP TABLE IF EXISTS public.aml_procedures CASCADE;
DROP TABLE IF EXISTS public.aml_procedure_notices CASCADE;
DROP TABLE IF EXISTS public.ai_user_reservations CASCADE;
DROP TABLE IF EXISTS public.agency_timesheets CASCADE;
DROP TABLE IF EXISTS public.agency_sites CASCADE;
DROP TABLE IF EXISTS public.agency_settings CASCADE;
DROP TABLE IF EXISTS public.agency_project_terms CASCADE;
DROP TABLE IF EXISTS public.agency_placements CASCADE;
DROP TABLE IF EXISTS public.agency_orders CASCADE;
DROP TABLE IF EXISTS public.agency_jobs CASCADE;
DROP TABLE IF EXISTS public.agency_candidates CASCADE;
DROP TABLE IF EXISTS public.agencies CASCADE;
DROP TABLE IF EXISTS public.accounting_reference_cases CASCADE;
DROP TABLE IF EXISTS public.accounting_law_reviews CASCADE;
DROP TABLE IF EXISTS public.accounting_knowledge_law_links CASCADE;
DROP TABLE IF EXISTS public.accounting_knowledge_events CASCADE;
DROP TABLE IF EXISTS public.accounting_knowledge CASCADE;
DROP TABLE IF EXISTS public.accounting_intel_access_log CASCADE;
DROP TABLE IF EXISTS public.accounting_eval_runs CASCADE;
DROP TABLE IF EXISTS public.accounting_decisions CASCADE;
DROP TABLE IF EXISTS public.accounting_decision_outcomes CASCADE;
DROP TABLE IF EXISTS public.accounting_conflict_events CASCADE;
DROP TABLE IF EXISTS public.accounting_ai_instructions CASCADE;
DROP TABLE IF EXISTS public.accounting_ai_instruction_events CASCADE;
DROP TABLE IF EXISTS public.policy_reminder_outbox CASCADE;
DROP SEQUENCE IF EXISTS public.gl_audit_log_id_seq;
DROP SEQUENCE IF EXISTS public.misk_infra_samples_id_seq;
DROP SEQUENCE IF EXISTS public.misk_speed_samples_id_seq;
DROP SEQUENCE IF EXISTS public.related_party_alerts_id_seq;
DROP SEQUENCE IF EXISTS public.ryczalt_related_party_history_id_seq;
DROP SEQUENCE IF EXISTS public.signup_sources_id_seq;
DROP SEQUENCE IF EXISTS public.site_traffic_events_id_seq;
DROP SEQUENCE IF EXISTS public.superadmin_action_log_id_seq;
DROP SEQUENCE IF EXISTS public.user_nav_daily_id_seq;
DROP FUNCTION IF EXISTS public.accounting_ai_instruction_events_check() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_ai_instructions_version() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_conflict_events_check() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_decision_outcomes_before_insert() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_decisions_append_only() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_decisions_before_insert() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_knowledge_guard() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_knowledge_transition() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_law_reviews_guard() CASCADE;
DROP FUNCTION IF EXISTS public.accounting_reference_cases_guard() CASCADE;
DROP FUNCTION IF EXISTS public.ai_account_cost_usd_since(text, timestamp with time zone) CASCADE;
DROP FUNCTION IF EXISTS public.ai_company_tokens_since(text, timestamp with time zone) CASCADE;
DROP FUNCTION IF EXISTS public.ai_global_cost_usd_since(timestamp with time zone) CASCADE;
DROP FUNCTION IF EXISTS public.communication_usage(timestamp with time zone, timestamp with time zone) CASCADE;
DROP FUNCTION IF EXISTS public.company_activity_log_guard() CASCADE;
DROP FUNCTION IF EXISTS public.company_activity_log_truncate_guard() CASCADE;
DROP FUNCTION IF EXISTS public.company_admin_events_guard() CASCADE;
DROP FUNCTION IF EXISTS public.company_file_counts(text, timestamp with time zone, timestamp with time zone) CASCADE;
DROP FUNCTION IF EXISTS public.email_inbound_block_hit(text) CASCADE;
DROP FUNCTION IF EXISTS public.fixed_assets_undo_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_audit_capture() CASCADE;
DROP FUNCTION IF EXISTS public.gl_audit_log_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_entries_balance_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_entries_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_fiscal_years_delete_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_fiscal_years_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_lines_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_periods_delete_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_periods_guard() CASCADE;
DROP FUNCTION IF EXISTS public.gl_snapshot_guard() CASCADE;
DROP FUNCTION IF EXISTS public.misk_add_manual_payment(text, uuid, text, text, jsonb, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.misk_add_purchase_paid(uuid, numeric, date) CASCADE;
DROP FUNCTION IF EXISTS public.misk_bank_account_sums(text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_bank_claim(uuid, text, numeric, numeric) CASCADE;
DROP FUNCTION IF EXISTS public.misk_bank_match_mismatches() CASCADE;
DROP FUNCTION IF EXISTS public.misk_bank_match_purchase(uuid, text, numeric, jsonb, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_bank_match_sales(uuid, text, numeric, jsonb, text, text, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.misk_bank_refund_sales(uuid, text, numeric, jsonb, text, text, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.misk_bank_unmatch(uuid, text, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.misk_booking_accept_offer(uuid, text, uuid, jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.misk_car_split_follows_booking() CASCADE;
DROP FUNCTION IF EXISTS public.misk_cash_count(text, text, text, date, numeric, text, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_cash_version(text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_clear_activity_history(text, timestamp with time zone, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_close_month(text, text, text, jsonb, jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.misk_companies_delete_guard() CASCADE;
DROP FUNCTION IF EXISTS public.misk_companies_to_rematch(date) CASCADE;
DROP FUNCTION IF EXISTS public.misk_companies_truncate_guard() CASCADE;
DROP FUNCTION IF EXISTS public.misk_companies_with_bookings(timestamp with time zone, timestamp with time zone) CASCADE;
DROP FUNCTION IF EXISTS public.misk_companies_with_new_bank_tx(date) CASCADE;
DROP FUNCTION IF EXISTS public.misk_company_legal_hold_until(text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_company_users_share_cascade() CASCADE;
DROP FUNCTION IF EXISTS public.misk_correction_changed() CASCADE;
DROP FUNCTION IF EXISTS public.misk_create_package_invoice(jsonb, jsonb, jsonb, jsonb, uuid) CASCADE;
DROP FUNCTION IF EXISTS public.misk_delete_bank_payment(uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_delete_recipe_sale(text, uuid) CASCADE;
DROP FUNCTION IF EXISTS public.misk_deleted_company_storage(text, text, integer) CASCADE;
DROP FUNCTION IF EXISTS public.misk_financing_delete(text, uuid) CASCADE;
DROP FUNCTION IF EXISTS public.misk_financing_pin(text, uuid, uuid[]) CASCADE;
DROP FUNCTION IF EXISTS public.misk_gl_replace_entry(text, uuid, jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.misk_import_payroll_list(text, uuid, text, jsonb, jsonb, uuid[], uuid[], text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_infra_db_stats() CASCADE;
DROP FUNCTION IF EXISTS public.misk_jobs_claim(text, integer, integer, integer) CASCADE;
DROP FUNCTION IF EXISTS public.misk_jobs_enqueue(text, jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.misk_jobs_finish(text, text, uuid, text, integer) CASCADE;
DROP FUNCTION IF EXISTS public.misk_jobs_stats(text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_kopia_sejf_wlaczony() CASCADE;
DROP FUNCTION IF EXISTS public.misk_kopia_zapisz_stan(text, text, bigint, integer, integer) CASCADE;
DROP FUNCTION IF EXISTS public.misk_lock_sales_invoice(text, uuid, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_payu_match(uuid, text, text, uuid, text, numeric, text, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_prepaid_restart(uuid, text, uuid[], date) CASCADE;
DROP FUNCTION IF EXISTS public.misk_prepaid_settle(uuid, text, jsonb, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_prepaid_unmark(uuid, text, uuid) CASCADE;
DROP FUNCTION IF EXISTS public.misk_prepaid_unsettle(uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_purge_company(text, text, text, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_purge_company_rest(text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_purge_old_tenders(timestamp with time zone) CASCADE;
DROP FUNCTION IF EXISTS public.misk_put_bank_payment(text, uuid, text, uuid, numeric, date, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_recalc_payroll_list(uuid, text, jsonb, numeric, numeric, numeric) CASCADE;
DROP FUNCTION IF EXISTS public.misk_recalc_sales_payments(text, uuid) CASCADE;
DROP FUNCTION IF EXISTS public.misk_recurring_guard() CASCADE;
DROP FUNCTION IF EXISTS public.misk_refresh_corrected(text, uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_refresh_corrections(text, uuid) CASCADE;
DROP FUNCTION IF EXISTS public.misk_reopen_month(text, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_replace_payroll_entries(uuid, jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.misk_restore_ops(text[], text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_revoke_accountant_shares(text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_save_document_tx(uuid, text, jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.misk_save_packages(jsonb, date, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_save_recipe_sale(text, date, jsonb, jsonb, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_service_period_guard() CASCADE;
DROP FUNCTION IF EXISTS public.misk_set_company_package(jsonb, jsonb, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_settle_purchase_correction(text, uuid, uuid, text, numeric, date) CASCADE;
DROP FUNCTION IF EXISTS public.misk_site_assignment_same_company() CASCADE;
DROP FUNCTION IF EXISTS public.misk_stale_staged_files(timestamp with time zone, timestamp with time zone, integer) CASCADE;
DROP FUNCTION IF EXISTS public.misk_tax_delete(text, uuid[]) CASCADE;
DROP FUNCTION IF EXISTS public.misk_tax_link(uuid, text, uuid, numeric, numeric, text, text, uuid) CASCADE;
DROP FUNCTION IF EXISTS public.misk_tax_recalc(jsonb, date) CASCADE;
DROP FUNCTION IF EXISTS public.misk_tax_unlink(uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.misk_tutorial_voice_claim(text, text, integer, integer, integer, integer, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.misk_tx_coverage(uuid) CASCADE;
DROP FUNCTION IF EXISTS public.misk_uid() CASCADE;
DROP FUNCTION IF EXISTS public.misk_user_company_ids() CASCADE;
DROP FUNCTION IF EXISTS public.misk_users_share_cascade() CASCADE;
DROP FUNCTION IF EXISTS public.office_billing_history_frozen() CASCADE;
DROP FUNCTION IF EXISTS public.office_price_version_capture() CASCADE;
DROP FUNCTION IF EXISTS public.office_time_segments_add(text, jsonb, text) CASCADE;
DROP FUNCTION IF EXISTS public.policy_reminder_deliver(uuid, uuid, text, text, jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.policy_reminders_claim(text, integer, integer) CASCADE;
DROP FUNCTION IF EXISTS public.policy_reminders_enqueue(date) CASCADE;
DROP FUNCTION IF EXISTS public.projects_check_parent() CASCADE;
DROP FUNCTION IF EXISTS public.related_party_common_nips(text[], integer) CASCADE;
DROP FUNCTION IF EXISTS public.related_party_turnover(text[], date, date, numeric) CASCADE;
DROP FUNCTION IF EXISTS public.reserve_ai_user_budget(text, text, timestamp with time zone, numeric, numeric, integer) CASCADE;
DROP FUNCTION IF EXISTS public.reserve_miska_question(text, text, text, text, text, timestamp with time zone, integer, integer) CASCADE;
DROP FUNCTION IF EXISTS public.ryczalt_related_party_log() CASCADE;
DROP FUNCTION IF EXISTS public.sales_invoice_issued_guard() CASCADE;
DROP FUNCTION IF EXISTS public.sales_invoice_items_issued_guard() CASCADE;
DROP FUNCTION IF EXISTS public.sales_invoice_payment_bank_dupe_guard() CASCADE;
DROP FUNCTION IF EXISTS public.sales_invoice_rate_guard() CASCADE;
DROP FUNCTION IF EXISTS public.sales_invoice_unlocked(public.sales_invoices) CASCADE;
DROP FUNCTION IF EXISTS public.site_traffic_report(date, date) CASCADE;
DROP FUNCTION IF EXISTS public.superadmin_action_log_guard() CASCADE;
DROP FUNCTION IF EXISTS public.tax_obligations_replace_bank_history() CASCADE;
DROP FUNCTION IF EXISTS public.usage_stats_purge(integer) CASCADE;
DROP FUNCTION IF EXISTS public.user_nav_add(date, text, text, text, text, text, text, integer) CASCADE;
CREATE OR REPLACE FUNCTION public.comm_package_return(p_take_key text, p_return_key text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  l public.comm_ledger%ROWTYPE;
  v_units INTEGER;
BEGIN
  SELECT * INTO l FROM public.comm_ledger WHERE idempotency_key = p_take_key;
  IF NOT FOUND OR l.package_id IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.comm_ledger WHERE idempotency_key = p_return_key) THEN RETURN false; END IF;
  v_units := COALESCE((l.meta->>'units')::INTEGER, 1);
  UPDATE public.comm_company_packages SET used = GREATEST(0, used - v_units),
    status = CASE WHEN status = 'used' THEN 'active' ELSE status END
    WHERE id = l.package_id;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, message_id, package_id, idempotency_key, meta)
    VALUES (l.company_id, 'package_return', 0, l.currency, l.message_id, l.package_id, p_return_key, l.meta);
  RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.comm_package_take(p_company text, p_channel text, p_category text, p_units integer, p_key text, p_message_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  p public.comm_company_packages%ROWTYPE;
  v_existing UUID;
BEGIN
  SELECT package_id INTO v_existing FROM public.comm_ledger WHERE idempotency_key = p_key;
  IF FOUND THEN RETURN v_existing; END IF;
  SELECT * INTO p FROM public.comm_company_packages
    WHERE company_id = p_company AND channel = p_channel AND status = 'active'
      AND (category IS NULL OR category = p_category)
      AND (expires_at IS NULL OR expires_at > now())
      AND quantity - used >= p_units
    ORDER BY expires_at NULLS LAST, purchased_at
    LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE public.comm_company_packages SET used = used + p_units,
    status = CASE WHEN used + p_units >= quantity THEN 'used' ELSE status END
    WHERE id = p.id;
  INSERT INTO public.comm_ledger (company_id, kind, amount, currency, message_id, package_id, idempotency_key, meta)
    VALUES (p_company, 'package_use', 0, p.currency, p_message_id, p.id, p_key, jsonb_build_object('units', p_units, 'category', p_category));
  RETURN p.id;
END $$;
CREATE OR REPLACE FUNCTION public.company_storage_bytes(p_company text, p_until timestamp with time zone) RETURNS bigint
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'storage'
    AS $$
  select
    coalesce((select sum(octet_length(k.xml_content)) from public.ksef_imported_invoices k
              where k.company_id = p_company and k.xml_content is not null
                and coalesce(k.xml_downloaded_at, k.created_at) < p_until), 0)
  + coalesce((select sum(d.file_size) from public.documents d
              where d.company_id = p_company and d.created_at < p_until), 0)
  + coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o
              where left(o.name, length(p_company) + 1) = p_company || '/' and o.created_at < p_until), 0)
$$;
CREATE OR REPLACE FUNCTION public.misk_activity_capture() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  h json;
  v_actor text;
  v_op text;
  o jsonb;
  n jsonb;
  d_old jsonb;
  d_new jsonb;
  r jsonb;
  v_company text;
  v_row text;
  v_parent text;
  v_label text;
  v_block text;
  s_old record;
  s_new record;
  v_edit text;
  v_since timestamptz;
  v_conf record;
BEGIN
  IF coalesce(current_setting('misk.undo_running', true), '') = 'on' THEN RETURN NULL; END IF;
  BEGIN
    h := nullif(current_setting('request.headers', true), '')::json;
  EXCEPTION WHEN others THEN
    h := NULL;
  END;
  v_actor := left(nullif(h ->> 'x-misk-user', ''), 80);
  IF v_actor IS NULL THEN RETURN NULL; END IF;
  v_op := left(coalesce(nullif(h ->> 'x-misk-op', ''), 'tx:' || txid_current()::text), 120);

  IF tg_op = 'UPDATE' THEN
    o := to_jsonb(OLD);
    n := to_jsonb(NEW);
    SELECT jsonb_object_agg(key, value) INTO d_old FROM jsonb_each(o)
      WHERE key NOT IN ('updated_at', 'last_seen_at', 'issuing_at') AND (n -> key) IS DISTINCT FROM value;
    IF d_old IS NULL THEN RETURN NULL; END IF;
    SELECT jsonb_object_agg(key, n -> key) INTO d_new FROM jsonb_each(d_old);
  ELSIF tg_op = 'DELETE' THEN
    o := to_jsonb(OLD);
    d_old := o;
  ELSE
    n := to_jsonb(NEW);
    d_new := n;
  END IF;
  r := coalesce(n, o);

  v_row := r ->> 'id';
  v_parent := coalesce(r ->> 'invoice_id', r ->> 'project_id', r ->> 'worker_id', r ->> 'offer_id');
  IF tg_table_name = 'companies' THEN
    v_company := r ->> 'id';
  ELSE
    v_company := r ->> 'company_id';
  END IF;
  IF v_company IS NULL AND tg_table_name = 'sales_invoice_items' THEN
    SELECT company_id::text INTO v_company FROM public.sales_invoices WHERE id::text = r ->> 'invoice_id';
  END IF;
  IF v_company IS NULL THEN RETURN NULL; END IF;

  -- „Ktoś zmienił to w międzyczasie”: tylko dla rekordu wskazanego przez formularz (x-misk-edit)
  v_edit := nullif(h ->> 'x-misk-edit', '');
  IF v_edit IS NOT NULL AND tg_op <> 'INSERT' AND coalesce(h ->> 'x-misk-force', '') <> '1' THEN
    BEGIN
      v_since := (h ->> 'x-misk-since')::timestamptz;
    EXCEPTION WHEN others THEN
      v_since := NULL;
    END;
    IF v_since IS NOT NULL AND split_part(v_edit, ':', 2) IN (v_row, v_parent) THEN
      SELECT l.actor, l.created_at, coalesce(u.name, u.email, 'інша особа') AS who INTO v_conf
      FROM public.company_activity_log l
      LEFT JOIN public.users u ON u.id::text = l.actor
      WHERE l.created_at > v_since
        AND l.actor <> v_actor
        AND l.undone_at IS NULL
        AND (l.row_key = split_part(v_edit, ':', 2) OR l.parent_key = split_part(v_edit, ':', 2))
      ORDER BY l.created_at DESC
      LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'MISK_CONFLICT|%|%', v_conf.who, to_char(v_conf.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  SELECT * INTO s_old FROM public.misk_activity_strip(d_old);
  SELECT * INTO s_new FROM public.misk_activity_strip(d_new);

  -- Czego „Cofnij” nie ruszy
  IF v_row IS NULL THEN
    v_block := 'Цю зміну неможливо скасувати автоматично.';
  ELSIF tg_table_name = 'sales_invoices' AND (
      (tg_op <> 'DELETE' AND n ->> 'status' = 'issued' AND (o IS NULL OR o ->> 'status' IS DISTINCT FROM 'issued'))
      OR (tg_op = 'DELETE' AND (o ->> 'status' = 'issued' OR o ->> 'ksef_number' IS NOT NULL))
      OR (tg_op = 'UPDATE' AND EXISTS (SELECT 1 FROM jsonb_object_keys(d_new) k WHERE k LIKE 'ksef%' OR k = 'number'))
    ) THEN
    v_block := 'Виписаний рахунок неможливо скасувати. Зробіть коригування або анулюйте рахунок.';
  ELSIF tg_table_name = 'companies' AND tg_op = 'DELETE' THEN
    v_block := 'Видалення фірми неможливо скасувати.';
  ELSIF cardinality(s_old.removed) > 0 AND tg_op = 'DELETE' THEN
    v_block := 'Цей запис мав дані, які історія не зберігає – його неможливо відновити.';
  ELSIF cardinality(s_new.removed) > 0 AND tg_op = 'UPDATE' THEN
    v_block := 'Ця зміна стосувалася даних, які історія не зберігає.';
  END IF;

  v_label := left(coalesce(
    r ->> 'number', r ->> 'invoice_number', r ->> 'name', r ->> 'title', r ->> 'full_name',
    nullif(trim(coalesce(r ->> 'first_name', '') || ' ' || coalesce(r ->> 'last_name', '')), ''),
    r ->> 'file_name', r ->> 'filename', r ->> 'original_name', r ->> 'code', r ->> 'description', r ->> 'label'
  ), 160);

  INSERT INTO public.company_activity_log
    (company_id, actor, op_id, table_name, row_key, parent_key, action, record_label, page, old_data, new_data, undoable, undo_block)
  VALUES (
    v_company, v_actor, v_op, tg_table_name, v_row, v_parent, tg_op, v_label,
    left(nullif(h ->> 'x-misk-page', ''), 200),
    s_old.kept, s_new.kept, v_block IS NULL, v_block
  );
  RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION public.misk_phone_key(p text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT CASE
    WHEN d = '' THEN NULL
    WHEN length(d) = 9 THEN '380' || d
    WHEN length(d) = 10 AND left(d, 1) = '0' THEN '380' || substr(d, 2)
    ELSE d
  END
  FROM (SELECT regexp_replace(coalesce(p, ''), '\D', '', 'g') AS d) x
$$;
CREATE OR REPLACE FUNCTION public.misk_undo_ops(p_ops text[], p_actor text, p_company text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  l record;
  cur jsonb;
  later record;
  k text;
  cols text;
  sets text;
  cnt integer := 0;
BEGIN
  PERFORM set_config('misk.undo_running', 'on', true);
  FOR l IN
    SELECT * FROM public.company_activity_log
    WHERE op_id = ANY(p_ops) AND company_id = p_company AND undone_at IS NULL
    ORDER BY id DESC
    FOR UPDATE
  LOOP
    IF l.actor <> p_actor THEN
      RAISE EXCEPTION 'Скасувати можна лише власні зміни.' USING ERRCODE = 'P0001';
    END IF;
    IF NOT l.undoable THEN
      RAISE EXCEPTION '%', coalesce(l.undo_block, 'Цю зміну неможливо скасувати.') USING ERRCODE = 'P0001';
    END IF;
    IF to_regclass(format('public.%I', l.table_name)) IS NULL THEN
      RAISE EXCEPTION 'Цю зміну вже неможливо скасувати.' USING ERRCODE = 'P0001';
    END IF;

    -- Ktoś inny zmienił ten rekord później?
    SELECT a.created_at, coalesce(u.name, u.email, 'інша особа') AS who INTO later
    FROM public.company_activity_log a
    LEFT JOIN public.users u ON u.id::text = a.actor
    WHERE a.table_name = l.table_name AND a.row_key = l.row_key AND a.id > l.id
      AND a.undone_at IS NULL AND NOT (a.op_id = ANY(p_ops))
    ORDER BY a.id DESC LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'Неможливо скасувати: «%» потім змінив(ла) %. Спочатку скасуйте новіші зміни або виправте вручну.',
        coalesce(l.record_label, 'запис'), later.who USING ERRCODE = 'P0001';
    END IF;

    EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE t.id::text = $1', l.table_name) INTO cur USING l.row_key;

    IF l.action = 'INSERT' THEN
      IF cur IS NOT NULL THEN
        EXECUTE format('DELETE FROM public.%I WHERE id::text = $1', l.table_name) USING l.row_key;
      END IF;
    ELSIF l.action = 'UPDATE' THEN
      IF cur IS NULL THEN
        RAISE EXCEPTION 'Неможливо скасувати: «%» пізніше видалено.', coalesce(l.record_label, 'запис') USING ERRCODE = 'P0001';
      END IF;
      FOR k IN SELECT jsonb_object_keys(l.new_data) LOOP
        IF (cur -> k) IS DISTINCT FROM (l.new_data -> k) THEN
          RAISE EXCEPTION 'Неможливо скасувати: «%» змінився тим часом.', coalesce(l.record_label, 'запис') USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
      SELECT string_agg(format('%I = r.%I', a.attname, a.attname), ', ') INTO sets
      FROM pg_attribute a
      WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND a.attgenerated = '' AND l.old_data ? a.attname;
      IF sets IS NOT NULL THEN
        EXECUTE format('UPDATE public.%I t SET %s FROM jsonb_populate_record(NULL::public.%I, $1) r WHERE t.id::text = $2',
          l.table_name, sets, l.table_name) USING l.old_data, l.row_key;
      END IF;
    ELSE
      IF cur IS NULL THEN
        SELECT string_agg(format('%I', a.attname), ', ') INTO cols
        FROM pg_attribute a
        WHERE a.attrelid = format('public.%I', l.table_name)::regclass AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attgenerated = '' AND l.old_data ? a.attname;
        EXECUTE format('INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)',
          l.table_name, cols, cols, l.table_name) USING l.old_data;
      END IF;
    END IF;

    UPDATE public.company_activity_log SET undone_at = now(), undone_by = p_actor WHERE id = l.id;
    cnt := cnt + 1;
  END LOOP;
  RETURN cnt;
END;
$_$;
CREATE OR REPLACE FUNCTION public.misk_users_phone_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE k text;
BEGIN
  IF NEW.phone IS NULL OR NEW.phone = '' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.phone IS NOT DISTINCT FROM NEW.phone
     AND OLD.is_demo IS NOT DISTINCT FROM NEW.is_demo AND OLD.role IS NOT DISTINCT FROM NEW.role THEN
    RETURN NEW;
  END IF;
  k := public.misk_phone_key(NEW.phone);
  IF k IS NULL THEN RETURN NEW; END IF;
  IF NEW.is_demo IS TRUE THEN
    IF EXISTS (SELECT 1 FROM public.users o WHERE o.id <> NEW.id AND public.misk_phone_key(o.phone) = k) THEN
      NEW.phone := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.role IS DISTINCT FROM 'super_admin' AND EXISTS (
       SELECT 1 FROM public.users o
        WHERE o.id <> NEW.id AND o.is_demo IS NOT TRUE AND o.role IS DISTINCT FROM 'super_admin'
          AND public.misk_phone_key(o.phone) = k) THEN
    RAISE EXCEPTION 'phone_taken: numer jest już przypisany do innego konta' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) RETURNS integer
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.office_time_auto (user_id, company_id, work_date, seconds, updated_at)
  VALUES (p_user, p_company, p_date, least(greatest(p_seconds, 0), 86400), now())
  ON CONFLICT (user_id, company_id, work_date)
  DO UPDATE SET seconds = least(public.office_time_auto.seconds + greatest(excluded.seconds, 0), 86400), updated_at = now()
  RETURNING seconds;
$$;
DROP FUNCTION IF EXISTS public.office_year_revenue(text[], date, date);
CREATE OR REPLACE FUNCTION public.office_year_revenue(company_ids text[], d_from date, d_to date) RETURNS TABLE(company_id text, sales_net numeric, cash_net numeric)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH own_sales AS (
    SELECT s.company_id, s.ksef_number, coalesce(s.net_pln, s.net_total, 0) AS net
    FROM sales_invoices s
    WHERE s.company_id = ANY(company_ids) AND s.issue_date BETWEEN d_from AND d_to
      AND coalesce(s.status, '') NOT IN ('draft', 'cancelled')
      AND upper(coalesce(s.kind, '')) NOT IN ('PROFORMA', 'PRO')
  ),
  ksef_sales AS (
    SELECT k.company_id, coalesce(k.net_pln, k.net_amount, 0) AS net
    FROM ksef_imported_invoices k
    WHERE k.company_id = ANY(company_ids) AND k.issue_date BETWEEN d_from AND d_to
      AND k.subject_type = 'Subject1'
      AND coalesce(k.review_status, '') <> 'hidden'
      AND NOT EXISTS (SELECT 1 FROM own_sales o WHERE o.company_id = k.company_id AND o.ksef_number IS NOT NULL AND o.ksef_number = k.ksef_number)
  ),
  sales AS (
    SELECT company_id, sum(net) AS net FROM (
      SELECT company_id, net FROM own_sales UNION ALL SELECT company_id, net FROM ksef_sales
    ) x GROUP BY 1
  ),
  cash AS (
    SELECT c.company_id, sum(coalesce(c.net_total, 0)) AS net
    FROM cash_register_reports c
    WHERE c.company_id = ANY(company_ids)
      AND c.period_month BETWEEN to_char(d_from, 'YYYY-MM') AND to_char(d_to, 'YYYY-MM')
    GROUP BY 1
  )
  SELECT id, coalesce(s.net, 0), coalesce(c.net, 0)
  FROM unnest(company_ids) AS id
  LEFT JOIN sales s ON s.company_id = id
  LEFT JOIN cash c ON c.company_id = id
$$;
CREATE OR REPLACE FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) RETURNS void
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  INSERT INTO public.user_activity_daily (day, user_id, company_id, path, tab, visits, seconds, last_at)
  VALUES (p_day, p_user, p_company, p_path, coalesce(p_tab, ''), greatest(p_visits, 0), greatest(p_seconds, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), path, tab)
  DO UPDATE SET visits = public.user_activity_daily.visits + excluded.visits,
                seconds = public.user_activity_daily.seconds + excluded.seconds,
                last_at = now();
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;
REVOKE ALL ON FUNCTION public.office_year_revenue(text[], date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.office_year_revenue(text[], date, date) TO service_role;
ALTER TABLE public.ksef_error_logs DROP CONSTRAINT IF EXISTS ksef_error_logs_user_id_fkey;
ALTER TABLE public.tax_obligation_payments DROP CONSTRAINT IF EXISTS tax_obligation_payments_bank_transaction_id_fkey;
ALTER TABLE public.tax_obligation_payments DROP CONSTRAINT IF EXISTS tax_obligation_payments_obligation_id_fkey;
ALTER TABLE public.aml_client_cards DROP CONSTRAINT IF EXISTS aml_client_cards_pkey;
ALTER TABLE public.office_client_settings DROP CONSTRAINT IF EXISTS office_client_settings_pkey;
ALTER TABLE public.office_staff_rates DROP CONSTRAINT IF EXISTS office_staff_rates_pkey;
ALTER TABLE public.office_status_marks DROP CONSTRAINT IF EXISTS office_status_marks_pkey;
ALTER TABLE public.office_time_auto DROP CONSTRAINT IF EXISTS office_time_auto_pkey;
ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check CHECK ((kind = ANY (ARRAY['contract'::text, 'annex'::text, 'pit2'::text, 'statement'::text, 'id'::text, 'medical'::text, 'garnishment'::text, 'sick_leave'::text, 'termination'::text, 'work_certificate'::text, 'training'::text, 'leave_request'::text, 'other'::text, 'height_work'::text, 'psychotech'::text, 'sanitary'::text, 'license'::text, 'certificate'::text, 'diploma'::text, 'residence_card'::text, 'work_permit'::text, 'passport'::text, 'required_other'::text, 'udt_operator'::text, 'sep'::text, 'driving_license'::text, 'operator_authorization'::text]))) NOT VALID;
ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check CHECK ((type = ANY (ARRAY['missing_documents'::text, 'document_received'::text, 'reminder'::text, 'system'::text, 'retention_reminder'::text, 'bank_uncovered'::text, 'tax_due'::text, 'tax_missing_info'::text, 'policy_reminder'::text, 'payment_due'::text, 'contract_reminder'::text, 'medical_reminder'::text, 'site_protocol_submitted'::text]))) NOT VALID;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_accounting_records_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_accounting_records_check CHECK (((accounting_records IS NULL) OR (accounting_records = ANY (ARRAY['kpir'::text, 'ewidencja_przychodow'::text, 'pelna_ksiegowosc'::text, 'brak'::text])))) NOT VALID;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_status_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'suspended'::text, 'pending'::text]))) NOT VALID;
ALTER TABLE public.company_access_events DROP CONSTRAINT IF EXISTS company_access_events_action_check;
ALTER TABLE public.company_access_events ADD CONSTRAINT company_access_events_action_check CHECK ((action = ANY (ARRAY['invited'::text, 'invite_revoked'::text, 'granted'::text, 'changed'::text, 'removed'::text, 'share_confirmed'::text]))) NOT VALID;
ALTER TABLE public.company_bank_accounts DROP CONSTRAINT IF EXISTS company_bank_accounts_source_chk;
ALTER TABLE public.company_bank_accounts ADD CONSTRAINT company_bank_accounts_source_chk CHECK ((source = ANY (ARRAY['manual'::text, 'statement'::text, 'detected'::text]))) NOT VALID;
ALTER TABLE public.mf_submissions DROP CONSTRAINT IF EXISTS mf_submissions_status_check;
ALTER TABLE public.mf_submissions ADD CONSTRAINT mf_submissions_status_check CHECK ((status = ANY (ARRAY['prepared'::text, 'sent'::text, 'done'::text, 'rejected'::text, 'error'::text]))) NOT VALID;
ALTER TABLE public.tax_obligation_payments DROP CONSTRAINT IF EXISTS tax_obligation_payments_amount_check;
ALTER TABLE public.tax_obligation_payments ADD CONSTRAINT tax_obligation_payments_amount_check CHECK ((amount > (0)::numeric)) NOT VALID;
ALTER TABLE public.zus_client_settings DROP CONSTRAINT IF EXISTS zus_client_settings_owner_pesel_check;
ALTER TABLE public.zus_client_settings ADD CONSTRAINT zus_client_settings_owner_pesel_check CHECK (((owner_pesel IS NULL) OR (owner_pesel ~ '^\d{11}$'::text))) NOT VALID;
DROP POLICY IF EXISTS "Users can create ai_suggestions for their company" ON public.ai_suggestions;
CREATE POLICY "Users can create ai_suggestions for their company" ON public.ai_suggestions FOR INSERT TO authenticated WITH CHECK ((((user_id)::text = (auth.uid())::text) AND (company_id IN ( SELECT company_users.company_id
   FROM public.company_users
  WHERE (company_users.user_id = (auth.uid())::text)))));
DROP POLICY IF EXISTS "Users can create integration requests for their company" ON public.integration_requests;
CREATE POLICY "Users can create integration requests for their company" ON public.integration_requests FOR INSERT TO authenticated WITH CHECK ((((user_id)::text = (auth.uid())::text) AND (company_id IN ( SELECT company_users.company_id
   FROM public.company_users
  WHERE (company_users.user_id = (auth.uid())::text)))));
DROP POLICY IF EXISTS "Users can view ai_suggestions from their company" ON public.ai_suggestions;
CREATE POLICY "Users can view ai_suggestions from their company" ON public.ai_suggestions FOR SELECT TO authenticated USING ((company_id IN ( SELECT company_users.company_id
   FROM public.company_users
  WHERE (company_users.user_id = (auth.uid())::text))));
DROP POLICY IF EXISTS "Users can view integration requests from their company" ON public.integration_requests;
CREATE POLICY "Users can view integration requests from their company" ON public.integration_requests FOR SELECT TO authenticated USING ((company_id IN ( SELECT company_users.company_id
   FROM public.company_users
  WHERE (company_users.user_id = (auth.uid())::text))));
DROP POLICY IF EXISTS "users_can_insert_own_ksef_errors" ON public.ksef_error_logs;
CREATE POLICY users_can_insert_own_ksef_errors ON public.ksef_error_logs FOR INSERT WITH CHECK ((auth.uid() = user_id));
DROP POLICY IF EXISTS "users_can_update_own_ksef_errors" ON public.ksef_error_logs;
CREATE POLICY users_can_update_own_ksef_errors ON public.ksef_error_logs FOR UPDATE USING ((auth.uid() = user_id));
DROP POLICY IF EXISTS "users_can_view_own_ksef_errors" ON public.ksef_error_logs;
CREATE POLICY users_can_view_own_ksef_errors ON public.ksef_error_logs FOR SELECT USING ((auth.uid() = user_id));
ALTER TABLE public.aml_client_cards ALTER COLUMN office_key DROP NOT NULL;
ALTER TABLE public.company_financing ALTER COLUMN agreed_amount TYPE numeric, ALTER COLUMN interest_rate TYPE numeric;
ALTER TABLE public.ksef_xml_runs ALTER COLUMN current_company_id TYPE uuid USING current_company_id::uuid;
ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT array_append(array_append('{site_workers,cash_register}'::text[], 'tire_storage'::text), 'bookings'::text);
DELETE FROM public.mf_submissions WHERE company_id IS NULL;
ALTER TABLE public.mf_submissions ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE public.ai_assistant_usage
  DROP COLUMN IF EXISTS cache_read_tokens CASCADE,
  DROP COLUMN IF EXISTS cache_write_tokens CASCADE,
  DROP COLUMN IF EXISTS cost_usd CASCADE;
ALTER TABLE public.ai_token_usage
  DROP COLUMN IF EXISTS cost_usd CASCADE;
ALTER TABLE public.aml_persons
  DROP COLUMN IF EXISTS office_key CASCADE;
ALTER TABLE public.aml_tx_reviews
  DROP COLUMN IF EXISTS office_key CASCADE;
ALTER TABLE public.companies
  DROP COLUMN IF EXISTS limit_settings CASCADE,
  DROP COLUMN IF EXISTS tax_history_filled_at CASCADE,
  DROP COLUMN IF EXISTS is_platform CASCADE,
  DROP COLUMN IF EXISTS hidden_tabs CASCADE;
ALTER TABLE public.company_bank_accounts
  DROP COLUMN IF EXISTS opening_balance CASCADE,
  DROP COLUMN IF EXISTS opening_balance_date CASCADE,
  DROP COLUMN IF EXISTS opening_balance_source CASCADE,
  DROP COLUMN IF EXISTS statement_reminder CASCADE;
ALTER TABLE public.company_cash_entries
  DROP COLUMN IF EXISTS request_key CASCADE;
ALTER TABLE public.company_users
  DROP COLUMN IF EXISTS hidden_modules CASCADE,
  DROP COLUMN IF EXISTS hidden_tabs CASCADE,
  DROP COLUMN IF EXISTS miska_proposals_off CASCADE;
ALTER TABLE public.documents
  DROP COLUMN IF EXISTS folder_key CASCADE,
  DROP COLUMN IF EXISTS company_contract_id CASCADE;
ALTER TABLE public.email_inbound_log
  DROP COLUMN IF EXISTS resume_count CASCADE;
ALTER TABLE public.employees
  DROP COLUMN IF EXISTS tax_office_code CASCADE,
  DROP COLUMN IF EXISTS voluntary_sickness CASCADE,
  DROP COLUMN IF EXISTS request_key CASCADE;
ALTER TABLE public.employment_contracts
  DROP COLUMN IF EXISTS employment_kind CASCADE,
  DROP COLUMN IF EXISTS contract_date CASCADE,
  DROP COLUMN IF EXISTS sign_place CASCADE,
  DROP COLUMN IF EXISTS position CASCADE,
  DROP COLUMN IF EXISTS work_time CASCADE,
  DROP COLUMN IF EXISTS other_pay CASCADE,
  DROP COLUMN IF EXISTS payment_method CASCADE,
  DROP COLUMN IF EXISTS representative CASCADE,
  DROP COLUMN IF EXISTS notes CASCADE;
ALTER TABLE public.fixed_assets
  DROP COLUMN IF EXISTS book_method CASCADE,
  DROP COLUMN IF EXISTS book_rate CASCADE,
  DROP COLUMN IF EXISTS book_degressive_factor CASCADE,
  DROP COLUMN IF EXISTS book_opening_depreciation CASCADE,
  DROP COLUMN IF EXISTS acquisition_type CASCADE,
  DROP COLUMN IF EXISTS disposal_type CASCADE,
  DROP COLUMN IF EXISTS disposal_document CASCADE,
  DROP COLUMN IF EXISTS disposal_ksef CASCADE;
ALTER TABLE public.gl_entries
  DROP COLUMN IF EXISTS reversal_of CASCADE,
  DROP COLUMN IF EXISTS hash CASCADE,
  DROP COLUMN IF EXISTS prev_hash CASCADE,
  DROP COLUMN IF EXISTS ai_confidence CASCADE,
  DROP COLUMN IF EXISTS ai_reason CASCADE;
ALTER TABLE public.gl_fiscal_years
  DROP COLUMN IF EXISTS reopen_reason CASCADE,
  DROP COLUMN IF EXISTS reopened_by CASCADE,
  DROP COLUMN IF EXISTS reopened_at CASCADE;
ALTER TABLE public.kpir_overrides
  DROP COLUMN IF EXISTS ryczalt_kind CASCADE,
  DROP COLUMN IF EXISTS ryczalt_related CASCADE,
  DROP COLUMN IF EXISTS ryczalt_subject CASCADE,
  DROP COLUMN IF EXISTS ryczalt_revenue_date CASCADE;
ALTER TABLE public.ksef_imported_invoices
  DROP COLUMN IF EXISTS wz_check CASCADE,
  DROP COLUMN IF EXISTS wz_status CASCADE,
  DROP COLUMN IF EXISTS wz_approved_at CASCADE,
  DROP COLUMN IF EXISTS wz_approved_by CASCADE,
  DROP COLUMN IF EXISTS pay_requested_at CASCADE,
  DROP COLUMN IF EXISTS pay_requested_by CASCADE,
  DROP COLUMN IF EXISTS pay_requested_by_name CASCADE,
  DROP COLUMN IF EXISTS pay_request_note CASCADE,
  DROP COLUMN IF EXISTS gl_account CASCADE,
  DROP COLUMN IF EXISTS client_question CASCADE,
  DROP COLUMN IF EXISTS client_question_at CASCADE,
  DROP COLUMN IF EXISTS client_question_by CASCADE,
  DROP COLUMN IF EXISTS client_answer CASCADE,
  DROP COLUMN IF EXISTS client_answer_known CASCADE,
  DROP COLUMN IF EXISTS client_answer_at CASCADE,
  DROP COLUMN IF EXISTS client_answer_by CASCADE,
  DROP COLUMN IF EXISTS corrections_total CASCADE,
  DROP COLUMN IF EXISTS not_mine_at CASCADE,
  DROP COLUMN IF EXISTS not_mine_by CASCADE,
  DROP COLUMN IF EXISTS not_mine_by_name CASCADE,
  DROP COLUMN IF EXISTS not_mine_reason CASCADE,
  DROP COLUMN IF EXISTS not_mine_note CASCADE,
  DROP COLUMN IF EXISTS not_mine_prev CASCADE,
  DROP COLUMN IF EXISTS not_mine_confirmed_at CASCADE,
  DROP COLUMN IF EXISTS not_mine_confirmed_by_name CASCADE,
  DROP COLUMN IF EXISTS not_mine_seller_notified_at CASCADE,
  DROP COLUMN IF EXISTS not_mine_ksef_reported_at CASCADE,
  DROP COLUMN IF EXISTS own_check CASCADE,
  DROP COLUMN IF EXISTS car_split CASCADE;
ALTER TABLE public.mail_account_members
  DROP COLUMN IF EXISTS read_only CASCADE;
ALTER TABLE public.mf_submissions
  DROP COLUMN IF EXISTS sent_xml CASCADE,
  DROP COLUMN IF EXISTS user_id CASCADE;
ALTER TABLE public.miska_knowledge
  DROP COLUMN IF EXISTS valid_from CASCADE,
  DROP COLUMN IF EXISTS valid_to CASCADE,
  DROP COLUMN IF EXISTS source CASCADE;
ALTER TABLE public.miska_reminders
  DROP COLUMN IF EXISTS end_date CASCADE,
  DROP COLUMN IF EXISTS all_day CASCADE;
ALTER TABLE public.miska_user_prefs
  DROP COLUMN IF EXISTS quiet_mode CASCADE;
ALTER TABLE public.office_client_settings
  DROP COLUMN IF EXISTS id CASCADE,
  DROP COLUMN IF EXISTS office_key CASCADE;
ALTER TABLE public.office_commission_offices
  DROP COLUMN IF EXISTS suspended_at CASCADE,
  DROP COLUMN IF EXISTS suspended_reason CASCADE,
  DROP COLUMN IF EXISTS suspended_by CASCADE,
  DROP COLUMN IF EXISTS status CASCADE,
  DROP COLUMN IF EXISTS verified_at CASCADE,
  DROP COLUMN IF EXISTS verified_by CASCADE,
  DROP COLUMN IF EXISTS status_note CASCADE;
ALTER TABLE public.office_commissions
  DROP COLUMN IF EXISTS planned_invoice_id CASCADE,
  DROP COLUMN IF EXISTS vat_rate CASCADE,
  DROP COLUMN IF EXISTS source_currency CASCADE,
  DROP COLUMN IF EXISTS exchange_rate CASCADE,
  DROP COLUMN IF EXISTS zero_reason CASCADE;
ALTER TABLE public.office_staff_rates
  DROP COLUMN IF EXISTS office_key CASCADE;
ALTER TABLE public.office_status_marks
  DROP COLUMN IF EXISTS office_key CASCADE;
ALTER TABLE public.office_time_auto
  DROP COLUMN IF EXISTS office_key CASCADE;
ALTER TABLE public.office_time_entries
  DROP COLUMN IF EXISTS office_key CASCADE,
  DROP COLUMN IF EXISTS request_key CASCADE;
ALTER TABLE public.personal_accounts
  DROP COLUMN IF EXISTS inbox_token CASCADE,
  DROP COLUMN IF EXISTS pesel CASCADE,
  DROP COLUMN IF EXISTS nip CASCADE;
ALTER TABLE public.pit_settings
  DROP COLUMN IF EXISTS ryczalt_default_kind CASCADE,
  DROP COLUMN IF EXISTS ryczalt_default_subject CASCADE;
ALTER TABLE public.projects
  DROP COLUMN IF EXISTS kind CASCADE,
  DROP COLUMN IF EXISTS country CASCADE,
  DROP COLUMN IF EXISTS parent_id CASCADE;
ALTER TABLE public.received_delivery_note_lines
  DROP COLUMN IF EXISTS unit_price CASCADE,
  DROP COLUMN IF EXISTS net_amount CASCADE;
ALTER TABLE public.received_delivery_notes
  DROP COLUMN IF EXISTS reminded_at CASCADE;
ALTER TABLE public.recurring_invoices
  DROP COLUMN IF EXISTS extra_items CASCADE,
  DROP COLUMN IF EXISTS service_price_mode CASCADE;
ALTER TABLE public.sales_invoice_payments
  DROP COLUMN IF EXISTS request_key CASCADE;
ALTER TABLE public.sales_invoices
  DROP COLUMN IF EXISTS ksef_skipped_at CASCADE,
  DROP COLUMN IF EXISTS ksef_skipped_by CASCADE,
  DROP COLUMN IF EXISTS recurring_run_date CASCADE,
  DROP COLUMN IF EXISTS share_token_expires_at CASCADE,
  DROP COLUMN IF EXISTS ksef_skip_reason CASCADE,
  DROP COLUMN IF EXISTS shop_order_id CASCADE,
  DROP COLUMN IF EXISTS service_client_id CASCADE,
  DROP COLUMN IF EXISTS service_months CASCADE,
  DROP COLUMN IF EXISTS service_separate CASCADE,
  DROP COLUMN IF EXISTS corrections_total CASCADE,
  DROP COLUMN IF EXISTS request_key CASCADE,
  DROP COLUMN IF EXISTS request_hash CASCADE;
ALTER TABLE public.shop_orders
  DROP COLUMN IF EXISTS invoice_claimed_at CASCADE;
ALTER TABLE public.site_protocols
  DROP COLUMN IF EXISTS ksef_invoice_id CASCADE;
ALTER TABLE public.site_work_entries
  DROP COLUMN IF EXISTS project_auto CASCADE;
ALTER TABLE public.site_worker_assignments
  DROP COLUMN IF EXISTS role_name CASCADE,
  DROP COLUMN IF EXISTS custom_role_id CASCADE;
ALTER TABLE public.supplier_prepaid_accounts
  DROP COLUMN IF EXISTS settling_at CASCADE;
ALTER TABLE public.tax_obligations
  DROP COLUMN IF EXISTS source CASCADE;
ALTER TABLE public.users
  DROP COLUMN IF EXISTS demo_verified_at CASCADE,
  DROP COLUMN IF EXISTS wa_default_company_id CASCADE,
  DROP COLUMN IF EXISTS wa_default_asked_at CASCADE,
  DROP COLUMN IF EXISTS passkey_enabled_at CASCADE,
  DROP COLUMN IF EXISTS passkey_challenge CASCADE,
  DROP COLUMN IF EXISTS passkey_challenge_at CASCADE,
  DROP COLUMN IF EXISTS brand_color CASCADE;
ALTER TABLE public.zus_client_settings
  DROP COLUMN IF EXISTS business_start CASCADE,
  DROP COLUMN IF EXISTS mzp_months_used CASCADE,
  DROP COLUMN IF EXISTS mzp_used_until CASCADE,
  DROP COLUMN IF EXISTS mzp_verified_at CASCADE,
  DROP COLUMN IF EXISTS mzp_verified_by CASCADE;
ALTER TABLE public.zus_months
  DROP COLUMN IF EXISTS title_code CASCADE;
ALTER TABLE ONLY public.aml_client_cards
    ADD CONSTRAINT aml_client_cards_pkey PRIMARY KEY (company_id);
ALTER TABLE ONLY public.office_client_settings
    ADD CONSTRAINT office_client_settings_pkey PRIMARY KEY (company_id);
ALTER TABLE ONLY public.office_staff_rates
    ADD CONSTRAINT office_staff_rates_pkey PRIMARY KEY (user_id);
ALTER TABLE ONLY public.office_status_marks
    ADD CONSTRAINT office_status_marks_pkey PRIMARY KEY (company_id, period, kind);
ALTER TABLE ONLY public.office_time_auto
    ADD CONSTRAINT office_time_auto_pkey PRIMARY KEY (user_id, company_id, work_date);
ALTER TABLE ONLY public.ksef_error_logs
    ADD CONSTRAINT ksef_error_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.tax_obligation_payments
    ADD CONSTRAINT tax_obligation_payments_bank_transaction_id_fkey FOREIGN KEY (bank_transaction_id) REFERENCES public.bank_transactions(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.tax_obligation_payments
    ADD CONSTRAINT tax_obligation_payments_obligation_id_fkey FOREIGN KEY (obligation_id) REFERENCES public.tax_obligations(id) ON DELETE CASCADE;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'aml_tx_reviews_company_id_item_key_key' AND conrelid = 'public.aml_tx_reviews'::regclass) THEN
    ALTER TABLE ONLY public.aml_tx_reviews ADD CONSTRAINT aml_tx_reviews_company_id_item_key_key UNIQUE (company_id, item_key);
  END IF;
END $c$;
CREATE INDEX IF NOT EXISTS ai_assistant_usage_company_created_idx ON public.ai_assistant_usage USING btree (company_id, created_at);
CREATE INDEX IF NOT EXISTS documents_company_file_sha256_idx ON public.documents USING btree (company_id, file_sha256) WHERE (file_sha256 IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_accounting_profiles_company ON public.accounting_profiles USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_account ON public.bank_transactions USING btree (company_id, bank_account_id, booking_date DESC);
CREATE INDEX IF NOT EXISTS idx_client_notifications_company ON public.client_notifications USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_company_activity_actor ON public.company_activity_log USING btree (actor, company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_company_created ON public.documents USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_faq_patterns_intent ON public.faq_patterns USING btree (intent_key);
CREATE INDEX IF NOT EXISTS idx_ksef_auth_sessions_session_id ON public.ksef_auth_sessions USING btree (session_id);
CREATE INDEX IF NOT EXISTS idx_ksef_integrations_company_id ON public.ksef_integrations USING btree (company_id);
CREATE INDEX IF NOT EXISTS idx_monthly_checklists_company_month ON public.monthly_checklists USING btree (company_id, month);
CREATE INDEX IF NOT EXISTS idx_referral_codes_code ON public.accountant_referral_codes USING btree (code);
CREATE INDEX IF NOT EXISTS idx_system_settings_key ON public.system_settings USING btree (key);
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_rate_missing_idx ON public.ksef_imported_invoices USING btree (company_id, currency) WHERE ((exchange_rate IS NULL) AND (currency IS NOT NULL) AND (issue_date IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS mail_accounts_user_email_uidx ON public.mail_accounts USING btree (user_id, lower(email));
GRANT ALL ON FUNCTION public.fa_sale_date(xml text, fallback date) TO anon;
GRANT ALL ON FUNCTION public.fa_sale_date(xml text, fallback date) TO authenticated;
GRANT ALL ON FUNCTION public.fa_sale_date(xml text, fallback date) TO service_role;
GRANT ALL ON FUNCTION public.ksef_invoice_set_sale_date() TO anon;
GRANT ALL ON FUNCTION public.ksef_invoice_set_sale_date() TO authenticated;
GRANT ALL ON FUNCTION public.ksef_invoice_set_sale_date() TO service_role;
GRANT ALL ON FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]) TO anon;
GRANT ALL ON FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]) TO authenticated;
GRANT ALL ON FUNCTION public.misk_activity_strip(d jsonb, OUT kept jsonb, OUT removed text[]) TO service_role;
GRANT ALL ON FUNCTION public.misk_phone_key(p text) TO anon;
GRANT ALL ON FUNCTION public.misk_phone_key(p text) TO authenticated;
GRANT ALL ON FUNCTION public.misk_phone_key(p text) TO service_role;
GRANT ALL ON FUNCTION public.misk_users_phone_guard() TO anon;
GRANT ALL ON FUNCTION public.misk_users_phone_guard() TO authenticated;
GRANT ALL ON FUNCTION public.misk_users_phone_guard() TO service_role;
GRANT ALL ON FUNCTION public.miska_learning_category() TO anon;
GRANT ALL ON FUNCTION public.miska_learning_category() TO authenticated;
GRANT ALL ON FUNCTION public.miska_learning_category() TO service_role;
REVOKE ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) TO service_role;
GRANT ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) TO anon;
GRANT ALL ON FUNCTION public.office_document_counters(company_ids text[], d_from date, d_to date) TO authenticated;
REVOKE ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) TO service_role;
GRANT ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) TO anon;
GRANT ALL ON FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer) TO authenticated;
REVOKE SELECT ON TABLE public.sales_invoices FROM authenticated;
REVOKE ALL ON FUNCTION public.update_system_settings_updated_at() FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_system_settings_updated_at() TO service_role;
GRANT ALL ON FUNCTION public.update_system_settings_updated_at() TO anon;
GRANT ALL ON FUNCTION public.update_system_settings_updated_at() TO authenticated;
REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC;
GRANT ALL ON FUNCTION public.update_updated_at_column() TO service_role;
GRANT ALL ON FUNCTION public.update_updated_at_column() TO anon;
GRANT ALL ON FUNCTION public.update_updated_at_column() TO authenticated;
REVOKE ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) TO service_role;
GRANT ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) TO anon;
GRANT ALL ON FUNCTION public.user_action_add(p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer) TO authenticated;
REVOKE ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) TO service_role;
GRANT ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) TO anon;
GRANT ALL ON FUNCTION public.user_activity_add(p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer) TO authenticated;
REVOKE SELECT ON TABLE public.invoice_contractors FROM authenticated;
REVOKE SELECT ON TABLE public.ksef_imported_invoices FROM authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO PUBLIC, anon, authenticated;

-- ===== Сума в гривні (net_pln, vat_pln, gross_pln) =====
-- Обчислювані колонки мали 'PLN' як валюту обліку: рахунок у злотих рахувався без курсу. Валюта обліку тут UAH.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT table_name AS t, column_name AS k, generation_expression AS e
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name IN ('sales_invoices', 'ksef_imported_invoices')
       AND column_name IN ('net_pln', 'vat_pln', 'gross_pln') AND is_generated = 'ALWAYS'
       AND generation_expression LIKE '%''UAH''%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP COLUMN %I', c.t, c.k);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN %I numeric GENERATED ALWAYS AS (%s) STORED',
                   c.t, c.k, replace(c.e, '''UAH''', '''PLN'''));
  END LOOP;
END $$;
ALTER TABLE public.shop_settlement_ops ALTER COLUMN currency SET DEFAULT 'PLN';
ALTER TABLE public.shop_orders ALTER COLUMN currency SET DEFAULT 'PLN';
ALTER TABLE public.office_commissions ALTER COLUMN currency SET DEFAULT 'PLN';
