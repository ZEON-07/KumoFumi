-- Custom Forms Database Schema for Cloudflare D1

-- Forms table
CREATE TABLE IF NOT EXISTS forms (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    config TEXT NOT NULL,           
    design TEXT NOT NULL,         
    script_url TEXT,
    spreadsheet_url TEXT,
    sheet_tab TEXT,
    status TEXT DEFAULT 'open',      
    created_at INTEGER NOT NULL,     
    updated_at INTEGER NOT NULL,
    created_by TEXT,
    storage_provider TEXT DEFAULT 'none',
    drive_file_id TEXT,
    version INTEGER DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_forms_slug ON forms(slug);
CREATE INDEX IF NOT EXISTS idx_forms_status ON forms(status);
CREATE INDEX IF NOT EXISTS idx_forms_created_by ON forms(created_by);

-- Responses table
CREATE TABLE IF NOT EXISTS responses (
    id INTEGER PRIMARY KEY,
    form_slug TEXT NOT NULL,
    form_id TEXT NOT NULL,
    data TEXT NOT NULL,              
    submitted_at INTEGER NOT NULL,
    storage_provider TEXT DEFAULT 'd1',
    drive_file_id TEXT,
    status TEXT DEFAULT 'submitted',
    attachment_count INTEGER DEFAULT 0,
    content_hash TEXT
);

CREATE INDEX IF NOT EXISTS idx_responses_form_slug ON responses(form_slug);
CREATE INDEX IF NOT EXISTS idx_responses_submitted_at ON responses(submitted_at);

-- Response identities table (Multiple Response Protection)
CREATE TABLE IF NOT EXISTS response_identities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    form_id TEXT NOT NULL,
    response_id INTEGER NOT NULL,
    protection_mode TEXT NOT NULL,
    identity_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(form_id, protection_mode, identity_hash)
);

CREATE INDEX IF NOT EXISTS idx_response_identities_form_id ON response_identities(form_id);
CREATE INDEX IF NOT EXISTS idx_response_identities_hash ON response_identities(form_id, protection_mode, identity_hash);

-- Images table (R2 tracking)
CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,             
    filename TEXT NOT NULL,
    r2_key TEXT NOT NULL,
    r2_url TEXT NOT NULL,
    uploaded_at INTEGER NOT NULL,
    form_id TEXT,
    size_bytes INTEGER DEFAULT 0,
    uploaded_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_images_form_id ON images(form_id);
CREATE INDEX IF NOT EXISTS idx_images_uploaded_by ON images(uploaded_by);

-- Form stats cache
CREATE TABLE IF NOT EXISTS form_stats (
    form_slug TEXT PRIMARY KEY,
    response_count INTEGER DEFAULT 0,
    last_response_at INTEGER
);

-- User accounts (Public users, sub-admins, and super-admin metadata)
CREATE TABLE IF NOT EXISTS admin_users (
    id TEXT PRIMARY KEY,
    name TEXT,
    username TEXT UNIQUE NOT NULL COLLATE NOCASE,
    normalized_username TEXT UNIQUE,
    email TEXT UNIQUE COLLATE NOCASE,
    normalized_email TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    role TEXT DEFAULT 'user',               -- 'user' | 'admin' | 'superadmin'
    plan TEXT DEFAULT 'free',               -- 'free' | 'pro' | 'admin'
    status TEXT DEFAULT 'active',           -- 'active' | 'banned' | 'deleted'
    token_version INTEGER DEFAULT 1,
    storage_used_bytes INTEGER DEFAULT 0,
    storage_provider TEXT DEFAULT 'none',   -- 'none' | 'google_drive' | 'cloudinary'
    drive_status TEXT DEFAULT 'not_connected', -- 'not_connected' | 'connected' | 'permission_expired' | 'storage_error' | 'reconnect_required'
    drive_refresh_token_encrypted TEXT,
    drive_root_folder_id TEXT,
    drive_email TEXT,
    drive_connected_at INTEGER,
    drive_error_message TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    banned_at INTEGER,
    banned_by TEXT,
    ban_reason TEXT,
    deleted_at INTEGER,
    deleted_by TEXT,
    delete_reason TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_username ON admin_users(username);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_norm_user ON admin_users(normalized_username);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_norm_email ON admin_users(normalized_email);
CREATE INDEX IF NOT EXISTS idx_admin_users_status ON admin_users(status);
CREATE INDEX IF NOT EXISTS idx_admin_users_plan ON admin_users(plan);

-- Permanent Reserved Identities Table
CREATE TABLE IF NOT EXISTS reserved_identities (
    id TEXT PRIMARY KEY,
    identity_type TEXT NOT NULL,            -- 'username' | 'email'
    normalized_value TEXT UNIQUE NOT NULL,
    reason TEXT,
    user_id TEXT,
    created_at INTEGER NOT NULL,
    created_by TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_reserved_identities_value ON reserved_identities(normalized_value);
CREATE INDEX IF NOT EXISTS idx_reserved_identities_type ON reserved_identities(identity_type);

-- Per-User Plan Limit Overrides Table
CREATE TABLE IF NOT EXISTS plan_overrides (
    user_id TEXT PRIMARY KEY,
    max_forms INTEGER,
    max_pages_per_form INTEGER,
    max_fields_per_form INTEGER,
    max_responses_per_form INTEGER,
    max_total_responses INTEGER,
    max_storage_bytes INTEGER,
    max_file_size_bytes INTEGER,
    updated_at INTEGER
);

-- Audit Log Table
CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    target_user_id TEXT,
    details TEXT,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs(target_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);

-- Password Reset Tokens Table
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    used_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_reset_token_hash ON password_reset_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_reset_token_user ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_reset_token_expires ON password_reset_tokens(expires_at);

-- Form Assets table (opaque asset references for protected streaming)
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

-- Idempotency table for response submissions
CREATE TABLE IF NOT EXISTS submission_idempotency (
    idempotency_key TEXT PRIMARY KEY,
    form_id TEXT NOT NULL,
    response_id INTEGER,
    response_data TEXT,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sub_idempotency_form ON submission_idempotency(form_id);

