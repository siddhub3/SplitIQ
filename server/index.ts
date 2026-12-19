import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import {
  BM_OUTPUT_COLUMNS,
  DS_OUTPUT_COLUMNS,
  EDS_FINAL_COLUMNS,
  RDS_FILTERED_COLUMNS,
  type EmailClassification,
  type PipelineSessionState,
  type PipelineSettings,
  type PublicUser,
  type UserRole,
  type UserStatus,
} from '../shared/pipelineTypes.js';
import { getDefaultSettings, store } from './db.js';
import { verifyAndLearnDomains } from './domainVerifier.js';
import { checkCustomDomainsMx } from './mxChecker.js';
import {
  finalizePhase1,
  normalizeEmail,
  preparePhase1Scope,
  processPhase1,
  processPhase2,
  reclassifyPhase1,
  runAuditGate,
} from './pipeline.js';
import {
  buildSampleEdsRowsFromDs,
  buildSampleRdsRows,
  getSampleEdsCsv,
  getSampleRdsCsv,
} from './sampleData.js';
import {
  clearSessionCookie,
  createRateLimiter,
  csrfOriginMiddleware,
  generateSessionToken,
  getClientIp,
  parseCookies,
  securityHeadersMiddleware,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  validatePasswordStrength,
  validateUploadedSpreadsheetFile,
  verifyPassword,
} from './security.js';
import {
  generateCsvBuffer,
  generateXlsxBuffer,
  parseSpreadsheetBuffer,
} from './spreadsheet.js';

interface AuthedRequest extends Request {
  user?: PublicUser;
  sessionToken?: string;
}

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';
const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);

const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (allowedOrigins.length > 0) {
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by CORS policy'));
        }
      },
      credentials: true,
    }),
  );
}

app.use(express.json({ limit: '10mb' }));
app.use('/api', csrfOriginMiddleware);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  message: 'Too many authentication attempts. Please try again in 15 minutes.',
});

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    void fn(req, res, next).catch(next);
  };
}

async function extractSessionUser(req: AuthedRequest): Promise<{
  user: PublicUser | null;
  token: string;
}> {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME] ?? '';
  if (!token) return { user: null, token: '' };
  const user = await store.getUserBySessionToken(token);
  return { user, token };
}

const requireAuth = asyncHandler(
  async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const { user, token } = await extractSessionUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.user = user;
    req.sessionToken = token;
    next();
  },
);

function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function requireExportPermission(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.user || (req.user.role !== 'admin' && !req.user.canExport)) {
    res.status(403).json({
      error:
        'Export permission revoked for this account. Contact your Administrator.',
    });
    return;
  }
  next();
}

function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

// ==================== Public Health & Auth Endpoints ====================

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    storage: store.backendName,
    timestamp: new Date().toISOString(),
  });
});

app.get(
  '/api/auth/me',
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const needsSetup = (await store.getUserCount()) === 0;
    const { user } = await extractSessionUser(req);
    res.json({
      authenticated: Boolean(user),
      needsSetup,
      user,
    });
  }),
);

// One-time Initial Admin Bootstrap (permanently locked once 1 user exists)
app.post(
  '/api/auth/setup',
  authRateLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    if ((await store.getUserCount()) > 0) {
      res.status(403).json({
        error: 'Initial setup is already completed. Contact an Administrator.',
      });
      return;
    }

    const { name, email, password } = req.body as {
      name?: string;
      email?: string;
      password?: string;
    };

    if (!name?.trim() || !email?.trim() || !isValidEmailFormat(email)) {
      res.status(400).json({ error: 'Valid name and email are required.' });
      return;
    }

    const pwErr = validatePasswordStrength(password ?? '');
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const admin = await store.createUser({
      email,
      name,
      password: password!,
      role: 'admin',
      status: 'active',
      canExport: true,
      mustChangePassword: false,
    });

    const token = generateSessionToken();
    const ip = getClientIp(req);
    await store.createAuthSession(
      admin.id,
      token,
      ip,
      req.headers['user-agent'] ?? '',
    );
    await store.addAuditLog(
      'ADMIN_BOOTSTRAP',
      admin.email,
      admin.email,
      'Initial Admin account created.',
      ip,
    );
    setSessionCookie(req, res, token);
    res.status(201).json({ user: admin });
  }),
);

