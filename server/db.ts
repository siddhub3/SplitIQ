import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import {
  DEFAULT_AI_MODEL,
  DEFAULT_BASE_CRM_URL,
  DEFAULT_PERSONAL_DOMAINS,
  DEFAULT_ROLE_PREFIXES,
  detectAiProvider,
  resolveEffectiveAiModel,
  type AiProvider,
  type Phase1Result,
  type Phase2Result,
  type PipelineSessionState,
  type PipelineSettings,
  type PublicUser,
  type ResolvedAiProvider,
  type SecurityAuditLogEntry,
  type UserRole,
  type UserStatus,
} from '../shared/pipelineTypes.js';
import {
  hashPassword,
  hashSessionToken,
  SESSION_TTL_MS,
  validatePasswordStrength,
} from './security.js';

const { Pool } = pg;

const DATA_DIR = path.resolve(
  process.env.DATA_DIR || path.join(process.cwd(), 'data'),
);
const DB_PATH = path.join(DATA_DIR, 'pipeline.db');

export function getDefaultSettings(): PipelineSettings {
  return {
    baseCrmUrl: DEFAULT_BASE_CRM_URL,
    rolePrefixes: [...DEFAULT_ROLE_PREFIXES],
    personalDomains: [...DEFAULT_PERSONAL_DOMAINS],
    knownBusinessDomains: [],
    aiVerificationEnabled: true,
    aiProvider: 'auto',
    aiBaseUrl: '',
    aiModel: DEFAULT_AI_MODEL,
    geminiApiKey: '',
  };
}

export function resolveServerAiCredentials(raw: PipelineSettings): {
  apiKey: string;
  provider: ResolvedAiProvider;
  model: string;
  baseUrl: string;
} {
  const storedKey = (raw.geminiApiKey ?? '').trim();
  const envKey = (
    process.env.AI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.ANTHROPIC_API_KEY ||
    process.env.OPENROUTER_API_KEY ||
    process.env.GROQ_API_KEY ||
    ''
  ).trim();
  const apiKey = storedKey || envKey;
  const baseUrl = (raw.aiBaseUrl ?? '').trim();
  const provider = detectAiProvider(
    apiKey,
    raw.aiProvider ?? 'auto',
    baseUrl,
    raw.aiModel,
  );
  const model = resolveEffectiveAiModel(provider, raw.aiModel);
  return { apiKey, provider, model, baseUrl };
}

function maskKey(key: string): string {
  const k = key.trim();
  if (!k) return '';
  if (k.length <= 8) return '••••';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

export interface DbUserRow {
  id: number;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  status: UserStatus;
  can_export: number;
  must_change_password: number;
  failed_attempts: number;
  locked_until: string | null;
  created_at: string;
  last_login_at: string | null;
}

interface SettingsDbRow {
  base_crm_url: string;
  role_prefixes_json: string;
  personal_domains_json: string;
  known_business_domains_json: string;
  ai_verification_enabled: boolean;
  ai_provider: string;
  ai_base_url: string;
  ai_model: string;
  gemini_api_key: string;
  updated_at: string;
}

interface ActiveSessionDbRow {
  phase1_json: string | null;
  phase2_json: string | null;
}

interface DbDriver {
  readonly backendName: 'sqlite' | 'postgres';
  initSchema(): Promise<void>;
  getSettingsRow(): Promise<SettingsDbRow | null>;
  upsertSettingsRow(row: SettingsDbRow): Promise<void>;
  getActiveSessionRow(): Promise<ActiveSessionDbRow | null>;
  ensureActiveSessionRow(nowIso: string): Promise<void>;
  savePhase1Json(phase1Json: string, nowIso: string): Promise<void>;
  savePhase2Json(phase2Json: string, nowIso: string): Promise<void>;
  clearActiveSession(nowIso: string): Promise<void>;
  getUserCount(): Promise<number>;
  getActiveAdminCount(): Promise<number>;
  getUserByEmail(email: string): Promise<DbUserRow | null>;
  getUserById(id: number): Promise<DbUserRow | null>;
  listUsers(): Promise<DbUserRow[]>;
  insertUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: UserRole;
    status: UserStatus;
    canExport: boolean;
    mustChangePassword: boolean;
    createdAt: string;
  }): Promise<DbUserRow>;
  updateUserRow(
    id: number,
    fields: {
      name: string;
      role: UserRole;
      status: UserStatus;
      canExport: boolean;
      passwordHash: string;
      mustChangePassword: boolean;
    },
  ): Promise<DbUserRow>;
  deleteUserRow(id: number): Promise<void>;
  updateFailedLogin(
    userId: number,
    attempts: number,
    lockedUntil: string | null,
  ): Promise<void>;
  updateSuccessfulLogin(userId: number, nowIso: string): Promise<DbUserRow>;
  insertAuthSession(
    tokenHash: string,
    userId: number,
    expiresAt: string,
    ip: string,
    userAgent: string,
    nowIso: string,
  ): Promise<void>;
  getUserBySessionTokenHash(
    tokenHash: string,
    nowIso: string,
  ): Promise<DbUserRow | null>;
  deleteAuthSessionByHash(tokenHash: string): Promise<void>;
  deleteUserSessions(userId: number): Promise<void>;
  insertAuditLog(
    eventType: string,
    actorEmail: string,
    targetEmail: string | null,
    detail: string,
    ip: string,
    nowIso: string,
  ): Promise<void>;
  listAuditLogs(limit: number): Promise<SecurityAuditLogEntry[]>;
  close(): Promise<void>;
}

