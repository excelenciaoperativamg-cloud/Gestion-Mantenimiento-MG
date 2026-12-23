import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Search,
  RotateCcw,
  Users,
  Wrench,
  PackageMinus,
  CheckCircle2,
  AlertCircle,
  X,
  Lock,
  RefreshCw
} from 'lucide-react';
import {
  UserCredential,
  UserModulePermissions,
  UserPermissionsMap
} from '../types';
import {
  getAllCredentials,
  getDirectoryUsers,
  getUserPermissionKey,
  isUserAdmin,
  resolveEffectivePermissions
} from '../services/db';
import { fetchPermissionsFromServer } from '../services/catalogSync';

interface PermissionSaveStatus {
  synced: boolean;
  message?: string;
}

interface PermisosViewProps {
  permissionsMap: UserPermissionsMap;
  catalogVersion: number;
  onTogglePermission: (
    userKey: string,
    module: keyof UserModulePermissions,
    allowed: boolean
  ) => Promise<PermissionSaveStatus>;
  onResetDefaults: () => Promise<PermissionSaveStatus>;
  onRefreshPermissions: () => void;
}

export const PermisosView: React.FC<PermisosViewProps> = ({
  permissionsMap,
  catalogVersion,
  onTogglePermission,
  onResetDefaults,
  onRefreshPermissions
}) => {
  const [users, setUsers] = useState<UserCredential[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sedeFilter, setSedeFilter] = useState('TODAS');
  const [roleFilter, setRoleFilter] = useState('TODOS');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'success' | 'warning' } | null>(
    null
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadMergedUsers = async () => {
    const [localList, dirList] = await Promise.all([
      getAllCredentials(),
      getDirectoryUsers()
    ]);
    const mergedMap = new Map<string, UserCredential>();
    for (const u of localList) {
      mergedMap.set(getUserPermissionKey(u).toLowerCase(), u);
    }
    // Prefer live PASSWORD sheet directory users (e.g. super.mtto)
    for (const u of dirList) {
      mergedMap.set(getUserPermissionKey(u).toLowerCase(), u);
    }
    const sorted = Array.from(mergedMap.values()).sort((a, b) => {
      const adminDiff = Number(isUserAdmin(b)) - Number(isUserAdmin(a));
      if (adminDiff !== 0) return adminDiff;
      const sedeDiff = (a.sede || '').localeCompare(b.sede || '');
      if (sedeDiff !== 0) return sedeDiff;
      return (a.nombre || a.username).localeCompare(b.nombre || b.username, 'es', {
        sensitivity: 'base'
      });
    });
    setUsers(sorted);
  };

  useEffect(() => {
    let cancelled = false;
    loadMergedUsers();
    fetchPermissionsFromServer().then(async (res) => {
      if (cancelled) return;
      if (res.ok) {
        await loadMergedUsers();
      } else if (res.error) {
        setFeedback((prev) => prev ?? { text: res.error!, tone: 'warning' });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [catalogVersion]);

  const availableSedes = useMemo(() => {
    return Array.from(
      new Set(users.map((u) => (u.sede || '').trim().toUpperCase()).filter(Boolean))
    ).sort();
  }, [users]);

  const availableRoles = useMemo(() => {
    return Array.from(
      new Set(users.map((u) => (u.rol || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'es'));
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (sedeFilter !== 'TODAS' && (u.sede || '').toUpperCase() !== sedeFilter) {
        return false;
      }
      if (roleFilter !== 'TODOS' && (u.rol || '') !== roleFilter) {
        return false;
      }
      if (!q) return true;
      return [u.username, u.nombre, u.area, u.rol, u.sede]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [users, searchQuery, sedeFilter, roleFilter]);

  const stats = useMemo(() => {
    const total = users.length;
    const admins = users.filter((u) => isUserAdmin(u)).length;
    const withTareas = users.filter(
      (u) => resolveEffectivePermissions(u, permissionsMap).tareas
    ).length;
    const withSalidas = users.filter(
      (u) => resolveEffectivePermissions(u, permissionsMap).salidas
    ).length;
    return { total, admins, withTareas, withSalidas };
  }, [users, permissionsMap]);

  const handleToggle = async (
    user: UserCredential,
    module: keyof UserModulePermissions
  ) => {
    if (isUserAdmin(user)) return;
    const key = getUserPermissionKey(user);
    const current = resolveEffectivePermissions(user, permissionsMap);
    const nextValue = !current[module];
    setBusyKey(`${key}_${module}`);
    try {
      const status = await onTogglePermission(key, module, nextValue);
      const label = `${nextValue ? 'Habilitado' : 'Restringido'} ${
        module === 'salidas' ? 'Salidas Mtto' : 'Tareas Mtto'
      } para ${user.nombre || user.username}`;
      if (status.synced) {
        setFeedback({
          text: `${label}. Sincronizado en Google Sheets.`,
          tone: 'success'
        });
      } else {
        setFeedback({
          text: status.message || `${label} (solo local).`,
          tone: 'warning'
        });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleReset = async () => {
    setBusyKey('reset');
    try {
      const status = await onResetDefaults();
      if (status.synced) {
        setFeedback({
          text: 'Permisos restablecidos y sincronizados en Google Sheets.',
          tone: 'success'
        });
      } else {
        setFeedback({
          text:
            status.message ||
            'Permisos restablecidos localmente: Salidas Mtto visible únicamente para administradores.',
          tone: 'warning'
        });
      }
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Dark Navy Hero Banner */}
      <div className="rounded-2xl bg-[#0a2958] text-white px-6 py-6 sm:px-8 sm:py-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Permisos
          </h1>
          <p className="text-sm text-slate-200 mt-1">
            Control de acceso a módulos por usuario. Salidas Mtto está habilitado solo para administradores por defecto.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefreshPermissions}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={busyKey === 'reset'}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Restablecer</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Total Usuarios</p>
            <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
              {stats.total}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-100 text-slate-700">
            <Users className="w-5 h-5" />
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Acceso Tareas Mtto</p>
            <p className="text-2xl font-extrabold text-[#0a2958] tabular-nums mt-1">
              {stats.withTareas}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-sky-50 text-[#0a2958]">
            <Wrench className="w-5 h-5" />
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Acceso Salidas Mtto</p>
            <p className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">
              {stats.withSalidas}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700">
            <PackageMinus className="w-5 h-5" />
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Administradores</p>
            <p className="text-2xl font-extrabold text-[#dc2626] tabular-nums mt-1">
              {stats.admins}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-red-50 text-[#dc2626]">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
            feedback.tone === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.tone === 'warning' ? (
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className={`p-1 rounded cursor-pointer ${
              feedback.tone === 'warning'
                ? 'text-amber-600 hover:text-amber-800'
                : 'text-emerald-600 hover:text-emerald-800'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Permissions Table Card */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por usuario, nombre, área o sede..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
            />
          </div>
          <select
            value={sedeFilter}
            onChange={(e) => setSedeFilter(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
          >
            <option value="TODAS">Todas las sedes</option>
            {availableSedes.map((s) => (
              <option key={s} value={s}>
                Sede {s}
              </option>
            ))}
          </select>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
          >
            <option value="TODOS">Todos los roles</option>
            {availableRoles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Usuario</th>
                <th className="py-3 px-4">Sede / Área</th>
                <th className="py-3 px-4">Rol</th>
                <th className="py-3 px-4 text-center">Tareas Mtto</th>
                <th className="py-3 px-4 text-center">Salidas Mtto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 px-4 text-center text-slate-500">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">
                      No se encontraron usuarios
                    </p>
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const key = getUserPermissionKey(u);
                  const admin = isUserAdmin(u);
                  const perms = resolveEffectivePermissions(u, permissionsMap);

                  return (
                    <tr key={key} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">
                          {u.nombre || u.username}
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          {u.username}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        <span className="font-mono text-xs font-bold text-[#0a2958]">
                          {u.sede}
                        </span>
                        <span className="text-slate-300 mx-1.5">/</span>
                        <span className="text-xs text-slate-600">
                          {u.area || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                            admin
                              ? 'bg-red-50 text-[#dc2626] border border-red-200'
                              : 'bg-slate-100 text-slate-700 border border-slate-200'
                          }`}
                        >
                          {u.rol || 'Operador'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {admin ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                            <Lock className="w-3 h-3" /> Siempre activo
                          </span>
                        ) : (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={perms.tareas}
                            disabled={busyKey === `${key}_tareas`}
                            onClick={() => handleToggle(u, 'tareas')}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition cursor-pointer disabled:opacity-50 ${
                              perms.tareas ? 'bg-[#0a2958]' : 'bg-slate-300'
                            }`}
                            title={
                              perms.tareas
                                ? 'Deshabilitar Tareas Mtto'
                                : 'Habilitar Tareas Mtto'
                            }
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                                perms.tareas ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {admin ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                            <Lock className="w-3 h-3" /> Siempre activo
                          </span>
                        ) : (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={perms.salidas}
                            disabled={busyKey === `${key}_salidas`}
                            onClick={() => handleToggle(u, 'salidas')}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition cursor-pointer disabled:opacity-50 ${
                              perms.salidas ? 'bg-emerald-600' : 'bg-slate-300'
                            }`}
                            title={
                              perms.salidas
                                ? 'Restringir Salidas Mtto'
                                : 'Habilitar Salidas Mtto'
                            }
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                                perms.salidas ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