app.post(
  '/api/auth/login',
  authRateLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const { email, password } = req.body as {
      email?: string;
      password?: string;
    };
    const ip = getClientIp(req);
    const cleanEmail = (email ?? '').trim().toLowerCase();

    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = await store.getUserByEmail(cleanEmail);
    if (!userRow) {
      await store.addAuditLog(
        'LOGIN_FAILED',
        cleanEmail,
        null,
        'Unknown email login attempt.',
        ip,
      );
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (
      userRow.locked_until &&
      new Date(userRow.locked_until).getTime() > Date.now()
    ) {
      await store.addAuditLog(
        'LOGIN_BLOCKED_LOCKOUT',
        cleanEmail,
        cleanEmail,
        'Login blocked due to temporary lockout after repeated failures.',
        ip,
      );
      res.status(423).json({
        error:
          'Account temporarily locked due to multiple failed login attempts. Try again later or contact Admin.',
      });
      return;
    }

    if (!verifyPassword(password, userRow.password_hash)) {
      const { lockedUntil } = await store.recordFailedLogin(userRow.id);
      await store.addAuditLog(
        'LOGIN_FAILED',
        cleanEmail,
        cleanEmail,
        lockedUntil
          ? 'Invalid password; account locked for 15 minutes.'
          : 'Invalid password.',
        ip,
      );
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (userRow.status === 'pending') {
      await store.addAuditLog(
        'LOGIN_BLOCKED_PENDING',
        cleanEmail,
        cleanEmail,
        'Pending user attempted login before Admin approval.',
        ip,
      );
      res.status(403).json({
        error:
          'Your access request is pending Administrator approval.',
      });
      return;
    }

    if (userRow.status !== 'active') {
      await store.addAuditLog(
        'LOGIN_BLOCKED_DISABLED',
        cleanEmail,
        cleanEmail,
        'Disabled account attempted login.',
        ip,
      );
      res.status(403).json({
        error: 'Your account has been disabled by an Administrator.',
      });
      return;
    }

    const publicUser = await store.recordSuccessfulLogin(userRow.id);
    const token = generateSessionToken();
    await store.createAuthSession(
      publicUser.id,
      token,
      ip,
      req.headers['user-agent'] ?? '',
    );
    await store.addAuditLog(
      'LOGIN_SUCCESS',
      publicUser.email,
      publicUser.email,
      `Signed in (${publicUser.role}).`,
      ip,
    );
    setSessionCookie(req, res, token);
    res.json({ user: publicUser });
  }),
);

app.post(
  '/api/auth/logout',
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { user, token } = await extractSessionUser(req);
    if (token) {
      await store.deleteAuthSession(token);
    }
    if (user) {
      await store.addAuditLog(
        'LOGOUT',
        user.email,
        user.email,
        'User signed out.',
        getClientIp(req),
      );
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  }),
);

// Request access: strictly creates a PENDING account — cannot access dashboard until Admin approves
app.post(
  '/api/auth/request-access',
  authRateLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    if ((await store.getUserCount()) === 0) {
      res.status(400).json({
        error: 'No Admin exists yet. Complete Initial Admin Setup first.',
      });
      return;
    }

    const { name, email, password } = req.body as {
      name?: string;
      email?: string;
      password?: string;
    };

    if (!name?.trim() || !email?.trim() || !isValidEmailFormat(email)) {
      res.status(400).json({ error: 'Valid name and email are required.' });
      return;
    }

    const pwErr = validatePasswordStrength(password ?? '');
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const existing = await store.getUserByEmail(cleanEmail);
    if (existing) {
      res.status(409).json({
        error:
          'An account or access request already exists for this email. Contact an Administrator.',
      });
      return;
    }

    await store.createUser({
      email: cleanEmail,
      name: name.trim(),
      password: password!,
      role: 'analyst',
      status: 'pending',
      canExport: false,
      mustChangePassword: false,
    });
    await store.addAuditLog(
      'ACCESS_REQUESTED',
      cleanEmail,
      cleanEmail,
      `Access request submitted by ${name.trim()} (awaiting Admin approval).`,
      getClientIp(req),
    );

    res.status(201).json({
      message:
        'Access request submitted. An Administrator must approve your account before you can sign in.',
    });
  }),
);

