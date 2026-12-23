import React, { useState, useEffect, useMemo } from 'react';
import {
  Lock,
  User,
  Eye,
  EyeOff,
  AlertCircle,
  RefreshCw,
  ArrowRight,
  CheckCircle2
} from 'lucide-react';
import { UserCredential } from '../types';
import {
  initDatabase,
  getAllCredentials,
  getDirectoryUsers,
  verifyUserLogin,
  getConfig
} from '../services/db';
import { getAccessToken, googleSignIn } from '../services/firebaseAuth';
import { findMaintenanceSpreadsheet, syncCredentialsFromSheet } from '../services/googleSheets';
import { fetchPermissionsFromServer, tryServerLogin } from '../services/catalogSync';

interface LoginScreenProps {
  onLoginSuccess: (user: UserCredential, sessionToken?: string | null) => void;
  onGoogleConnected?: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  onGoogleConnected
}) => {
  const [allUsers, setAllUsers] = useState<UserCredential[]>([]);
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSyncingUsers, setIsSyncingUsers] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const loadLocalCredentials = async (): Promise<UserCredential[]> => {
    await initDatabase();
    const [creds, dirUsers] = await Promise.all([getAllCredentials(), getDirectoryUsers()]);
    const mergedMap = new Map<string, UserCredential>();
    for (const u of creds) {
      const key = `${(u.sede || 'MG').toUpperCase()}_${u.username.trim().toLowerCase()}`;
      mergedMap.set(key, u);
    }
    for (const u of dirUsers) {
      const key = `${(u.sede || 'MG').toUpperCase()}_${u.username.trim().toLowerCase()}`;
      mergedMap.set(key, u);
    }
    const merged = Array.from(mergedMap.values());
    setAllUsers(merged);
    return merged;
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await loadLocalCredentials();

        // 1. Silent server refresh of live PASSWORD directory (no Google popup)
        const serverRes = await fetchPermissionsFromServer();
        if (serverRes.ok && mounted) {
          await loadLocalCredentials();
          return;
        }

        // 2. Fallback: silent refresh if a Google token already exists
        const token = await getAccessToken();
        if (token && mounted) {
          const savedId = await getConfig<string>('spreadsheet_id', '');
          let sheetId = savedId;
          if (!sheetId) {
            const search = await findMaintenanceSpreadsheet(token);
            sheetId = search.spreadsheetId || '';
          }
          if (sheetId) {
            await syncCredentialsFromSheet(sheetId, token);
            if (mounted) {
              await loadLocalCredentials();
            }
          }
        }
      } catch {
        // Fallback smoothly to cached PASSWORD sheet users
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // Unique usernames from PASSWORD sheet for autocomplete
  const availableUsers = useMemo(() => {
    const map = new Map<string, UserCredential>();
    for (const u of allUsers) {
      const key = u.username.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, u);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.username.localeCompare(b.username));
  }, [allUsers]);

  const handleRefreshFromPasswordSheet = async () => {
    setErrorMsg(null);
    setSyncNotice(null);
    setIsSyncingUsers(true);
    try {
      // 1. Primary path: server API -> Google Apps Script (works on Vercel without Firebase popup)
      const serverRes = await fetchPermissionsFromServer();
      if (serverRes.ok) {
        const merged = await loadLocalCredentials();
        const uniqueCount = new Set(
          merged.map((u) => u.username.trim().toLowerCase())
        ).size;
        setSyncNotice(`Usuarios actualizados desde la hoja PASSWORD (${uniqueCount}).`);
        return;
      }

      if (serverRes.error) {
        setErrorMsg(serverRes.error);
        return;
      }

      // 2. Fallback only when server API is not available
      let token = await getAccessToken();
      if (!token) {
        const res = await googleSignIn();
        token = res?.accessToken || null;
        if (token && onGoogleConnected) onGoogleConnected();
      }
      if (!token) {
        setErrorMsg('No se obtuvo autorización para leer la hoja PASSWORD.');
        return;
      }

      const search = await findMaintenanceSpreadsheet(token);
      if (!search.found || !search.spreadsheetId) {
        throw new Error('No se encontró el archivo BD Tareas Mtto V2.');
      }

      const fresh = await syncCredentialsFromSheet(search.spreadsheetId, token);
      await loadLocalCredentials();
      setSyncNotice(`Usuarios actualizados desde la hoja PASSWORD (${fresh.length}).`);
    } catch (err: any) {
      const code = err?.code || '';
      const rawMsg = String(err?.message || '');
      if (code === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
        setErrorMsg(
          'Este dominio no requiere iniciar sesión con Google: la hoja PASSWORD se sincroniza automáticamente desde el servidor.'
        );
      } else {
        setErrorMsg(rawMsg || 'No se pudo actualizar la hoja PASSWORD.');
      }
    } finally {
      setIsSyncingUsers(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSyncNotice(null);

    if (!username.trim()) {
      setErrorMsg('Selecciona o ingresa un usuario de la hoja PASSWORD.');
      return;
    }
    if (!password.trim()) {
      setErrorMsg('Ingresa tu contraseña.');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Try server-side validation against PASSWORD sheet (no Google email popup, no password leak)
      const serverAuth = await tryServerLogin(username, password);
      if (serverAuth.status === 'ok') {
        onLoginSuccess(serverAuth.user, serverAuth.token);
        return;
      }
      if (serverAuth.status === 'invalid') {
        setErrorMsg(
          serverAuth.errorReason === 'INVALID_PASSWORD'
            ? 'Contraseña incorrecta. Verifica tus credenciales.'
            : 'Usuario no encontrado en la hoja PASSWORD.'
        );
        return;
      }

      // 2. Fallback to local cached PASSWORD users (offline mode or before Vercel env vars are set)
      const result = await verifyUserLogin(username, password);
      if (result.user) {
        onLoginSuccess(result.user);
      } else if (result.errorReason === 'INVALID_PASSWORD') {
        setErrorMsg('Contraseña incorrecta. Verifica tus credenciales.');
      } else {
        setErrorMsg('Usuario no encontrado en la hoja PASSWORD.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al validar las credenciales.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex font-sans">
      {/* Left Brand Panel (Desktop) */}
      <aside className="hidden lg:flex lg:w-[44%] bg-[#0a2958] text-white flex-col justify-between p-12 relative overflow-hidden">
        <div className="absolute inset-0 opacity-10 pointer-events-none bg-[radial-gradient(circle_at_top_right,#ffffff_0%,transparent_55%)]" />

        <div className="relative z-10 flex items-center gap-3.5">
          <div className="bg-white rounded-xl px-2 py-1.5 flex items-center justify-center shadow-sm shrink-0">
            <img
              src="/assets/aistudio/logo_639f00ab.png"
              alt="MG Consultores S.A.S"
              className="h-9 w-auto object-contain"
            />
          </div>
          <div>
            <p className="text-lg font-extrabold tracking-tight leading-none">
              SISTEMA MTTO
            </p>
            <p className="text-xs text-slate-300 mt-1">
              Gestión de Mantenimiento y Salidas
            </p>
          </div>
        </div>

        <div className="relative z-10 flex flex-col items-start gap-6 max-w-md my-auto py-6">
          <h1 className="text-4xl font-extrabold leading-[1.12] tracking-tight">
            Control operativo en planta, en tiempo real.
          </h1>
          <div className="w-full max-w-sm rounded-2xl bg-slate-100/95 p-4 shadow-xl ring-1 ring-white/20">
            <img
              src="/assets/aistudio/Materiales_ce0a05b1.png"
              alt="Materiales y herramientas de mantenimiento"
              className="w-full h-auto max-h-72 object-contain mx-auto"
            />
          </div>
        </div>

        <footer className="relative z-10 text-xs text-slate-300 flex items-center gap-2">
          <span>© 2026 MG Consultores S.A.S</span>
          <span aria-hidden="true">•</span>
          <span>Gestión Mantenimiento MG</span>
        </footer>
      </aside>

      {/* Right Login Form Panel */}
      <main className="flex-1 flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div className="w-full max-w-md space-y-6">
          {/* Mobile Brand Header */}
          <div className="flex lg:hidden flex-col items-center gap-3 mb-2">
            <div className="flex items-center gap-3">
              <div className="bg-white rounded-xl px-2 py-1 border border-slate-200 shadow-xs flex items-center justify-center shrink-0">
                <img
                  src="/assets/aistudio/logo_639f00ab.png"
                  alt="MG Consultores S.A.S"
                  className="h-8 w-auto object-contain"
                />
              </div>
              <div>
                <p className="text-base font-extrabold text-[#0a2958] leading-none">
                  SISTEMA MTTO
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Gestión de Mantenimiento
                </p>
              </div>
            </div>
            <img
              src="/assets/aistudio/Materiales_ce0a05b1.png"
              alt="Materiales y herramientas de mantenimiento"
              className="w-40 h-auto object-contain"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-7 sm:p-8 shadow-xs space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                Iniciar sesión
              </h2>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {syncNotice && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{syncNotice}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Usuario from PASSWORD sheet */}
              <div className="space-y-1.5">
                <label
                  htmlFor="login-username"
                  className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                >
                  <User className="w-3.5 h-3.5 text-[#0a2958]" />
                  <span>Usuario</span>
                </label>
                <input
                  id="login-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ingresa tu usuario"
                  autoComplete="off"
                  disabled={isLoading || isSubmitting}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958] focus:border-[#0a2958]"
                />
              </div>

              {/* Contraseña */}
              <div className="space-y-1.5">
                <label
                  htmlFor="login-password"
                  className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5 text-[#0a2958]" />
                  <span>Contraseña</span>
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ingresa tu contraseña"
                    autoComplete="current-password"
                    disabled={isSubmitting}
                    className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958] focus:border-[#0a2958]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || isLoading}
                className="w-full py-3 px-4 rounded-xl bg-[#0a2958] hover:bg-[#082146] text-white text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span>{isSubmitting ? 'Validando...' : 'Ingresar al sistema'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
              <span className="tabular-nums">
                {availableUsers.length} usuarios disponibles
              </span>
              <button
                type="button"
                onClick={handleRefreshFromPasswordSheet}
                disabled={isSyncingUsers}
                className="inline-flex items-center gap-1.5 font-semibold text-[#0a2958] hover:underline cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingUsers ? 'animate-spin' : ''}`} />
                <span>Actualizar PASSWORD</span>
              </button>
            </div>
          </div>

          <footer className="flex lg:hidden items-center justify-center gap-2 text-xs text-slate-500">
            <span>© 2026 MG Consultores S.A.S</span>
            <span aria-hidden="true">•</span>
            <span>Gestión Mantenimiento MG</span>
          </footer>
        </div>
      </main>
    </div>
  );
};
