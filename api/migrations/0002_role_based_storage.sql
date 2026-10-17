-- Migration: 0002_role_based_storage.sql
-- Description: Adds role-based storage columns to forms, responses, admin_users, and creates form_assets and submission_idempotency tables.

-- 1. Update forms table
ALTER TABLE forms ADD COLUMN storage_provider TEXT DEFAULT 'none';
ALTER TABLE forms ADD COLUMN drive_file_id TEXT;
ALTER TABLE forms ADD COLUMN version INTEGER DEFAULT 1;

-- 2. Update responses table
ALTER TABLE responses ADD COLUMN storage_provider TEXT DEFAULT 'd1';
ALTER TABLE responses ADD COLUMN drive_file_id TEXT;
ALTER TABLE responses ADD COLUMN status TEXT DEFAULT 'submitted';
ALTER TABLE responses ADD COLUMN attachment_count INTEGER DEFAULT 0;
ALTER TABLE responses ADD COLUMN content_hash TEXT;

-- 3. Update admin_users table
ALTER TABLE admin_users ADD COLUMN storage_provider TEXT DEFAULT 'none';
ALTER TABLE admin_users ADD COLUMN drive_status TEXT DEFAULT 'not_connected';
ALTER TABLE admin_users ADD COLUMN drive_refresh_token_encrypted TEXT;
ALTER TABLE admin_users ADD COLUMN drive_root_folder_id TEXT;
ALTER TABLE admin_users ADD COLUMN drive_email TEXT;
ALTER TABLE admin_users ADD COLUMN drive_connected_at INTEGER;
ALTER TABLE admin_users ADD COLUMN drive_error_message TEXT;

-- 4. Create form_assets table
CREATE TABLE IF NOT EXISTS form_assets (
    id TEXT PRIMARY KEY,
    form_id TEXT NOT NULL,
    owner_user_id TEXT NOT NULL,
    storage_provider TEXT NOT NULL,         -- 'google_drive' | 'cloudinary' | 'legacy_cloudinary'
    drive_file_id TEXT,
    cloudinary_public_id TEXT,
    cloudinary_url TEXT,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    asset_type TEXT NOT NULL,               -- 'logo' | 'banner' | 'field_image' | 'response_attachment'
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_form_assets_form_id ON form_assets(form_id);
CREATE INDEX IF NOT EXISTS idx_form_assets_owner ON form_assets(owner_user_id);

-- 5. Create submission_idempotency table
CREATE TABLE IF NOT EXISTS submission_idempotency (
    idempotency_key TEXT PRIMARY KEY,
    form_id TEXT NOT NULL,
    response_id INTEGER,
    response_data TEXT,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sub_idempotency_form ON submission_idempotency(form_id);
