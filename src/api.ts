import type {
  AuthStateResponse,
  DomainMxCheckResult,
  EmailClassification,
  Phase1Result,
  Phase2Result,
  PipelineSessionState,
  PipelineSettings,
  PublicUser,
  SecurityAuditLogEntry,
  UserRole,
  UserStatus,
} from '../shared/pipelineTypes.ts';

export type Phase1ProcessResponse = Phase1Result & {
  settings?: PipelineSettings;
};

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { error?: string }).error || `Request failed (${res.status})`,
    );
  }
  return data as T;
}

// ==================== Auth & Admin APIs ====================

export async function fetchAuthMe(): Promise<AuthStateResponse> {
  const res = await fetch('/api/auth/me', { credentials: 'include' });
  return parseJsonResponse<AuthStateResponse>(res);
}

export async function setupInitialAdmin(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: PublicUser }> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ user: PublicUser }>(res);
}

export async function login(payload: {
  email: string;
  password: string;
}): Promise<{ user: PublicUser }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ user: PublicUser }>(res);
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
}

export async function requestAccess(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ message: string }> {
  const res = await fetch('/api/auth/request-access', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ message: string }>(res);
}

export async function changePassword(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ user: PublicUser }> {
  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ user: PublicUser }>(res);
}

export async function fetchAdminUsers(): Promise<{ users: PublicUser[] }> {
  const res = await fetch('/api/admin/users', { credentials: 'include' });
  return parseJsonResponse<{ users: PublicUser[] }>(res);
}

export async function createAdminUser(payload: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  canExport: boolean;
  mustChangePassword?: boolean;
}): Promise<{ user: PublicUser }> {
  const res = await fetch('/api/admin/users', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ user: PublicUser }>(res);
}

export async function updateAdminUser(
  id: number,
  payload: {
    name?: string;
    role?: UserRole;
    status?: UserStatus;
    canExport?: boolean;
    newPassword?: string;
    mustChangePassword?: boolean;
  },
): Promise<{ user: PublicUser }> {
  const res = await fetch(`/api/admin/users/${id}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ user: PublicUser }>(res);
}

export async function deleteAdminUser(id: number): Promise<void> {
  const res = await fetch(`/api/admin/users/${id}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  await parseJsonResponse<{ ok: boolean }>(res);
}

export async function fetchAuditLogs(): Promise<{
  logs: SecurityAuditLogEntry[];
}> {
  const res = await fetch('/api/admin/audit-logs', { credentials: 'include' });
  return parseJsonResponse<{ logs: SecurityAuditLogEntry[] }>(res);
}

// ==================== Pipeline APIs ====================

export async function fetchSession(): Promise<PipelineSessionState> {
  const res = await fetch('/api/session', { credentials: 'include' });
  return parseJsonResponse<PipelineSessionState>(res);
}

export async function clearSession(): Promise<void> {
  const res = await fetch('/api/session', {
    method: 'DELETE',
    credentials: 'include',
  });
  await parseJsonResponse<{ ok: boolean }>(res);
}

export async function saveSettings(
  settings: PipelineSettings & { clearGeminiApiKey?: boolean },
  reapply = true,
): Promise<{ settings: PipelineSettings; phase1: Phase1Result | null }> {
  const res = await fetch(`/api/settings?reapply=${reapply ? 'true' : 'false'}`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  return parseJsonResponse(res);
}

export async function resetSettings(): Promise<PipelineSettings> {
  const res = await fetch('/api/settings/reset', {
    method: 'POST',
    credentials: 'include',
  });
  return parseJsonResponse<PipelineSettings>(res);
}

export function uploadWithProgress<T>(
  url: string,
  file: File,
  onProgress: (percent: number, stage: 'uploading' | 'processing') => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        const pct = Math.min(85, Math.round((evt.loaded / evt.total) * 85));
        onProgress(pct, pct >= 85 ? 'processing' : 'uploading');
      }
    };

    xhr.upload.onload = () => {
      onProgress(90, 'processing');
    };

    xhr.onload = () => {
      onProgress(100, 'processing');
      try {
        const parsed = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as T);
        } else {
          reject(new Error(parsed?.error || `Server error (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Invalid server response (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file.'));
    };

    const formData = new FormData();
    formData.append('file', file);
    xhr.send(formData);
  });
}

export async function verifyPhase1Domains(useAi?: boolean): Promise<{
  phase1: Phase1Result;
  settings: PipelineSettings;
}> {
  const res = await fetch('/api/phase1/verify-domains', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(typeof useAi === 'boolean' ? { useAi } : {}),
  });
  return parseJsonResponse(res);
}

export async function reclassifyPhase1(payload: {
  email?: string;
  domain?: string;
  classification?: EmailClassification;
  addDomainToSettings?: string;
  addDomainToBusiness?: string;
}): Promise<{ phase1: Phase1Result; settings: PipelineSettings }> {
  const res = await fetch('/api/phase1/reclassify', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function checkCustomDomains(): Promise<{
  domains: DomainMxCheckResult[];
}> {
  const res = await fetch('/api/phase1/check-domains', {
    method: 'POST',
    credentials: 'include',
  });
  return parseJsonResponse(res);
}

export async function runSamplePhase1(
  useAi?: boolean,
): Promise<Phase1ProcessResponse> {
  const qs = typeof useAi === 'boolean' ? `?useAi=${useAi ? 'true' : 'false'}` : '';
  const res = await fetch(`/api/sample/run-phase1${qs}`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJsonResponse<Phase1ProcessResponse>(res);
}

export async function runSamplePhase2(): Promise<Phase2Result> {
  const res = await fetch('/api/sample/run-phase2', {
    method: 'POST',
    credentials: 'include',
  });
  return parseJsonResponse<Phase2Result>(res);
}

export function getExportUrl(
  dataset: 'rds' | 'bm' | 'ds' | 'eds_final' | 'bm_updated',
  format: 'csv' | 'xlsx',
): string {
  return `/api/export/${dataset}?format=${format}`;
}