app.post(
  '/api/auth/change-password',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };
    const userRow = await store.getUserById(req.user!.id);
    if (!userRow || !verifyPassword(currentPassword ?? '', userRow.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    const pwErr = validatePasswordStrength(newPassword ?? '');
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const updated = await store.updateUser(userRow.id, {
      newPassword,
      mustChangePassword: false,
    });

    // Re-issue a fresh session cookie after revoking old sessions
    const token = generateSessionToken();
    const ip = getClientIp(req);
    await store.createAuthSession(
      updated.id,
      token,
      ip,
      req.headers['user-agent'] ?? '',
    );
    await store.addAuditLog(
      'PASSWORD_CHANGED',
      updated.email,
      updated.email,
      'User updated their password; prior sessions revoked.',
      ip,
    );
    setSessionCookie(req, res, token);
    res.json({ user: updated });
  }),
);

// ==================== Admin Access Control Endpoints ====================

app.get(
  '/api/admin/users',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req: AuthedRequest, res: Response) => {
    res.json({ users: await store.listUsers() });
  }),
);

app.post(
  '/api/admin/users',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { name, email, password, role, canExport, mustChangePassword } =
      req.body as {
        name?: string;
        email?: string;
        password?: string;
        role?: UserRole;
        canExport?: boolean;
        mustChangePassword?: boolean;
      };

    if (!name?.trim() || !email?.trim() || !isValidEmailFormat(email)) {
      res.status(400).json({ error: 'Valid name and email are required.' });
      return;
    }

    const pwErr = validatePasswordStrength(password ?? '');
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (await store.getUserByEmail(cleanEmail)) {
      res.status(409).json({ error: 'A user with that email already exists.' });
      return;
    }

    const validRole: UserRole = role === 'admin' ? 'admin' : 'analyst';
    const created = await store.createUser({
      email: cleanEmail,
      name: name.trim(),
      password: password!,
      role: validRole,
      status: 'active',
      canExport: validRole === 'admin' ? true : canExport !== false,
      mustChangePassword: Boolean(mustChangePassword),
    });

    await store.addAuditLog(
      'USER_CREATED',
      req.user!.email,
      created.email,
      `Admin created active ${created.role} account (canExport=${created.canExport}).`,
      getClientIp(req),
    );
    res.status(201).json({ user: created });
  }),
);

app.patch(
  '/api/admin/users/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      const targetId = Number(req.params.id);
      if (!Number.isInteger(targetId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }

      const before = await store.getUserById(targetId);
      if (!before) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      const { name, role, status, canExport, newPassword, mustChangePassword } =
        req.body as {
          name?: string;
          role?: UserRole;
          status?: UserStatus;
          canExport?: boolean;
          newPassword?: string;
          mustChangePassword?: boolean;
        };

      if (newPassword !== undefined && newPassword !== '') {
        const pwErr = validatePasswordStrength(newPassword);
        if (pwErr) {
          res.status(400).json({ error: pwErr });
          return;
        }
      }

      const updated = await store.updateUser(targetId, {
        name,
        role: role === 'admin' || role === 'analyst' ? role : undefined,
        status:
          status === 'active' || status === 'pending' || status === 'disabled'
            ? status
            : undefined,
        canExport: typeof canExport === 'boolean' ? canExport : undefined,
        newPassword: newPassword || undefined,
        mustChangePassword:
          typeof mustChangePassword === 'boolean'
            ? mustChangePassword
            : undefined,
      });

      const eventType =
        before.status === 'pending' && updated.status === 'active'
          ? 'ACCESS_APPROVED'
          : updated.status === 'disabled' && before.status !== 'disabled'
            ? 'USER_DISABLED'
            : 'USER_UPDATED';

      await store.addAuditLog(
        eventType,
        req.user!.email,
        updated.email,
        `Updated role=${updated.role}, status=${updated.status}, canExport=${updated.canExport}${
          newPassword ? ', password reset' : ''
        }.`,
        getClientIp(req),
      );

      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update user.',
      });
    }
  }),
);

