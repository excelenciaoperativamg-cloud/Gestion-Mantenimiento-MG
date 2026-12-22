import React from 'react';
import { WifiOff, CloudUpload, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface OfflineIndicatorProps {
  pendingCount: number;
  onSyncClick: () => void;
  isSyncing: boolean;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  pendingCount,
  onSyncClick,
  isSyncing
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline && pendingCount === 0) {
    return null;
  }

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-auto z-40 animate-in slide-in-from-bottom-2 duration-200">
      <div
        className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl shadow-lg border backdrop-blur-md text-xs sm:text-sm font-medium transition ${
          !isOnline
            ? 'bg-amber-500/95 text-white border-amber-600/50 shadow-amber-500/20'
            : 'bg-sky-600/95 text-white border-sky-700/50 shadow-sky-600/20'
        }`}
      >
        <div className="flex items-center gap-2">
          {!isOnline ? (
            <>
              <WifiOff className="w-4 h-4 shrink-0 animate-pulse" />
              <span>Modo Sin Conexión — Los datos se guardan en el dispositivo</span>
            </>
          ) : (
            <>
              <CloudUpload className="w-4 h-4 shrink-0" />
              <span>{pendingCount} {pendingCount === 1 ? 'tarea pendiente' : 'tareas pendientes'} por subir</span>
            </>
          )}
        </div>

        {isOnline && pendingCount > 0 && (
          <button
            onClick={onSyncClick}
            disabled={isSyncing}
            className="flex items-center gap-1.5 px-3 py-1 bg-white text-sky-700 hover:bg-sky-50 rounded-lg text-xs font-semibold shadow-xs transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Subiendo...' : 'Subir ahora'}
          </button>
        )}
      </div>
    </div>
  );
};
