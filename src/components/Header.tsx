import React from 'react';
import {
  Menu,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  LogOut
} from 'lucide-react';
import { UserCredential } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  currentUser: UserCredential;
  isAdmin: boolean;
  pendingCount: number;
  onOpenSyncDrawer: () => void;
  onOpenMobileMenu: () => void;
  onLogout: () => void;
  isSyncing: boolean;
}

function getInitials(name?: string, username?: string): string {
  const source = (name || username || 'US').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  isAdmin,
  pendingCount,
  onOpenSyncDrawer,
  onOpenMobileMenu,
  onLogout,
  isSyncing
}) => {
  const initials = getInitials(currentUser.nombre, currentUser.username);

  return (
    <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0">
      {/* Left: Mobile Menu Toggle */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
          aria-label="Abrir menú lateral"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {/* Right: Install, Sync, Role, User */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <PWAInstallButton />

        <button
          type="button"
          onClick={onOpenSyncDrawer}
          className={`relative p-2 rounded-xl border transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            pendingCount > 0
              ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
          title="Sincronizar con Google Sheets"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-[#0a2958]' : ''}`} />
          {pendingCount > 0 && (
            <span className="text-[11px] font-bold tabular-nums">
              {pendingCount}
            </span>
          )}
        </button>

        {isAdmin ? (
          <div className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-200 bg-red-50 text-[#dc2626] text-xs font-bold uppercase tracking-wide whitespace-nowrap shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Administrador</span>
          </div>
        ) : (
          <div className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0">
            <UserIcon className="w-3.5 h-3.5 text-[#0a2958]" />
            <span>{currentUser.rol || 'Operador'}</span>
          </div>
        )}

        <div className="flex items-center gap-2.5 pl-2 border-l border-slate-200">
          <div className="w-9 h-9 rounded-full bg-[#0a2958] text-white flex items-center justify-center text-xs font-bold shrink-0">
            {initials}
          </div>
          <div className="hidden sm:block text-left leading-tight max-w-[140px]">
            <p className="text-xs font-bold text-slate-900 truncate">
              {currentUser.nombre || currentUser.username}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {currentUser.area || currentUser.username}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="hidden sm:inline-flex p-2 text-slate-400 hover:text-[#dc2626] hover:bg-red-50 rounded-xl transition cursor-pointer"
            title="Cerrar sesión"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