app.delete(
  '/api/admin/users/:id',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      const targetId = Number(req.params.id);
      if (!Number.isInteger(targetId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }
      if (targetId === req.user!.id) {
        res.status(400).json({ error: 'You cannot delete your own account.' });
        return;
      }
      const target = await store.getUserById(targetId);
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      await store.deleteUser(targetId);
      await store.addAuditLog(
        'USER_DELETED',
        req.user!.email,
        target.email,
        'Admin deleted user account.',
        getClientIp(req),
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete user.',
      });
    }
  }),
);

app.get(
  '/api/admin/audit-logs',
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req: AuthedRequest, res: Response) => {
    res.json({ logs: await store.listAuditLogs(200) });
  }),
);

// ==================== Protected Settings & Session Endpoints ====================

app.get(
  '/api/settings',
  requireAuth,
  asyncHandler(async (_req: AuthedRequest, res: Response) => {
    res.json(await store.getSettings());
  }),
);

app.put(
  '/api/settings',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const body = req.body as Partial<PipelineSettings> & {
      clearGeminiApiKey?: boolean;
    };
    if (
      typeof body.baseCrmUrl !== 'string' ||
      !Array.isArray(body.rolePrefixes) ||
      !Array.isArray(body.personalDomains)
    ) {
      res.status(400).json({ error: 'Invalid settings payload.' });
      return;
    }

    const savedRaw = await store.saveSettings({
      baseCrmUrl: body.baseCrmUrl,
      rolePrefixes: body.rolePrefixes,
      personalDomains: body.personalDomains,
      knownBusinessDomains: Array.isArray(body.knownBusinessDomains)
        ? body.knownBusinessDomains
        : undefined,
      aiVerificationEnabled:
        typeof body.aiVerificationEnabled === 'boolean'
          ? body.aiVerificationEnabled
          : undefined,
      aiProvider:
        typeof body.aiProvider === 'string'
          ? (body.aiProvider as PipelineSettings['aiProvider'])
          : undefined,
      aiBaseUrl:
        typeof body.aiBaseUrl === 'string' ? body.aiBaseUrl : undefined,
      aiModel: typeof body.aiModel === 'string' ? body.aiModel : undefined,
      geminiApiKey:
        typeof body.geminiApiKey === 'string' ? body.geminiApiKey : undefined,
      clearGeminiApiKey: Boolean(body.clearGeminiApiKey),
    });

    const session = await store.getSession();
    let updatedPhase1 = session.phase1;
    if (session.phase1 && req.query.reapply === 'true') {
      updatedPhase1 = reclassifyPhase1(
        session.phase1,
        savedRaw,
        session.phase1.domainOverrides ?? {},
      );
      await store.savePhase1(updatedPhase1);
    }

    await store.addAuditLog(
      'SETTINGS_UPDATED',
      req.user!.email,
      null,
      `Pipeline configuration updated (${savedRaw.personalDomains.length} personal, ${savedRaw.knownBusinessDomains.length} business domains).`,
      getClientIp(req),
    );

    res.json({
      settings: store.toPublicSettings(savedRaw),
      phase1: updatedPhase1,
    });
  }),
);

