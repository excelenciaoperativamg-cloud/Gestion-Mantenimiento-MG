import React, { useState, useEffect, useMemo } from 'react';
import {
  Wrench,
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
  verifyUserLogin,
  getConfig
} from '../services/db';
import { getAccessToken, googleSignIn } from '../services/firebaseAuth';
import { findMaintenanceSpreadsheet, syncCredentialsFromSheet } from '../services/googleSheets';
import { tryServerLogin } from '../services/catalogSync';

interface LoginScreenProps {
  onLoginSuccess: (user: UserCredential) => void;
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

  const loadLocalCredentials = async () => {
    await initDatabase();
    const creds = await getAllCredentials();
    setAllUsers(creds);
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await loadLocalCredentials();

        // Silent background refresh of PASSWORD sheet if a Google token already exists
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
      setErrorMsg(err?.message || 'No se pudo actualizar la hoja PASSWORD.');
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
        onLoginSuccess(serverAuth.user);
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
          <div className="w-11 h-11 rounded-xl bg-[#dc2626] flex items-center justify-center shadow-sm">
            <Wrench className="w-6 h-6 text-white" />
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

        <div className="relative z-10 space-y-5 max-w-md">
          <h1 className="text-4xl font-extrabold leading-[1.12] tracking-tight">
            Control operativo en planta, en tiempo real.
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Accede con tu usuario asignado en la hoja PASSWORD para registrar tareas de mantenimiento y salidas de materiales de tu sede.
          </p>

          <div className="pt-4 border-t border-white/15 grid grid-cols-2 gap-6 text-xs">
            <div>
              <p className="font-bold text-white uppercase tracking-wider">Tareas Mtto</p>
              <p className="text-slate-300 mt-1">Solicitudes, programación y cierre técnico.</p>
            </div>
            <div>
              <p className="font-bold text-white uppercase tracking-wider">Salidas Mtto</p>
              <p className="text-slate-300 mt-1">Control de entregas con artículos y costos.</p>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-400">
          Acceso corporativo por sede • Sincronizado con BD Tareas Mtto V2
        </div>
      </aside>

      {/* Right Login Form Panel */}
      <main className="flex-1 flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div className="w-full max-w-md space-y-6">
          {/* Mobile Brand Header */}
          <div className="flex lg:hidden items-center justify-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-[#0a2958] flex items-center justify-center">
              <Wrench className="w-5 h-5 text-white" />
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
                  list="password-users-datalist"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={isLoading ? 'Cargando usuarios...' : 'Escribe o selecciona tu usuario'}
                  autoComplete="username"
                  disabled={isLoading || isSubmitting}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958] focus:border-[#0a2958]"
                />
                <datalist id="password-users-datalist">
                  {availableUsers.map((u) => (
                    <option key={u.id || u.username} value={u.username}>
                      {u.nombre} ({u.rol})
                    </option>
                  ))}
                </datalist>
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
        </div>
      </main>
    </div>
  );
};
