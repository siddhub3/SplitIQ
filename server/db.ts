import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

function toPublicUser(row: DbUserRow): PublicUser {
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

class PipelineStore {
  private db: DatabaseSync;

  constructor(dbPath = DB_PATH) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.init();
  }

  private init(): void {
    this.db.exec(`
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

    const cols = this.db
      .prepare('PRAGMA table_info(settings)')
      .all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));

    if (!colNames.has('known_business_domains_json')) {
      this.db.exec(
        "ALTER TABLE settings ADD COLUMN known_business_domains_json TEXT NOT NULL DEFAULT '[]';",
      );
    }
    if (!colNames.has('ai_verification_enabled')) {
      this.db.exec(
        'ALTER TABLE settings ADD COLUMN ai_verification_enabled INTEGER NOT NULL DEFAULT 1;',
      );
    }
    if (!colNames.has('ai_model')) {
      this.db.exec(
        `ALTER TABLE settings ADD COLUMN ai_model TEXT NOT NULL DEFAULT '${DEFAULT_AI_MODEL}';`,
      );
    }
    if (!colNames.has('gemini_api_key')) {
      this.db.exec(
        "ALTER TABLE settings ADD COLUMN gemini_api_key TEXT NOT NULL DEFAULT '';",
      );
    }
    if (!colNames.has('ai_provider')) {
      this.db.exec(
        "ALTER TABLE settings ADD COLUMN ai_provider TEXT NOT NULL DEFAULT 'auto';",
      );
    }
    if (!colNames.has('ai_base_url')) {
      this.db.exec(
        "ALTER TABLE settings ADD COLUMN ai_base_url TEXT NOT NULL DEFAULT '';",
      );
    }

    const existingSettings = this.db
      .prepare('SELECT id FROM settings WHERE id = 1')
      .get();
    if (!existingSettings) {
      this.saveSettings(getDefaultSettings());
    }

    const existingSession = this.db
      .prepare('SELECT id FROM active_session WHERE id = 1')
      .get();
    if (!existingSession) {
      this.db
        .prepare(
          'INSERT INTO active_session (id, phase1_json, phase2_json, updated_at) VALUES (1, NULL, NULL, ?)',
        )
        .run(new Date().toISOString());
    }

    // Optional headless admin bootstrap via environment variables
    const envAdminEmail = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
    const envAdminPassword = process.env.ADMIN_PASSWORD ?? '';
    if (
      this.getUserCount() === 0 &&
      envAdminEmail &&
      envAdminPassword &&
      validatePasswordStrength(envAdminPassword) === null
    ) {
      this.createUser({
        email: envAdminEmail,
        name: 'System Admin',
        password: envAdminPassword,
        role: 'admin',
        status: 'active',
        canExport: true,
        mustChangePassword: false,
      });
      this.addAuditLog('ADMIN_BOOTSTRAP', envAdminEmail, envAdminEmail, 'Initial admin seeded from environment variables.', 'local');
    }
  }

  // ==================== Settings & Pipeline Session ====================

  public getSettingsRaw(): PipelineSettings {
    const row = this.db
      .prepare(
        `SELECT base_crm_url, role_prefixes_json, personal_domains_json,
                known_business_domains_json, ai_verification_enabled,
                ai_provider, ai_base_url, ai_model, gemini_api_key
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
        }
      | undefined;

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

  public getSettings(): PipelineSettings {
    return this.toPublicSettings(this.getSettingsRaw());
  }

  public saveSettings(
    incoming: Partial<PipelineSettings> & { clearGeminiApiKey?: boolean },
  ): PipelineSettings {
    const prev = this.getSettingsRaw();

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

    this.db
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
        clean.baseCrmUrl,
        JSON.stringify(clean.rolePrefixes),
        JSON.stringify(clean.personalDomains),
        JSON.stringify(clean.knownBusinessDomains),
        clean.aiVerificationEnabled ? 1 : 0,
        clean.aiProvider ?? 'auto',
        clean.aiBaseUrl ?? '',
        clean.aiModel,
        clean.geminiApiKey ?? '',
        new Date().toISOString(),
      );

    return clean;
  }

  public getSession(): PipelineSessionState {
    const settings = this.getSettings();
    const row = this.db
      .prepare('SELECT phase1_json, phase2_json FROM active_session WHERE id = 1')
      .get() as { phase1_json: string | null; phase2_json: string | null } | undefined;

    return {
      settings,
      phase1: row?.phase1_json ? (JSON.parse(row.phase1_json) as Phase1Result) : null,
      phase2: row?.phase2_json ? (JSON.parse(row.phase2_json) as Phase2Result) : null,
    };
  }

  public savePhase1(phase1: Phase1Result): void {
    this.db
      .prepare(
        `UPDATE active_session SET phase1_json = ?, phase2_json = NULL, updated_at = ? WHERE id = 1`,
      )
      .run(JSON.stringify(phase1), new Date().toISOString());
  }

  public savePhase2(phase2: Phase2Result): void {
    this.db
      .prepare(
        `UPDATE active_session SET phase2_json = ?, updated_at = ? WHERE id = 1`,
      )
      .run(JSON.stringify(phase2), new Date().toISOString());
  }

  public clearSession(): void {
    this.db
      .prepare(
        `UPDATE active_session SET phase1_json = NULL, phase2_json = NULL, updated_at = ? WHERE id = 1`,
      )
      .run(new Date().toISOString());
  }

  // ==================== Users, Sessions & Security Audit ====================

  public getUserCount(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as cnt FROM users')
      .get() as { cnt: number };
    return row.cnt;
  }

  public getActiveAdminCount(): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) as cnt FROM users WHERE role = 'admin' AND status = 'active'",
      )
      .get() as { cnt: number };
    return row.cnt;
  }

  public getUserByEmail(email: string): DbUserRow | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as DbUserRow | undefined;
    return row ?? null;
  }

  public getUserById(id: number): DbUserRow | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as DbUserRow | undefined;
    return row ?? null;
  }

  public listUsers(): PublicUser[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM users
         ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, created_at DESC`,
      )
      .all() as unknown as DbUserRow[];
    return rows.map(toPublicUser);
  }

  public createUser(input: {
    email: string;
    name: string;
    password: string;
    role: UserRole;
    status: UserStatus;
    canExport: boolean;
    mustChangePassword?: boolean;
  }): PublicUser {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();
    const passwordHash = hashPassword(input.password);
    const now = new Date().toISOString();

    const info = this.db
      .prepare(
        `INSERT INTO users (
           email, name, password_hash, role, status, can_export,
           must_change_password, failed_attempts, locked_until, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
      )
      .run(
        email,
        name,
        passwordHash,
        input.role,
        input.status,
        input.canExport ? 1 : 0,
        input.mustChangePassword ? 1 : 0,
        now,
      );

    const created = this.getUserById(Number(info.lastInsertRowid))!;
    return toPublicUser(created);
  }

  public updateUser(
    id: number,
    updates: {
      name?: string;
      role?: UserRole;
      status?: UserStatus;
      canExport?: boolean;
      newPassword?: string;
      mustChangePassword?: boolean;
    },
  ): PublicUser {
    const existing = this.getUserById(id);
    if (!existing) {
      throw new Error('User not found.');
    }

    const nextRole = updates.role ?? existing.role;
    const nextStatus = updates.status ?? existing.status;

    if (
      existing.role === 'admin' &&
      existing.status === 'active' &&
      (nextRole !== 'admin' || nextStatus !== 'active') &&
      this.getActiveAdminCount() <= 1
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
          ? 1
          : 0
        : existing.can_export;
    const nextMustChange =
      typeof updates.mustChangePassword === 'boolean'
        ? updates.mustChangePassword
          ? 1
          : 0
        : existing.must_change_password;
    const nextHash = updates.newPassword
      ? hashPassword(updates.newPassword)
      : existing.password_hash;

    this.db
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
        nextName,
        nextRole,
        nextStatus,
        nextCanExport,
        nextHash,
        nextMustChange,
        nextStatus,
        nextStatus,
        id,
      );

    // Revoke sessions if disabled or password changed
    if (nextStatus !== 'active' || updates.newPassword) {
      this.deleteUserSessions(id);
    }

    return toPublicUser(this.getUserById(id)!);
  }

  public deleteUser(id: number): void {
    const existing = this.getUserById(id);
    if (!existing) throw new Error('User not found.');
    if (
      existing.role === 'admin' &&
      existing.status === 'active' &&
      this.getActiveAdminCount() <= 1
    ) {
      throw new Error('Cannot delete the last active Admin.');
    }
    this.deleteUserSessions(id);
    this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  public recordFailedLogin(userId: number): { lockedUntil: string | null } {
    const user = this.getUserById(userId);
    if (!user) return { lockedUntil: null };
    const attempts = user.failed_attempts + 1;
    const lockedUntil =
      attempts >= 5
        ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
        : null;
    this.db
      .prepare(
        'UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?',
      )
      .run(attempts, lockedUntil, userId);
    return { lockedUntil };
  }

  public recordSuccessfulLogin(userId: number): PublicUser {
    const now = new Date().toISOString();
    this.db
      .prepare(
        'UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?',
      )
      .run(now, userId);
    return toPublicUser(this.getUserById(userId)!);
  }

  public createAuthSession(
    userId: number,
    token: string,
    ip: string,
    userAgent: string,
  ): void {
    const tokenHash = hashSessionToken(token);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    // Purge expired sessions opportunistically
    this.db
      .prepare('DELETE FROM auth_sessions WHERE expires_at <= ?')
      .run(now);

    this.db
      .prepare(
        `INSERT INTO auth_sessions (token_hash, user_id, expires_at, ip, user_agent, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(tokenHash, userId, expiresAt, ip, userAgent.slice(0, 200), now);
  }

  public getUserBySessionToken(token: string): PublicUser | null {
    if (!token) return null;
    const tokenHash = hashSessionToken(token);
    const now = new Date().toISOString();
    const row = this.db
      .prepare(
        `SELECT u.* FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`,
      )
      .get(tokenHash, now) as DbUserRow | undefined;

    return row ? toPublicUser(row) : null;
  }

  public deleteAuthSession(token: string): void {
    if (!token) return;
    this.db
      .prepare('DELETE FROM auth_sessions WHERE token_hash = ?')
      .run(hashSessionToken(token));
  }

  public deleteUserSessions(userId: number): void {
    this.db
      .prepare('DELETE FROM auth_sessions WHERE user_id = ?')
      .run(userId);
  }

  public addAuditLog(
    eventType: string,
    actorEmail: string,
    targetEmail: string | null,
    detail: string,
    ip = '',
  ): void {
    this.db
      .prepare(
        `INSERT INTO security_audit_logs (event_type, actor_email, target_email, detail, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        eventType,
        actorEmail,
        targetEmail,
        detail,
        ip,
        new Date().toISOString(),
      );
  }

  public listAuditLogs(limit = 150): SecurityAuditLogEntry[] {
    const rows = this.db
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
}

export const store = new PipelineStore();
export { toPublicUser };