function toIsoString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function normalizePgUserRow(raw: Record<string, unknown>): DbUserRow {
  return {
    id: Number(raw.id),
    email: String(raw.email),
    name: String(raw.name),
    password_hash: String(raw.password_hash),
    role: raw.role as UserRole,
    status: raw.status as UserStatus,
    can_export: raw.can_export ? 1 : 0,
    must_change_password: raw.must_change_password ? 1 : 0,
    failed_attempts: Number(raw.failed_attempts ?? 0),
    locked_until: toIsoString(raw.locked_until),
    created_at: toIsoString(raw.created_at) ?? new Date().toISOString(),
    last_login_at: toIsoString(raw.last_login_at),
  };
}

export function toPublicUser(row: DbUserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    canExport: Boolean(row.can_export),
    mustChangePassword: Boolean(row.must_change_password),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

class SqliteDriver implements DbDriver {
  public readonly backendName = 'sqlite' as const;
  private db: DatabaseSync | null = null;

  constructor(private readonly dbPath: string) {}

  private getDb(): DatabaseSync {
    if (!this.db) {
      if (this.dbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
      }
      this.db = new DatabaseSync(this.dbPath);
    }
    return this.db;
  }

  public async initSchema(): Promise<void> {
    const db = this.getDb();
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        base_crm_url TEXT NOT NULL,
        role_prefixes_json TEXT NOT NULL,
        personal_domains_json TEXT NOT NULL,
        known_business_domains_json TEXT NOT NULL DEFAULT '[]',
        ai_verification_enabled INTEGER NOT NULL DEFAULT 1,
        ai_provider TEXT NOT NULL DEFAULT 'auto',
        ai_base_url TEXT NOT NULL DEFAULT '',
        ai_model TEXT NOT NULL DEFAULT '${DEFAULT_AI_MODEL}',
        gemini_api_key TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS active_session (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        phase1_json TEXT,
        phase2_json TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'analyst')),
        status TEXT NOT NULL CHECK (status IN ('active', 'pending', 'disabled')),
        can_export INTEGER NOT NULL DEFAULT 1,
        must_change_password INTEGER NOT NULL DEFAULT 0,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        created_at TEXT NOT NULL,
        last_login_at TEXT
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS security_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        actor_email TEXT NOT NULL,
        target_email TEXT,
        detail TEXT NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
    `);

    const cols = db
      .prepare('PRAGMA table_info(settings)')
      .all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));

    if (!colNames.has('known_business_domains_json')) {
      db.exec(
        "ALTER TABLE settings ADD COLUMN known_business_domains_json TEXT NOT NULL DEFAULT '[]';",
      );
    }
    if (!colNames.has('ai_verification_enabled')) {
      db.exec(
        'ALTER TABLE settings ADD COLUMN ai_verification_enabled INTEGER NOT NULL DEFAULT 1;',
      );
    }
    if (!colNames.has('ai_model')) {
      db.exec(
        `ALTER TABLE settings ADD COLUMN ai_model TEXT NOT NULL DEFAULT '${DEFAULT_AI_MODEL}';`,
      );
    }
    if (!colNames.has('gemini_api_key')) {
      db.exec(
        "ALTER TABLE settings ADD COLUMN gemini_api_key TEXT NOT NULL DEFAULT '';",
      );
    }
    if (!colNames.has('ai_provider')) {
      db.exec(
        "ALTER TABLE settings ADD COLUMN ai_provider TEXT NOT NULL DEFAULT 'auto';",
      );
    }
    if (!colNames.has('ai_base_url')) {
      db.exec(
        "ALTER TABLE settings ADD COLUMN ai_base_url TEXT NOT NULL DEFAULT '';",
      );
    }
  }

  public async getSettingsRow(): Promise<SettingsDbRow | null> {
    const row = this.getDb()
      .prepare(
        `SELECT base_crm_url, role_prefixes_json, personal_domains_json,
                known_business_domains_json, ai_verification_enabled,
                ai_provider, ai_base_url, ai_model, gemini_api_key, updated_at
         FROM settings WHERE id = 1`,
      )
      .get() as
      | {
          base_crm_url: string;
          role_prefixes_json: string;
          personal_domains_json: string;
          known_business_domains_json: string;
          ai_verification_enabled: number;
          ai_provider?: string;
          ai_base_url?: string;
          ai_model: string;
          gemini_api_key: string;
          updated_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      base_crm_url: row.base_crm_url,
      role_prefixes_json: row.role_prefixes_json,
      personal_domains_json: row.personal_domains_json,
      known_business_domains_json: row.known_business_domains_json || '[]',
      ai_verification_enabled: Boolean(row.ai_verification_enabled),
      ai_provider: row.ai_provider || 'auto',
      ai_base_url: row.ai_base_url || '',
      ai_model: row.ai_model || DEFAULT_AI_MODEL,
      gemini_api_key: row.gemini_api_key || '',
      updated_at: row.updated_at,
    };
  }

  public async upsertSettingsRow(row: SettingsDbRow): Promise<void> {
    this.getDb()
      .prepare(
        `INSERT INTO settings (
           id, base_crm_url, role_prefixes_json, personal_domains_json,
           known_business_domains_json, ai_verification_enabled, ai_provider,
           ai_base_url, ai_model, gemini_api_key, updated_at
         )
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           base_crm_url = excluded.base_crm_url,
           role_prefixes_json = excluded.role_prefixes_json,
           personal_domains_json = excluded.personal_domains_json,
           known_business_domains_json = excluded.known_business_domains_json,
           ai_verification_enabled = excluded.ai_verification_enabled,
           ai_provider = excluded.ai_provider,
           ai_base_url = excluded.ai_base_url,
           ai_model = excluded.ai_model,
           gemini_api_key = excluded.gemini_api_key,
           updated_at = excluded.updated_at`,
      )
      .run(
        row.base_crm_url,
        row.role_prefixes_json,
        row.personal_domains_json,
        row.known_business_domains_json,
        row.ai_verification_enabled ? 1 : 0,
        row.ai_provider,
        row.ai_base_url,
        row.ai_model,
        row.gemini_api_key,
        row.updated_at,
      );
  }

  public async getActiveSessionRow(): Promise<ActiveSessionDbRow | null> {
    const row = this.getDb()
      .prepare('SELECT phase1_json, phase2_json FROM active_session WHERE id = 1')
      .get() as ActiveSessionDbRow | undefined;
    return row ?? null;
  }

  public async ensureActiveSessionRow(nowIso: string): Promise<void> {
    this.getDb()
      .prepare(
        `INSERT INTO active_session (id, phase1_json, phase2_json, updated_at)
         VALUES (1, NULL, NULL, ?)
         ON CONFLICT(id) DO NOTHING`,
      )
      .run(nowIso);
  }

  public async savePhase1Json(phase1Json: string, nowIso: string): Promise<void> {
    this.getDb()
      .prepare(
        'UPDATE active_session SET phase1_json = ?, phase2_json = NULL, updated_at = ? WHERE id = 1',
      )
      .run(phase1Json, nowIso);
  }

  public async savePhase2Json(phase2Json: string, nowIso: string): Promise<void> {
    this.getDb()
      .prepare(
        'UPDATE active_session SET phase2_json = ?, updated_at = ? WHERE id = 1',
      )
      .run(phase2Json, nowIso);
  }

  public async clearActiveSession(nowIso: string): Promise<void> {
    this.getDb()
      .prepare(
        'UPDATE active_session SET phase1_json = NULL, phase2_json = NULL, updated_at = ? WHERE id = 1',
      )
      .run(nowIso);
  }

  public async getUserCount(): Promise<number> {
    const row = this.getDb()
      .prepare('SELECT COUNT(*) as cnt FROM users')
      .get() as { cnt: number };
    return Number(row.cnt);
  }

  public async getActiveAdminCount(): Promise<number> {
    const row = this.getDb()
      .prepare(
        "SELECT COUNT(*) as cnt FROM users WHERE role = 'admin' AND status = 'active'",
      )
      .get() as { cnt: number };
    return Number(row.cnt);
  }

  public async getUserByEmail(email: string): Promise<DbUserRow | null> {
    const row = this.getDb()
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email) as DbUserRow | undefined;
    return row ?? null;
  }

  public async getUserById(id: number): Promise<DbUserRow | null> {
    const row = this.getDb()
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as DbUserRow | undefined;
    return row ?? null;
  }

  public async listUsers(): Promise<DbUserRow[]> {
    return this.getDb()
      .prepare(
        `SELECT * FROM users
         ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, created_at DESC`,
      )
      .all() as unknown as DbUserRow[];
  }

  public async insertUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: UserRole;
    status: UserStatus;
    canExport: boolean;
    mustChangePassword: boolean;
    createdAt: string;
  }): Promise<DbUserRow> {
    const info = this.getDb()
      .prepare(
        `INSERT INTO users (
           email, name, password_hash, role, status, can_export,
           must_change_password, failed_attempts, locked_until, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
      )
      .run(
        input.email,
        input.name,
        input.passwordHash,
        input.role,
        input.status,
        input.canExport ? 1 : 0,
        input.mustChangePassword ? 1 : 0,
        input.createdAt,
      );

    return (await this.getUserById(Number(info.lastInsertRowid)))!;
  }

  public async updateUserRow(
    id: number,
    fields: {
      name: string;
      role: UserRole;
      status: UserStatus;
      canExport: boolean;
      passwordHash: string;
      mustChangePassword: boolean;
    },
  ): Promise<DbUserRow> {
    this.getDb()
      .prepare(
        `UPDATE users SET
           name = ?,
           role = ?,
           status = ?,
           can_export = ?,
           password_hash = ?,
           must_change_password = ?,
           failed_attempts = CASE WHEN ? = 'active' THEN 0 ELSE failed_attempts END,
           locked_until = CASE WHEN ? = 'active' THEN NULL ELSE locked_until END
         WHERE id = ?`,
      )
      .run(
        fields.name,
        fields.role,
        fields.status,
        fields.canExport ? 1 : 0,
        fields.passwordHash,
        fields.mustChangePassword ? 1 : 0,
        fields.status,
        fields.status,
        id,
      );
    return (await this.getUserById(id))!;
  }

  public async deleteUserRow(id: number): Promise<void> {
    this.getDb().prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  public async updateFailedLogin(
    userId: number,
    attempts: number,
    lockedUntil: string | null,
  ): Promise<void> {
    this.getDb()
      .prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
      .run(attempts, lockedUntil, userId);
  }

  public async updateSuccessfulLogin(
    userId: number,
    nowIso: string,
  ): Promise<DbUserRow> {
    this.getDb()
      .prepare(
        'UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?',
      )
      .run(nowIso, userId);
    return (await this.getUserById(userId))!;
  }

  public async insertAuthSession(
    tokenHash: string,
    userId: number,
    expiresAt: string,
    ip: string,
    userAgent: string,
    nowIso: string,
  ): Promise<void> {
    const db = this.getDb();
    db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(nowIso);
    db.prepare(
      `INSERT INTO auth_sessions (token_hash, user_id, expires_at, ip, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(tokenHash, userId, expiresAt, ip, userAgent, nowIso);
  }

  public async getUserBySessionTokenHash(
    tokenHash: string,
    nowIso: string,
  ): Promise<DbUserRow | null> {
    const row = this.getDb()
      .prepare(
        `SELECT u.* FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`,
      )
      .get(tokenHash, nowIso) as DbUserRow | undefined;
    return row ?? null;
  }

  public async deleteAuthSessionByHash(tokenHash: string): Promise<void> {
    this.getDb()
      .prepare('DELETE FROM auth_sessions WHERE token_hash = ?')
      .run(tokenHash);
  }

  public async deleteUserSessions(userId: number): Promise<void> {
    this.getDb()
      .prepare('DELETE FROM auth_sessions WHERE user_id = ?')
      .run(userId);
  }

  public async insertAuditLog(
    eventType: string,
    actorEmail: string,
    targetEmail: string | null,
    detail: string,
    ip: string,
    nowIso: string,
  ): Promise<void> {
    this.getDb()
      .prepare(
        `INSERT INTO security_audit_logs (event_type, actor_email, target_email, detail, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(eventType, actorEmail, targetEmail, detail, ip, nowIso);
  }

  public async listAuditLogs(limit: number): Promise<SecurityAuditLogEntry[]> {
    const rows = this.getDb()
      .prepare(
        `SELECT id, event_type, actor_email, target_email, detail, ip, created_at
         FROM security_audit_logs
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{
      id: number;
      event_type: string;
      actor_email: string;
      target_email: string | null;
      detail: string;
      ip: string;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      eventType: r.event_type,
      actorEmail: r.actor_email,
      targetEmail: r.target_email,
      detail: r.detail,
      ip: r.ip,
      createdAt: r.created_at,
    }));
  }

  public async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

function buildPgPoolConfig(rawDatabaseUrl: string): pg.PoolConfig {
  let parsed: URL;
  try {
    parsed = new URL(rawDatabaseUrl);
  } catch {
    return { connectionString: rawDatabaseUrl, max: 10, idleTimeoutMillis: 30_000 };
  }

  const host = parsed.hostname.toLowerCase();
  const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
  const isLocalHost =
    host === 'localhost' || host === '127.0.0.1' || host === '::1';

  // Strip sslmode from URL so pg-connection-string does not override our explicit ssl object
  if (parsed.searchParams.has('sslmode')) {
    parsed.searchParams.delete('sslmode');
  }

  let ssl: pg.PoolConfig['ssl'] = false;
  if (sslMode !== 'disable' && (!isLocalHost || sslMode === 'require' || sslMode === 'verify-full')) {
    const caCert = (process.env.DATABASE_SSL_CA ?? '').trim();
    if (caCert) {
      ssl = { rejectUnauthorized: true, ca: caCert };
    } else {
      ssl = {
        rejectUnauthorized:
          process.env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'true',
      };
    }
  }

  return {
    connectionString: parsed.toString(),
    ssl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  };
}

class PostgresDriver implements DbDriver {
  public readonly backendName = 'postgres' as const;
  private pool: pg.Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool(buildPgPoolConfig(databaseUrl));
  }

  public async initSchema(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        base_crm_url TEXT NOT NULL,
        role_prefixes_json TEXT NOT NULL,
        personal_domains_json TEXT NOT NULL,
        known_business_domains_json TEXT NOT NULL DEFAULT '[]',
        ai_verification_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        ai_provider TEXT NOT NULL DEFAULT 'auto',
        ai_base_url TEXT NOT NULL DEFAULT '',
        ai_model TEXT NOT NULL DEFAULT '${DEFAULT_AI_MODEL}',
        gemini_api_key TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS active_session (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        phase1_json TEXT,
        phase2_json TEXT,
        updated_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'analyst')),
        status TEXT NOT NULL CHECK (status IN ('active', 'pending', 'disabled')),
        can_export BOOLEAN NOT NULL DEFAULT TRUE,
        must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        locked_until TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL,
        last_login_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL
      );

      CREATE TABLE IF NOT EXISTS security_audit_logs (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        event_type TEXT NOT NULL,
        actor_email TEXT NOT NULL,
        target_email TEXT,
        detail TEXT NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions (user_id);
      CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at);
      CREATE INDEX IF NOT EXISTS idx_security_audit_logs_created_at ON security_audit_logs (created_at DESC);

      ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
      ALTER TABLE active_session ENABLE ROW LEVEL SECURITY;
      ALTER TABLE users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
      ALTER TABLE security_audit_logs ENABLE ROW LEVEL SECURITY;
    `);

    // Revoke Data API role access when running on Supabase so tables are strictly backend-only
    await this.pool.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          REVOKE ALL ON TABLE settings, active_session, users, auth_sessions, security_audit_logs FROM anon;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          REVOKE ALL ON TABLE settings, active_session, users, auth_sessions, security_audit_logs FROM authenticated;
        END IF;
      END $$;
    `);
  }

  public async getSettingsRow(): Promise<SettingsDbRow | null> {
    const { rows } = await this.pool.query(
      `SELECT base_crm_url, role_prefixes_json, personal_domains_json,
              known_business_domains_json, ai_verification_enabled,
              ai_provider, ai_base_url, ai_model, gemini_api_key, updated_at
       FROM settings WHERE id = 1`,
    );
    const row = rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      base_crm_url: String(row.base_crm_url),
      role_prefixes_json: String(row.role_prefixes_json),
      personal_domains_json: String(row.personal_domains_json),
      known_business_domains_json: String(row.known_business_domains_json ?? '[]'),
      ai_verification_enabled: Boolean(row.ai_verification_enabled),
      ai_provider: String(row.ai_provider || 'auto'),
      ai_base_url: String(row.ai_base_url || ''),
      ai_model: String(row.ai_model || DEFAULT_AI_MODEL),
      gemini_api_key: String(row.gemini_api_key || ''),
      updated_at: toIsoString(row.updated_at) ?? new Date().toISOString(),
    };
  }

  public async upsertSettingsRow(row: SettingsDbRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO settings (
         id, base_crm_url, role_prefixes_json, personal_domains_json,
         known_business_domains_json, ai_verification_enabled, ai_provider,
         ai_base_url, ai_model, gemini_api_key, updated_at
       )
       VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT(id) DO UPDATE SET
         base_crm_url = EXCLUDED.base_crm_url,
         role_prefixes_json = EXCLUDED.role_prefixes_json,
         personal_domains_json = EXCLUDED.personal_domains_json,
         known_business_domains_json = EXCLUDED.known_business_domains_json,
         ai_verification_enabled = EXCLUDED.ai_verification_enabled,
         ai_provider = EXCLUDED.ai_provider,
         ai_base_url = EXCLUDED.ai_base_url,
         ai_model = EXCLUDED.ai_model,
         gemini_api_key = EXCLUDED.gemini_api_key,
         updated_at = EXCLUDED.updated_at`,
      [
        row.base_crm_url,
        row.role_prefixes_json,
        row.personal_domains_json,
        row.known_business_domains_json,
        row.ai_verification_enabled,
        row.ai_provider,
        row.ai_base_url,
        row.ai_model,
        row.gemini_api_key,
        row.updated_at,
      ],
    );
  }

  public async getActiveSessionRow(): Promise<ActiveSessionDbRow | null> {
    const { rows } = await this.pool.query(
      'SELECT phase1_json, phase2_json FROM active_session WHERE id = 1',
    );
    const row = rows[0] as
      | { phase1_json: string | null; phase2_json: string | null }
      | undefined;
    return row ?? null;
  }

  public async ensureActiveSessionRow(nowIso: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO active_session (id, phase1_json, phase2_json, updated_at)
       VALUES (1, NULL, NULL, $1)
       ON CONFLICT(id) DO NOTHING`,
      [nowIso],
    );
  }

  public async savePhase1Json(phase1Json: string, nowIso: string): Promise<void> {
    await this.pool.query(
      'UPDATE active_session SET phase1_json = $1, phase2_json = NULL, updated_at = $2 WHERE id = 1',
      [phase1Json, nowIso],
    );
  }

  public async savePhase2Json(phase2Json: string, nowIso: string): Promise<void> {
    await this.pool.query(
      'UPDATE active_session SET phase2_json = $1, updated_at = $2 WHERE id = 1',
      [phase2Json, nowIso],
    );
  }

  public async clearActiveSession(nowIso: string): Promise<void> {
    await this.pool.query(
      'UPDATE active_session SET phase1_json = NULL, phase2_json = NULL, updated_at = $1 WHERE id = 1',
      [nowIso],
    );
  }

  public async getUserCount(): Promise<number> {
    const { rows } = await this.pool.query(
      'SELECT COUNT(*)::int AS cnt FROM users',
    );
    return Number((rows[0] as { cnt: number }).cnt);
  }

  public async getActiveAdminCount(): Promise<number> {
    const { rows } = await this.pool.query(
      "SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin' AND status = 'active'",
    );
    return Number((rows[0] as { cnt: number }).cnt);
  }

  public async getUserByEmail(email: string): Promise<DbUserRow | null> {
    const { rows } = await this.pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email],
    );
    return rows[0] ? normalizePgUserRow(rows[0] as Record<string, unknown>) : null;
  }

  public async getUserById(id: number): Promise<DbUserRow | null> {
    const { rows } = await this.pool.query('SELECT * FROM users WHERE id = $1', [
      id,
    ]);
    return rows[0] ? normalizePgUserRow(rows[0] as Record<string, unknown>) : null;
  }

  public async listUsers(): Promise<DbUserRow[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM users
       ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, created_at DESC`,
    );
    return rows.map((r) => normalizePgUserRow(r as Record<string, unknown>));
  }

  public async insertUser(input: {
    email: string;
    name: string;
    passwordHash: string;
    role: UserRole;
    status: UserStatus;
    canExport: boolean;
    mustChangePassword: boolean;
    createdAt: string;
  }): Promise<DbUserRow> {
    const { rows } = await this.pool.query(
      `INSERT INTO users (
         email, name, password_hash, role, status, can_export,
         must_change_password, failed_attempts, locked_until, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, NULL, $8)
       RETURNING *`,
      [
        input.email,
        input.name,
        input.passwordHash,
        input.role,
        input.status,
        input.canExport,
        input.mustChangePassword,
        input.createdAt,
      ],
    );
    return normalizePgUserRow(rows[0] as Record<string, unknown>);
  }

  public async updateUserRow(
    id: number,
    fields: {
      name: string;
      role: UserRole;
      status: UserStatus;
      canExport: boolean;
      passwordHash: string;
      mustChangePassword: boolean;
    },
  ): Promise<DbUserRow> {
    const { rows } = await this.pool.query(
      `UPDATE users SET
         name = $1,
         role = $2,
         status = $3,
         can_export = $4,
         password_hash = $5,
         must_change_password = $6,
         failed_attempts = CASE WHEN $7 = 'active' THEN 0 ELSE failed_attempts END,
         locked_until = CASE WHEN $8 = 'active' THEN NULL ELSE locked_until END
       WHERE id = $9
       RETURNING *`,
      [
        fields.name,
        fields.role,
        fields.status,
        fields.canExport,
        fields.passwordHash,
        fields.mustChangePassword,
        fields.status,
        fields.status,
        id,
      ],
    );
    return normalizePgUserRow(rows[0] as Record<string, unknown>);
  }

  public async deleteUserRow(id: number): Promise<void> {
    await this.pool.query('DELETE FROM users WHERE id = $1', [id]);
  }

  public async updateFailedLogin(
    userId: number,
    attempts: number,
    lockedUntil: string | null,
  ): Promise<void> {
    await this.pool.query(
      'UPDATE users SET failed_attempts = $1, locked_until = $2 WHERE id = $3',
      [attempts, lockedUntil, userId],
    );
  }

  public async updateSuccessfulLogin(
    userId: number,
    nowIso: string,
  ): Promise<DbUserRow> {
    const { rows } = await this.pool.query(
      `UPDATE users
       SET failed_attempts = 0, locked_until = NULL, last_login_at = $1
       WHERE id = $2
       RETURNING *`,
      [nowIso, userId],
    );
    return normalizePgUserRow(rows[0] as Record<string, unknown>);
  }

  public async insertAuthSession(
    tokenHash: string,
    userId: number,
    expiresAt: string,
    ip: string,
    userAgent: string,
    nowIso: string,
  ): Promise<void> {
    await this.pool.query('DELETE FROM auth_sessions WHERE expires_at <= $1', [
      nowIso,
    ]);
    await this.pool.query(
      `INSERT INTO auth_sessions (token_hash, user_id, expires_at, ip, user_agent, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tokenHash, userId, expiresAt, ip, userAgent, nowIso],
    );
  }

  public async getUserBySessionTokenHash(
    tokenHash: string,
    nowIso: string,
  ): Promise<DbUserRow | null> {
    const { rows } = await this.pool.query(
      `SELECT u.* FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > $2 AND u.status = 'active'`,
      [tokenHash, nowIso],
    );
    return rows[0] ? normalizePgUserRow(rows[0] as Record<string, unknown>) : null;
  }

  public async deleteAuthSessionByHash(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM auth_sessions WHERE token_hash = $1', [
      tokenHash,
    ]);
  }

  public async deleteUserSessions(userId: number): Promise<void> {
    await this.pool.query('DELETE FROM auth_sessions WHERE user_id = $1', [
      userId,
    ]);
  }

  public async insertAuditLog(
    eventType: string,
    actorEmail: string,
    targetEmail: string | null,
    detail: string,
    ip: string,
    nowIso: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO security_audit_logs (event_type, actor_email, target_email, detail, ip, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [eventType, actorEmail, targetEmail, detail, ip, nowIso],
    );
  }

  public async listAuditLogs(limit: number): Promise<SecurityAuditLogEntry[]> {
    const { rows } = await this.pool.query(
      `SELECT id, event_type, actor_email, target_email, detail, ip, created_at
       FROM security_audit_logs
       ORDER BY id DESC
       LIMIT $1`,
      [limit],
    );

    return rows.map((r) => {
      const row = r as Record<string, unknown>;
      return {
        id: Number(row.id),
        eventType: String(row.event_type),
        actorEmail: String(row.actor_email),
        targetEmail: row.target_email ? String(row.target_email) : null,
        detail: String(row.detail),
        ip: String(row.ip ?? ''),
        createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
      };
    });
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }
}

export class PipelineStore {
  private initPromise: Promise<void> | null = null;

  constructor(private readonly driver: DbDriver) {}

  public get backendName(): 'sqlite' | 'postgres' {
    return this.driver.backendName;
  }

  public async init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.bootstrap().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  private async bootstrap(): Promise<void> {
    await this.driver.initSchema();

    const existingSettings = await this.driver.getSettingsRow();
    if (!existingSettings) {
      await this.saveSettings(getDefaultSettings());
    }

    await this.driver.ensureActiveSessionRow(new Date().toISOString());

    // Optional headless admin bootstrap via environment variables
    const rawAdminEmail = process.env.ADMIN_EMAIL ?? '';
    const envAdminEmail = rawAdminEmail.trim().toLowerCase();
    const envAdminPassword = process.env.ADMIN_PASSWORD ?? '';
    const userCount = await this.getUserCount();
    if (userCount === 0 && (envAdminEmail || envAdminPassword)) {
      if (!envAdminEmail || !envAdminPassword) {
        console.warn(
          '[bootstrap] Skipping env admin bootstrap: both ADMIN_EMAIL and ADMIN_PASSWORD must be set.',
        );
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(envAdminEmail)) {
        console.warn(
          '[bootstrap] Skipping env admin bootstrap: ADMIN_EMAIL is not a valid email address.',
        );
      } else {
        const pwError = validatePasswordStrength(envAdminPassword);
        if (pwError) {
          console.warn(
            `[bootstrap] Skipping env admin bootstrap: ADMIN_PASSWORD failed validation (${pwError})`,
          );
        } else {
          await this.createUser({
            email: envAdminEmail,
            name: (process.env.ADMIN_NAME ?? '').trim() || 'System Admin',
            password: envAdminPassword,
            role: 'admin',
            status: 'active',
            canExport: true,
            mustChangePassword: false,
          });
          await this.addAuditLog(
            'ADMIN_BOOTSTRAP',
            envAdminEmail,
            envAdminEmail,
            'Initial admin seeded from environment variables.',
            'local',
          );
          console.log(
            `[bootstrap] Initial admin account created for ${envAdminEmail}.`,
          );
        }
      }
    }
  }

  // ==================== Settings & Pipeline Session ====================

  public async getSettingsRaw(): Promise<PipelineSettings> {
    const row = await this.driver.getSettingsRow();
    if (!row) return getDefaultSettings();

    return {
      baseCrmUrl: row.base_crm_url,
      rolePrefixes: JSON.parse(row.role_prefixes_json) as string[],
      personalDomains: JSON.parse(row.personal_domains_json) as string[],
      knownBusinessDomains: JSON.parse(
        row.known_business_domains_json || '[]',
      ) as string[],
      aiVerificationEnabled: Boolean(row.ai_verification_enabled),
      aiProvider: (row.ai_provider as AiProvider) || 'auto',
      aiBaseUrl: row.ai_base_url || '',
      aiModel: row.ai_model || DEFAULT_AI_MODEL,
      geminiApiKey: row.gemini_api_key || '',
    };
  }

  public toPublicSettings(raw: PipelineSettings): PipelineSettings {
    const resolved = resolveServerAiCredentials(raw);
    return {
      baseCrmUrl: raw.baseCrmUrl,
      rolePrefixes: raw.rolePrefixes,
      personalDomains: raw.personalDomains,
      knownBusinessDomains: raw.knownBusinessDomains,
      aiVerificationEnabled: raw.aiVerificationEnabled,
      aiProvider: raw.aiProvider ?? 'auto',
      aiBaseUrl: raw.aiBaseUrl ?? '',
      aiModel: raw.aiModel,
      hasGeminiApiKey: resolved.apiKey.length > 0,
      maskedGeminiApiKey: resolved.apiKey ? maskKey(resolved.apiKey) : '',
      resolvedAiProvider: resolved.provider,
    };
  }

  public async getSettings(): Promise<PipelineSettings> {
    return this.toPublicSettings(await this.getSettingsRaw());
  }

  public async saveSettings(
    incoming: Partial<PipelineSettings> & { clearGeminiApiKey?: boolean },
  ): Promise<PipelineSettings> {
    const prev = await this.getSettingsRaw();

    let nextKey = prev.geminiApiKey ?? '';
    if (incoming.clearGeminiApiKey) {
      nextKey = '';
    } else if (
      typeof incoming.geminiApiKey === 'string' &&
      incoming.geminiApiKey.trim().length > 0
    ) {
      nextKey = incoming.geminiApiKey.trim();
    }

    const cleanPersonal = Array.from(
      new Set(
        (incoming.personalDomains ?? prev.personalDomains)
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean),
      ),
    );
    const personalSet = new Set(cleanPersonal);

    const cleanBusiness = Array.from(
      new Set(
        (incoming.knownBusinessDomains ?? prev.knownBusinessDomains)
          .map((d) => d.trim().toLowerCase())
          .filter((d) => Boolean(d) && !personalSet.has(d)),
      ),
    );

    const clean: PipelineSettings = {
      baseCrmUrl: (
        incoming.baseCrmUrl ??
        prev.baseCrmUrl ??
        DEFAULT_BASE_CRM_URL
      ).trim(),
      rolePrefixes: Array.from(
        new Set(
          (incoming.rolePrefixes ?? prev.rolePrefixes)
            .map((p) => p.trim().toLowerCase())
            .filter(Boolean),
        ),
      ),
      personalDomains: cleanPersonal,
      knownBusinessDomains: cleanBusiness,
      aiVerificationEnabled:
        typeof incoming.aiVerificationEnabled === 'boolean'
          ? incoming.aiVerificationEnabled
          : prev.aiVerificationEnabled,
      aiProvider:
        (incoming.aiProvider as AiProvider) ?? prev.aiProvider ?? 'auto',
      aiBaseUrl: (incoming.aiBaseUrl ?? prev.aiBaseUrl ?? '').trim(),
      aiModel: (incoming.aiModel ?? prev.aiModel ?? DEFAULT_AI_MODEL).trim(),
      geminiApiKey: nextKey,
    };

    await this.driver.upsertSettingsRow({
      base_crm_url: clean.baseCrmUrl,
      role_prefixes_json: JSON.stringify(clean.rolePrefixes),
      personal_domains_json: JSON.stringify(clean.personalDomains),
      known_business_domains_json: JSON.stringify(clean.knownBusinessDomains),
      ai_verification_enabled: clean.aiVerificationEnabled,
      ai_provider: clean.aiProvider ?? 'auto',
      ai_base_url: clean.aiBaseUrl ?? '',
      ai_model: clean.aiModel,
      gemini_api_key: clean.geminiApiKey ?? '',
      updated_at: new Date().toISOString(),
    });

    return clean;
  }

  public async getSession(): Promise<PipelineSessionState> {
    const settings = await this.getSettings();
    const row = await this.driver.getActiveSessionRow();

    return {
      settings,
      phase1: row?.phase1_json ? (JSON.parse(row.phase1_json) as Phase1Result) : null,
      phase2: row?.phase2_json ? (JSON.parse(row.phase2_json) as Phase2Result) : null,
    };
  }

  public async savePhase1(phase1: Phase1Result): Promise<void> {
    await this.driver.savePhase1Json(
      JSON.stringify(phase1),
      new Date().toISOString(),
    );
  }

  public async savePhase2(phase2: Phase2Result): Promise<void> {
    await this.driver.savePhase2Json(
      JSON.stringify(phase2),
      new Date().toISOString(),
    );
  }

  public async clearSession(): Promise<void> {
    await this.driver.clearActiveSession(new Date().toISOString());
  }

  // ==================== Users, Sessions & Security Audit ====================

  public async getUserCount(): Promise<number> {
    return this.driver.getUserCount();
  }

  public async getActiveAdminCount(): Promise<number> {
    return this.driver.getActiveAdminCount();
  }

  public async getUserByEmail(email: string): Promise<DbUserRow | null> {
    return this.driver.getUserByEmail(email.trim().toLowerCase());
  }

  public async getUserById(id: number): Promise<DbUserRow | null> {
    return this.driver.getUserById(id);
  }

  public async listUsers(): Promise<PublicUser[]> {
    const rows = await this.driver.listUsers();
    return rows.map(toPublicUser);
  }

  public async createUser(input: {
    email: string;
    name: string;
    password: string;
    role: UserRole;
    status: UserStatus;
    canExport: boolean;
    mustChangePassword?: boolean;
  }): Promise<PublicUser> {
    const created = await this.driver.insertUser({
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      passwordHash: hashPassword(input.password),
      role: input.role,
      status: input.status,
      canExport: input.canExport,
      mustChangePassword: Boolean(input.mustChangePassword),
      createdAt: new Date().toISOString(),
    });
    return toPublicUser(created);
  }

  public async updateUser(
    id: number,
    updates: {
      name?: string;
      role?: UserRole;
      status?: UserStatus;
      canExport?: boolean;
      newPassword?: string;
      mustChangePassword?: boolean;
    },
  ): Promise<PublicUser> {
    const existing = await this.getUserById(id);
    if (!existing) {
      throw new Error('User not found.');
    }

    const nextRole = updates.role ?? existing.role;
    const nextStatus = updates.status ?? existing.status;

    if (
      existing.role === 'admin' &&
      existing.status === 'active' &&
      (nextRole !== 'admin' || nextStatus !== 'active') &&
      (await this.getActiveAdminCount()) <= 1
    ) {
      throw new Error('Cannot demote or disable the last active Admin.');
    }

    const nextName =
      typeof updates.name === 'string' && updates.name.trim()
        ? updates.name.trim()
        : existing.name;
    const nextCanExport =
      typeof updates.canExport === 'boolean'
        ? updates.canExport
        : Boolean(existing.can_export);
    const nextMustChange =
      typeof updates.mustChangePassword === 'boolean'
        ? updates.mustChangePassword
        : Boolean(existing.must_change_password);
    const nextHash = updates.newPassword
      ? hashPassword(updates.newPassword)
      : existing.password_hash;

    const updated = await this.driver.updateUserRow(id, {
      name: nextName,
      role: nextRole,
      status: nextStatus,
      canExport: nextCanExport,
      passwordHash: nextHash,
      mustChangePassword: nextMustChange,
    });

    // Revoke sessions if disabled or password changed
    if (nextStatus !== 'active' || updates.newPassword) {
      await this.deleteUserSessions(id);
    }

    return toPublicUser(updated);
  }

  public async deleteUser(id: number): Promise<void> {
    const existing = await this.getUserById(id);
    if (!existing) throw new Error('User not found.');
    if (
      existing.role === 'admin' &&
      existing.status === 'active' &&
      (await this.getActiveAdminCount()) <= 1
    ) {
      throw new Error('Cannot delete the last active Admin.');
    }
    await this.deleteUserSessions(id);
    await this.driver.deleteUserRow(id);
  }

  public async recordFailedLogin(
    userId: number,
  ): Promise<{ lockedUntil: string | null }> {
    const user = await this.getUserById(userId);
    if (!user) return { lockedUntil: null };
    const attempts = user.failed_attempts + 1;
    const lockedUntil =
      attempts >= 5
        ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
        : null;
    await this.driver.updateFailedLogin(userId, attempts, lockedUntil);
    return { lockedUntil };
  }

  public async recordSuccessfulLogin(userId: number): Promise<PublicUser> {
    const updated = await this.driver.updateSuccessfulLogin(
      userId,
      new Date().toISOString(),
    );
    return toPublicUser(updated);
  }

  public async createAuthSession(
    userId: number,
    token: string,
    ip: string,
    userAgent: string,
  ): Promise<void> {
    const tokenHash = hashSessionToken(token);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    await this.driver.insertAuthSession(
      tokenHash,
      userId,
      expiresAt,
      ip,
      userAgent.slice(0, 200),
      now,
    );
  }

  public async getUserBySessionToken(token: string): Promise<PublicUser | null> {
    if (!token) return null;
    const row = await this.driver.getUserBySessionTokenHash(
      hashSessionToken(token),
      new Date().toISOString(),
    );
    return row ? toPublicUser(row) : null;
  }

  public async deleteAuthSession(token: string): Promise<void> {
    if (!token) return;
    await this.driver.deleteAuthSessionByHash(hashSessionToken(token));
  }

  public async deleteUserSessions(userId: number): Promise<void> {
    await this.driver.deleteUserSessions(userId);
  }

  public async addAuditLog(
    eventType: string,
    actorEmail: string,
    targetEmail: string | null,
    detail: string,
    ip = '',
  ): Promise<void> {
    await this.driver.insertAuditLog(
      eventType,
      actorEmail,
      targetEmail,
      detail,
      ip,
      new Date().toISOString(),
    );
  }

  public async listAuditLogs(limit = 150): Promise<SecurityAuditLogEntry[]> {
    return this.driver.listAuditLogs(limit);
  }

  public async close(): Promise<void> {
    await this.driver.close();
  }
}

export function createSqliteStore(dbPath = DB_PATH): PipelineStore {
  return new PipelineStore(new SqliteDriver(dbPath));
}

export function createPostgresStore(databaseUrl: string): PipelineStore {
  return new PipelineStore(new PostgresDriver(databaseUrl));
}

const configuredDatabaseUrl = (process.env.DATABASE_URL ?? '').trim();

export const store: PipelineStore = configuredDatabaseUrl
  ? createPostgresStore(configuredDatabaseUrl)
  : createSqliteStore(DB_PATH);
