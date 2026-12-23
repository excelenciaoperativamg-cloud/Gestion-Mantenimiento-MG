import React, { useState } from 'react';
import {
  X,
  RefreshCw,
  FileSpreadsheet,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Wifi,
  WifiOff,
  CloudUpload,
  Database,
  ArrowRight
} from 'lucide-react';
import { MaintenanceTask, SalidaMtto, GoogleSheetFileInfo, UserCredential } from '../types';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface SyncDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  spreadsheetInfo: GoogleSheetFileInfo | null;
  pendingTasks: MaintenanceTask[];
  pendingSalidas?: SalidaMtto[];
  onTriggerSync: () => Promise<void>;
  isSyncing: boolean;
  syncProgressMessage?: string;
  lastSyncTime?: string;
  hasGoogleToken: boolean;
  onConnectGoogle: () => Promise<void>;
  onCreateSpreadsheet: () => Promise<void>;
  currentUser?: UserCredential | null;
}

export const SyncDrawer: React.FC<SyncDrawerProps> = ({
  isOpen,
  onClose,
  spreadsheetInfo,
  pendingTasks,
  pendingSalidas = [],
  onTriggerSync,
  isSyncing,
  syncProgressMessage,
  lastSyncTime,
  hasGoogleToken,
  onConnectGoogle,
  onCreateSpreadsheet,
  currentUser
}) => {
  const isOnline = useOnlineStatus();
  const [actionError, setActionError] = useState<string | null>(null);

  const isAdmin =
    (currentUser?.username || '').trim().toLowerCase() === 'admin' ||
    (currentUser?.rol || '').trim().toLowerCase() === 'administrador';

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        
        {/* Header */}
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Sincronización en Tiempo Real
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Archivo: BD Tareas Mtto V2
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
          {actionError && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Connection State Card */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Estado de Red
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                isOnline ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
              }`}>
                {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                {isOnline ? 'Conectado a Internet' : 'Sin Conexión (Offline)'}
              </span>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              <span>Última sincronización con Sheets:</span>
              <span className="font-mono font-medium">
                {lastSyncTime ? new Date(lastSyncTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Pendiente'}
              </span>
            </div>
          </div>

          {/* Google Sheets Target File Card */}
          <div className="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block mb-1">
                  Hoja de Cálculo Vinculada
                </span>
                <h4 className="font-bold text-slate-900 dark:text-white">
                  {spreadsheetInfo?.name || 'BD Tareas Mtto V2'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Hojas: <span className="font-semibold text-slate-700 dark:text-slate-300">BD Tareas Mtto</span>, <span className="font-semibold text-slate-700 dark:text-slate-300">PASSWORD</span>, <span className="font-semibold text-slate-700 dark:text-slate-300">Salidas</span>, <span className="font-semibold text-slate-700 dark:text-slate-300">Artículos</span> y <span className="font-semibold text-slate-700 dark:text-slate-300">Centro Costos</span>
                </p>
              </div>

              {isAdmin && spreadsheetInfo?.url && (
                <a
                  href={spreadsheetInfo.url}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200 rounded-xl transition"
                  title="Abrir hoja de cálculo en Google Sheets (Solo Admin)"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
            </div>

            {isAdmin && spreadsheetInfo?.id ? (
              <div className="text-[11px] font-mono text-slate-400 bg-white/60 dark:bg-slate-900/60 p-2 rounded-lg truncate border border-emerald-500/20">
                ID: {spreadsheetInfo.id}
              </div>
            ) : !isAdmin ? (
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20 p-2 rounded-lg border border-emerald-500/20">
                Almacenamiento seguro centralizado • Acceso a la base restringido por políticas de seguridad
              </div>
            ) : hasGoogleToken ? (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await onCreateSpreadsheet();
                    } catch (e: any) {
                      setActionError(e.message);
                    }
                  }}
                  className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Crear archivo "BD Tareas Mtto V2" ahora</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Pending Queue Section */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Cola de Envío Local ({pendingTasks.length + pendingSalidas.length})
              </h4>
              {pendingTasks.length + pendingSalidas.length > 0 && (
                <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                  Guardadas en dispositivo
                </span>
              )}
            </div>

            {pendingTasks.length + pendingSalidas.length === 0 ? (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/30 border border-dashed border-slate-200 dark:border-slate-800 text-center">
                <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1.5" />
                <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                  Todo está al día
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  No hay tareas ni salidas pendientes por subir a Google Sheets.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {pendingTasks.map((t) => (
                  <div
                    key={t.id}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between"
                  >
                    <div>
                      <div className="font-mono font-bold text-sky-600 dark:text-sky-400">
                        {t.id}
                      </div>
                      <div className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                        {t.equipo}
                      </div>
                    </div>
                    <span className="text-[10px] bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 rounded-md font-semibold">
                      Tarea
                    </span>
                  </div>
                ))}
                {pendingSalidas.map((s) => (
                  <div
                    key={s.idSalidas}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between"
                  >
                    <div>
                      <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {s.idSalidas}
                      </div>
                      <div className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[200px]">
                        {s.descripcion || s.codigo}
                      </div>
                    </div>
                    <span className="text-[10px] bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 rounded-md font-semibold">
                      Salida
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Google Auth Status & Connect */}
          {!hasGoogleToken ? (
            isAdmin ? (
              <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/20 text-center space-y-2.5">
                <p className="text-xs text-sky-900 dark:text-sky-200 font-medium">
                  Vincular cuenta administradora para sincronización con Google Sheets:
                </p>
                <button
                  type="button"
                  onClick={onConnectGoogle}
                  className="w-full py-2.5 px-4 bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold rounded-xl shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Conectar cuenta Google Maestra</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 space-y-1">
                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 block">
                  Sincronización Automática
                </span>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  Las tareas se guardan de forma instantánea en tu dispositivo y se sincronizan automáticamente con la nube sin necesidad de permisos o cuentas de Google personales.
                </p>
              </div>
            )
          ) : (
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block animate-pulse"></span>
                  Conexión Segura Permanente
                </span>
                <span className="text-[10px] font-bold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md">
                  Sesión Activa
                </span>
              </div>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                Conectado continuamente con Google Sheets sin requerir confirmación de permisos en cada sesión.
              </p>
            </div>
          )}

          {/* Sync Progress Message */}
          {syncProgressMessage && (
            <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs text-sky-700 dark:text-sky-300 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{syncProgressMessage}</span>
            </div>
          )}
        </div>

        {/* Action Button Footer */}
        <div className="p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 shrink-0">
          <button
            type="button"
            onClick={onTriggerSync}
            disabled={isSyncing || !isOnline}
            className="w-full py-3 px-4 bg-sky-600 hover:bg-sky-500 active:bg-sky-700 disabled:bg-slate-400 text-white font-semibold text-sm rounded-xl shadow-lg shadow-sky-600/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>
              {isSyncing
                ? 'Sincronizando con Google Sheets...'
                : !isOnline
                ? 'Sin internet (Modo Offline)'
                : 'Sincronizar Todo Ahora'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