app.post(
  '/api/settings/reset',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const prevRaw = await store.getSettingsRaw();
    const defaults = getDefaultSettings();
    const savedRaw = await store.saveSettings({
      ...defaults,
      geminiApiKey: prevRaw.geminiApiKey,
    });
    await store.addAuditLog(
      'SETTINGS_RESET',
      req.user!.email,
      null,
      'Pipeline configuration reset to defaults.',
      getClientIp(req),
    );
    res.json(store.toPublicSettings(savedRaw));
  }),
);

async function refreshAuditGateIfNeeded(
  session: PipelineSessionState,
): Promise<PipelineSessionState> {
  if (session.phase1 && session.phase2 && !session.phase2.auditGate.passed) {
    const emailById = new Map(
      session.phase1.rdsFiltered.map((r) => [
        (r['id'] ?? '').trim(),
        normalizeEmail(r['Email'] ?? ''),
      ]),
    );
    const trace = session.phase2.edsFinalRows.map(
      (r) => emailById.get((r['id'] ?? '').trim()) ?? '',
    );
    const updatedGate = runAuditGate(
      session.phase2.edsFinalRows,
      trace,
      session.phase1.rdsFiltered,
    );
    if (updatedGate.passed) {
      session.phase2 = { ...session.phase2, auditGate: updatedGate };
      await store.savePhase2(session.phase2);
    }
  }
  return session;
}

app.get(
  '/api/session',
  requireAuth,
  asyncHandler(async (_req: AuthedRequest, res: Response) => {
    const session = await refreshAuditGateIfNeeded(await store.getSession());
    res.json(session);
  }),
);

app.delete(
  '/api/session',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    await store.clearSession();
    await store.addAuditLog(
      'PIPELINE_RESET',
      req.user!.email,
      null,
      'Cleared active pipeline session data.',
      getClientIp(req),
    );
    res.json({ ok: true });
  }),
);

// ==================== Protected Phase 1 & Phase 2 Endpoints ====================

app.post(
  '/api/phase1/process',
  requireAuth,
  upload.single('file'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No RDS file uploaded.' });
        return;
      }
      validateUploadedSpreadsheetFile(req.file);

      const t0 = performance.now();
      const rawSettings = await store.getSettingsRaw();
      const qUseAi = req.query.useAi;
      const useAi =
        qUseAi === 'true'
          ? true
          : qUseAi === 'false'
            ? false
            : rawSettings.aiVerificationEnabled;
      const table = parseSpreadsheetBuffer(
        req.file.buffer,
        req.file.originalname,
      );
      const scoped = preparePhase1Scope(table);

      const { report, updatedSettings } = await verifyAndLearnDomains(
        scoped.scopedRows,
        rawSettings,
        { useAi },
      );

      const savedRaw = await store.saveSettings(updatedSettings);
      const result = finalizePhase1(
        scoped,
        req.file.originalname,
        savedRaw,
        {},
        report,
        t0,
      );
      await store.savePhase1(result);

      await store.addAuditLog(
        'PHASE1_PROCESSED',
        req.user!.email,
        null,
        `Processed "${req.file.originalname}" (${result.stats.totalRawRows} raw -> ${result.stats.bmCount} BM, ${result.stats.dsCount} DS).`,
        getClientIp(req),
      );

      res.json({
        ...result,
        settings: store.toPublicSettings(savedRaw),
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to process RDS spreadsheet.',
      });
    }
  }),
);

app.post(
  '/api/phase1/verify-domains',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      const session = await store.getSession();
      if (!session.phase1) {
        res.status(400).json({ error: 'No Phase 1 RDS session active.' });
        return;
      }

      const rawSettings = await store.getSettingsRaw();
      const bodyUseAi = (req.body as { useAi?: boolean } | undefined)?.useAi;
      const useAi =
        typeof bodyUseAi === 'boolean'
          ? bodyUseAi
          : rawSettings.aiVerificationEnabled;
      const { report, updatedSettings } = await verifyAndLearnDomains(
        session.phase1.rdsFiltered,
        rawSettings,
        { useAi },
      );
      const savedRaw = await store.saveSettings(updatedSettings);

      const updated = reclassifyPhase1(
        session.phase1,
        savedRaw,
        session.phase1.domainOverrides ?? {},
        report,
      );
      await store.savePhase1(updated);

      await store.addAuditLog(
        'DOMAINS_VERIFIED',
        req.user!.email,
        null,
        `Domain verification (${report.mode}): +${report.newlyAddedPersonal.length} personal, +${report.newlyAddedBusiness.length} business.`,
        getClientIp(req),
      );

      res.json({
        phase1: updated,
        settings: store.toPublicSettings(savedRaw),
      });
    } catch {
      res.status(500).json({ error: 'Failed to run AI domain verification.' });
    }
  }),
);

