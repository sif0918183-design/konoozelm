-- ============================================================================
-- Supabase Schema Migration: PaymentWings Card Donations Support
-- FOR TEST / STAGING DATABASE ONLY - DO NOT RUN DIRECTLY ON PRODUCTION
-- ============================================================================

-- 1. Make transaction_hash nullable so card donations do not store fake blockchain hashes
ALTER TABLE donations ALTER COLUMN transaction_hash DROP NOT NULL;

-- 2. Add payment_method column to differentiate card donations from direct crypto
ALTER TABLE donations ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'direct_crypto';

-- 3. Add gateway transaction tracking fields with unique constraint for idempotency
ALTER TABLE donations ADD COLUMN IF NOT EXISTS gateway_txn_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_donations_gateway_txn_id ON donations(gateway_txn_id) WHERE gateway_txn_id IS NOT NULL;

-- 4. Add untrusted gateway reported status from webhooks (for informational logging only)
ALTER TABLE donations ADD COLUMN IF NOT EXISTS gateway_reported_status TEXT;

-- 5. Add admin manual verification & auditing fields
ALTER TABLE donations ADD COLUMN IF NOT EXISTS admin_verified_by TEXT;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS admin_verified_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS admin_notes TEXT;

-- 6. Add fee and net amount fields (for gateway accounting if available)
ALTER TABLE donations ADD COLUMN IF NOT EXISTS fee NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE donations ADD COLUMN IF NOT EXISTS net_amount NUMERIC(12, 2) DEFAULT 0;

-- 7. Performance index for payment method filtering
CREATE INDEX IF NOT EXISTS idx_donations_payment_method ON donations(payment_method);
