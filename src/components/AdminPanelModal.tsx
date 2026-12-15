import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  History,
  KeyRound,
  Shield,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import type {
  PublicUser,
  SecurityAuditLogEntry,
  UserRole,
} from '../../shared/pipelineTypes.ts';
import {
  createAdminUser,
  deleteAdminUser,
  fetchAdminUsers,
  fetchAuditLogs,
  updateAdminUser,
} from '../api.ts';

interface AdminPanelModalProps {
  open: boolean;
  currentUser: PublicUser;
  onClose: () => void;
  onUsersChanged?: (pendingCount: number) => void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  open,
  currentUser,
  onClose,
  onUsersChanged,
}) => {
  const [tab, setTab] = useState<'users' | 'audit'>('users');
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [logs, setLogs] = useState<SecurityAuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create user form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('analyst');
  const [newCanExport, setNewCanExport] = useState(true);
  const [newMustChange, setNewMustChange] = useState(true);
  const [creating, setCreating] = useState(false);

  // Password reset inline modal state
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, lRes] = await Promise.all([
        fetchAdminUsers(),
        fetchAuditLogs(),
      ]);
      setUsers(uRes.users);
      setLogs(lRes.logs);
      onUsersChanged?.(
        uRes.users.filter((u) => u.status === 'pending').length,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadAll();
    }
  }, [open]);

  if (!open) return null;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await createAdminUser({
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
        canExport: newCanExport,
        mustChangePassword: newMustChange,
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateUser = async (
    id: number,
    payload: Parameters<typeof updateAdminUser>[1],
  ) => {
    setError(null);
    try {
      await updateAdminUser(id, payload);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user');
    }
  };

  const handleDeleteUser = async (id: number) => {
    setError(null);
    try {
      await deleteAdminUser(id);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user');
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-5xl rounded-2xl bg-white dark:bg-[#0d1410] border border-slate-200 dark:border-[#1c2b22] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#1c2b22] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                Admin Access Control &amp; Security Audit
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Approve users, manage export permissions, revoke access, and audit CRM data activity
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 dark:border-[#1c2b22] flex items-center gap-2 bg-slate-50/50 dark:bg-black/30">
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              tab === 'users'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Users &amp; Access Requests ({users.length})
            {pendingUsers.length > 0 && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500 text-white">
                {pendingUsers.length} pending
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              tab === 'audit'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Security Audit Log ({logs.length})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'users' ? (
            <>
              {/* Create User Form */}
              <form
                onSubmit={handleCreateUser}
                className="rounded-2xl border border-slate-200 dark:border-[#1c2b22] bg-slate-50/60 dark:bg-black/40 p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-zinc-200">
                  <UserPlus className="w-4 h-4 text-emerald-500" />
                  Grant Access — Create Approved User
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Full Name"
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-900 dark:text-zinc-100"
                  />
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="Work Email"
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-900 dark:text-zinc-100"
                  />
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Temp Password (10+ chars)"
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-900 dark:text-zinc-100"
                  />
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-900 dark:text-zinc-100"
                  >
                    <option value="analyst">Analyst (Pipeline User)</option>
                    <option value="admin">Admin (Full Control)</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-zinc-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newRole === 'admin' ? true : newCanExport}
                        disabled={newRole === 'admin'}
                        onChange={(e) => setNewCanExport(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600"
                      />
                      Allow CSV/XLSX Export
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newMustChange}
                        onChange={(e) => setNewMustChange(e.target.checked)}
                        className="rounded border-slate-300 text-emerald-600"
                      />
                      Require Password Change on First Login
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={creating}
                    className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    {creating ? 'Creating...' : 'Create Active User'}
                  </button>
                </div>
              </form>

              {/* Users List */}
              <div className="rounded-2xl border border-slate-200 dark:border-[#1c2b22] overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-[#050806] border-b border-slate-200 dark:border-[#1c2b22] text-slate-600 dark:text-zinc-300">
                      <th className="py-2.5 px-3 font-semibold">User</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold">Role</th>
                      <th className="py-2.5 px-3 font-semibold">Export</th>
                      <th className="py-2.5 px-3 font-semibold">Last Sign-In</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1a291f]">
                    {loading && users.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          Loading users...
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => {
                        const isSelf = u.id === currentUser.id;
                        return (
                          <React.Fragment key={u.id}>
                            <tr className="hover:bg-slate-50/70 dark:hover:bg-[#16231b]/30">
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-slate-900 dark:text-zinc-100">
                                  {u.name} {isSelf && <span className="text-emerald-500">(You)</span>}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {u.email}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                {u.status === 'active' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Active
                                  </span>
                                ) : u.status === 'pending' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                    <ShieldAlert className="w-3 h-3" />
                                    Pending Approval
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                                    Disabled
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <select
                                  value={u.role}
                                  disabled={isSelf}
                                  onChange={(e) =>
                                    handleUpdateUser(u.id, {
                                      role: e.target.value as UserRole,
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410] text-slate-800 dark:text-zinc-200 disabled:opacity-50"
                                >
                                  <option value="analyst">Analyst</option>
                                  <option value="admin">Admin</option>
                                </select>
                              </td>
                              <td className="py-2.5 px-3">
                                <button
                                  type="button"
                                  disabled={u.role === 'admin'}
                                  onClick={() =>
                                    handleUpdateUser(u.id, {
                                      canExport: !u.canExport,
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-50 ${
                                    u.canExport || u.role === 'admin'
                                      ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800'
                                      : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-[#131d17] dark:text-zinc-400 dark:border-[#24382c]'
                                  }`}
                                >
                                  <Download className="w-3 h-3" />
                                  {u.canExport || u.role === 'admin' ? 'Allowed' : 'Blocked'}
                                </button>
                              </td>
                              <td className="py-2.5 px-3 text-[11px] text-slate-500">
                                {u.lastLoginAt
                                  ? new Date(u.lastLoginAt).toLocaleString()
                                  : 'Never'}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {u.status === 'pending' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateUser(u.id, {
                                          status: 'active',
                                          canExport: true,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                                    >
                                      <UserCheck className="w-3 h-3" />
                                      Approve
                                    </button>
                                  )}

                                  {u.status === 'active' && !isSelf && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateUser(u.id, {
                                          status: 'disabled',
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-[11px] font-semibold cursor-pointer"
                                    >
                                      <UserX className="w-3 h-3" />
                                      Revoke
                                    </button>
                                  )}

                                  {u.status === 'disabled' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateUser(u.id, {
                                          status: 'active',
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 text-[11px] font-semibold cursor-pointer"
                                    >
                                      <UserCheck className="w-3 h-3" />
                                      Re-enable
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResetUserId(
                                        resetUserId === u.id ? null : u.id,
                                      );
                                      setResetPwValue('');
                                    }}
                                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#24382c] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#16231b] cursor-pointer"
                                    title="Reset password"
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                  </button>

                                  {!isSelf && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteUser(u.id)}
                                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                      title="Delete user"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>

                            {resetUserId === u.id && (
                              <tr className="bg-emerald-50/40 dark:bg-emerald-950/20">
                                <td colSpan={6} className="px-4 py-2.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                                      Set new password for <strong>{u.email}</strong>:
                                    </span>
                                    <input
                                      type="password"
                                      value={resetPwValue}
                                      onChange={(e) => setResetPwValue(e.target.value)}
                                      placeholder="Min 10 chars, letters & numbers"
                                      className="px-3 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#24382c] bg-white dark:bg-[#0d1410]"
                                    />
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await handleUpdateUser(u.id, {
                                          newPassword: resetPwValue,
                                          mustChangePassword: true,
                                        });
                                        setResetUserId(null);
                                        setResetPwValue('');
                                      }}
                                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                                    >
                                      Save Password
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setResetUserId(null)}
                                      className="px-2.5 py-1 text-xs text-slate-500 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            /* Security Audit Log */
            <div className="rounded-2xl border border-slate-200 dark:border-[#1c2b22] overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#050806] border-b border-slate-200 dark:border-[#1c2b22] text-slate-600 dark:text-zinc-300">
                    <th className="py-2.5 px-3 font-semibold">Timestamp</th>
                    <th className="py-2.5 px-3 font-semibold">Event</th>
                    <th className="py-2.5 px-3 font-semibold">Actor</th>
                    <th className="py-2.5 px-3 font-semibold">Detail</th>
                    <th className="py-2.5 px-3 font-semibold">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1a291f]">
                  {logs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-[#16231b]/30">
                      <td className="py-2 px-3 whitespace-nowrap text-slate-500">
                        {new Date(entry.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded font-mono text-[11px] bg-slate-100 dark:bg-[#131d17] text-slate-700 dark:text-zinc-200">
                          {entry.eventType}
                        </span>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap font-mono text-slate-700 dark:text-zinc-300">
                        {entry.actorEmail}
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-zinc-300">
                        {entry.detail}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap font-mono text-slate-400">
                        {entry.ip}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