app.post(
  '/api/phase1/reclassify',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      const session = await store.getSession();
      if (!session.phase1) {
        res.status(400).json({ error: 'No Phase 1 RDS session active.' });
        return;
      }

      const {
        email,
        domain,
        classification,
        addDomainToSettings,
        addDomainToBusiness,
      } = req.body as {
        email?: string;
        domain?: string;
        classification?: EmailClassification;
        addDomainToSettings?: string;
        addDomainToBusiness?: string;
      };

      let rawSettings = await store.getSettingsRaw();
      const overrides: Record<string, EmailClassification> = {
        ...(session.phase1.domainOverrides ?? {}),
      };

      if (addDomainToSettings) {
        const dom = addDomainToSettings.trim().toLowerCase();
        if (dom) {
          rawSettings = await store.saveSettings({
            ...rawSettings,
            personalDomains: [...rawSettings.personalDomains, dom],
            knownBusinessDomains: rawSettings.knownBusinessDomains.filter(
              (b) => b !== dom,
            ),
          });
          delete overrides[`domain:${dom}`];
        }
      }

      if (addDomainToBusiness) {
        const dom = addDomainToBusiness.trim().toLowerCase();
        if (dom) {
          rawSettings = await store.saveSettings({
            ...rawSettings,
            personalDomains: rawSettings.personalDomains.filter(
              (p) => p !== dom,
            ),
            knownBusinessDomains: [...rawSettings.knownBusinessDomains, dom],
          });
          delete overrides[`domain:${dom}`];
        }
      }

      if (domain && classification) {
        overrides[`domain:${domain.trim().toLowerCase()}`] = classification;
      }

      if (email && classification) {
        overrides[normalizeEmail(email)] = classification;
      }

      let nextReport = session.phase1.domainVerification;
      const movedDom = (addDomainToSettings || addDomainToBusiness || '')
        .trim()
        .toLowerCase();
      if (movedDom && nextReport?.items?.length) {
        nextReport = {
          ...nextReport,
          items: nextReport.items.map((item) =>
            item.domain === movedDom
              ? {
                  ...item,
                  classification: addDomainToSettings
                    ? 'Personal - ISP/ESP domain'
                    : 'Business - Business/Other domain',
                  source: addDomainToSettings
                    ? 'cached_personal'
                    : 'cached_business',
                  autoLearned: true,
                  reason: 'Updated in Pipeline Configuration',
                }
              : item,
          ),
        };
      }

      const updated = reclassifyPhase1(
        session.phase1,
        rawSettings,
        overrides,
        nextReport,
      );
      await store.savePhase1(updated);

      res.json({
        phase1: updated,
        settings: store.toPublicSettings(rawSettings),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to reclassify.',
      });
    }
  }),
);

app.post(
  '/api/phase1/check-domains',
  requireAuth,
  asyncHandler(async (_req: AuthedRequest, res: Response) => {
    try {
      const session = await store.getSession();
      if (!session.phase1) {
        res.status(400).json({ error: 'No Phase 1 RDS session active.' });
        return;
      }

      const results = await checkCustomDomainsMx(session.phase1.rdsFiltered);
      res.json({ domains: results });
    } catch {
      res.status(500).json({ error: 'Failed to run MX domain check.' });
    }
  }),
);

app.post(
  '/api/phase2/process',
  requireAuth,
  upload.single('file'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      const session = await store.getSession();
      if (!session.phase1) {
        res.status(400).json({
          error:
            'Phase 1 RDS session not found. Please process Phase 1 RDS before uploading EDS.',
        });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No EDS file uploaded.' });
        return;
      }
      validateUploadedSpreadsheetFile(req.file);

      const table = parseSpreadsheetBuffer(
        req.file.buffer,
        req.file.originalname,
      );
      const result = processPhase2(
        table,
        req.file.originalname,
        session.phase1,
      );
      await store.savePhase2(result);

      await store.addAuditLog(
        'PHASE2_PROCESSED',
        req.user!.email,
        null,
        `Processed "${req.file.originalname}" (${result.stats.edsFinalConsumerCount} Consumer EDS, ${result.stats.newlyMovedBusinessCount} moved to BM, auditPassed=${result.auditGate.passed}).`,
        getClientIp(req),
      );

      res.json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Failed to process EDS spreadsheet.',
      });
    }
  }),
);

app.get(
  '/api/sample/:type',
  requireAuth,
  requireExportPermission,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const { type } = req.params;
    if (type === 'rds') {
      const buf = getSampleRdsCsv();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="sample_RDS_raw_export.csv"',
      );
      res.send(buf);
      return;
    }

    if (type === 'eds') {
      const session = await store.getSession();
      const dsRows =
        session.phase1?.dsRows ??
        processPhase1(
          {
            headers: Object.keys(buildSampleRdsRows()[0]),
            rows: buildSampleRdsRows(),
          },
          'sample_RDS_raw_export.csv',
          await store.getSettingsRaw(),
        ).dsRows;
      const buf = getSampleEdsCsv(dsRows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="sample_EDS_enriched.csv"',
      );
      res.send(buf);
      return;
    }

    res.status(404).json({ error: 'Unknown sample type.' });
  }),
);

app.post(
  '/api/sample/run-phase1',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      const t0 = performance.now();
      const rawSettings = await store.getSettingsRaw();
      const qUseAi = req.query.useAi;
      const bodyUseAi = (req.body as { useAi?: boolean } | undefined)?.useAi;
      const useAi =
        qUseAi === 'true'
          ? true
          : qUseAi === 'false'
            ? false
            : typeof bodyUseAi === 'boolean'
              ? bodyUseAi
              : rawSettings.aiVerificationEnabled;
      const sampleRows = buildSampleRdsRows();
      const scoped = preparePhase1Scope({
        headers: Object.keys(sampleRows[0]),
        rows: sampleRows,
      });
      const { report, updatedSettings } = await verifyAndLearnDomains(
        scoped.scopedRows,
        rawSettings,
        { useAi },
      );
      const savedRaw = await store.saveSettings(updatedSettings);
      const result = finalizePhase1(
        scoped,
        'sample_RDS_raw_export.csv',
        savedRaw,
        {},
        report,
        t0,
      );
      await store.savePhase1(result);
      res.json({
        ...result,
        settings: store.toPublicSettings(savedRaw),
      });
    } catch {
      res.status(500).json({ error: 'Failed to run sample Phase 1.' });
    }
  }),
);

app.post(
  '/api/sample/run-phase2',
  requireAuth,
  asyncHandler(async (_req: AuthedRequest, res: Response) => {
    const session = await store.getSession();
    if (!session.phase1) {
      res.status(400).json({ error: 'Run Phase 1 first.' });
      return;
    }
    const edsRows = buildSampleEdsRowsFromDs(session.phase1.dsRows);
    const headers = edsRows.length > 0 ? Object.keys(edsRows[0]) : [];
    const result = processPhase2(
      { headers, rows: edsRows },
      'sample_EDS_enriched.csv',
      session.phase1,
    );
    await store.savePhase2(result);
    res.json(result);
  }),
);

app.get(
  '/api/export/:dataset',
  requireAuth,
  requireExportPermission,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    try {
      const { dataset } = req.params;
      const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
      const session = await refreshAuditGateIfNeeded(await store.getSession());

      let columns: readonly string[];
      let rows: Record<string, string>[];
      let sheetName: string;
      let fileBase: string;
      let hyperlinkColumn: string | undefined;

      switch (dataset) {
        case 'rds': {
          if (!session.phase1) {
            res.status(404).json({ error: 'No Phase 1 RDS data available.' });
            return;
          }
          columns = RDS_FILTERED_COLUMNS;
          rows = session.phase1.rdsFiltered;
          sheetName = 'RDS_Filtered';
          fileBase = 'RDS_Filtered';
          break;
        }
        case 'bm': {
          if (!session.phase1) {
            res.status(404).json({ error: 'No Phase 1 BM data available.' });
            return;
          }
          columns = BM_OUTPUT_COLUMNS;
          rows = session.phase1.bmRows;
          sheetName = 'BM_Business_Review';
          fileBase = 'BM_Phase1';
          hyperlinkColumn = 'Linked Emails';
          break;
        }
        case 'ds': {
          if (!session.phase1) {
            res.status(404).json({ error: 'No Phase 1 DS data available.' });
            return;
          }
          columns = DS_OUTPUT_COLUMNS;
          rows = session.phase1.dsRows;
          sheetName = 'DS_Enrichment_Ready';
          fileBase = 'DS_Enrichment_Ready';
          break;
        }
        case 'eds_final': {
          if (!session.phase2) {
            res.status(404).json({ error: 'No Phase 2 EDS data available.' });
            return;
          }
          if (!session.phase2.auditGate.passed) {
            res.status(403).json({
              error:
                'Export blocked by Mandatory Integrity & Audit Gate. Resolve all failed checks before exporting Final EDS.',
            });
            return;
          }
          columns = EDS_FINAL_COLUMNS;
          rows = session.phase2.edsFinalRows;
          sheetName = 'EDS_CRM_Import';
          fileBase = 'EDS_Final_CRM_Import';
          break;
        }
        case 'bm_updated': {
          if (!session.phase2) {
            res.status(404).json({
              error: 'No Phase 2 Updated BM data available.',
            });
            return;
          }
          columns = BM_OUTPUT_COLUMNS;
          rows = session.phase2.bmUpdatedRows;
          sheetName = 'BM_Updated';
          fileBase = 'BM_Updated_Phase2';
          hyperlinkColumn = 'Linked Emails';
          break;
        }
        default: {
          res.status(404).json({ error: `Unknown dataset "${dataset}".` });
          return;
        }
      }

      await store.addAuditLog(
        'DATA_EXPORTED',
        req.user!.email,
        null,
        `Exported ${fileBase}.${format} (${rows.length} rows).`,
        getClientIp(req),
      );

      const exportOptions = {
        columns,
        rows,
        sheetName,
        hyperlinkColumn,
        baseCrmUrl: session.settings.baseCrmUrl,
      };

      if (format === 'csv') {
        const buf = generateCsvBuffer(exportOptions);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${fileBase}.csv"`,
        );
        res.send(buf);
      } else {
        const buf = await generateXlsxBuffer(exportOptions);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${fileBase}.xlsx"`,
        );
        res.send(buf);
      }
    } catch {
      res.status(500).json({ error: 'Export failed.' });
    }
  }),
);

// Return 404 JSON for unknown /api/* routes instead of falling through to SPA HTML
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Serve production frontend if built
const clientDistDir = path.resolve(process.cwd(), 'dist/client');
if (fs.existsSync(path.join(clientDistDir, 'index.html'))) {
  app.use(express.static(clientDistDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

// Generic global error handler (never expose internal stack traces)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err && typeof err === 'object' && 'code' in err && err.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'File exceeds the 50 MB upload limit.' });
    return;
  }
  res.status(500).json({ error: 'Internal server error.' });
});

async function startServer(): Promise<void> {
  await store.init();
  app.listen(PORT, HOST, () => {
    console.log(
      `CRM Data Enrichment & Segmentation Pipeline API listening on http://${HOST}:${PORT} (storage: ${store.backendName})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
