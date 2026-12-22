import React from 'react';
import { Wrench, PackageMinus, ShieldCheck, LogOut, X } from 'lucide-react';
import { AppModuleId, UserCredential } from '../types';

interface SidebarProps {
  activeModule: AppModuleId;
  onSelectModule: (module: AppModuleId) => void;
  currentUser: UserCredential;
  isAdmin: boolean;
  canAccessTareas: boolean;
  canAccessSalidas: boolean;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  pendingTasksCount?: number;
  pendingSalidasCount?: number;
}

interface ModuleItem {
  id: AppModuleId;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  pendingCount?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeModule,
  onSelectModule,
  currentUser,
  isAdmin,
  canAccessTareas,
  canAccessSalidas,
  onLogout,
  mobileOpen,
  onCloseMobile,
  pendingTasksCount = 0,
  pendingSalidasCount = 0
}) => {
  const modules: ModuleItem[] = [];

  if (isAdmin || canAccessTareas) {
    modules.push({
      id: 'tareas',
      title: 'Tareas Mtto',
      subtitle: 'Solicitudes y ejecución',
      icon: Wrench,
      pendingCount: pendingTasksCount
    });
  }

  if (isAdmin || canAccessSalidas) {
    modules.push({
      id: 'salidas',
      title: 'Salidas Mtto',
      subtitle: 'Artículos y centro de costos',
      icon: PackageMinus,
      pendingCount: pendingSalidasCount
    });
  }

  const adminModules: ModuleItem[] = isAdmin
    ? [
        {
          id: 'permisos',
          title: 'Permisos',
          subtitle: 'Acceso por usuario',
          icon: ShieldCheck
        }
      ]
    : [];

  const handleSelect = (id: AppModuleId) => {
    onSelectModule(id);
    onCloseMobile();
  };

  const renderModuleButton = (mod: ModuleItem) => {
    const Icon = mod.icon;
    const isActive = activeModule === mod.id;

    return (
      <button
        key={mod.id}
        type="button"
        onClick={() => handleSelect(mod.id)}
        className={`w-full text-left px-3 py-3 rounded-xl transition flex items-center justify-between gap-2.5 cursor-pointer ${
          isActive
            ? 'bg-[#dc2626] text-white shadow-sm'
            : 'bg-white/5 text-slate-100 hover:bg-white/10 border border-white/10'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={`w-4 h-4 shrink-0 ${
              isActive ? 'text-white' : 'text-sky-200'
            }`}
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight truncate">
              {mod.title}
            </p>
            <p
              className={`text-[11px] mt-0.5 truncate ${
                isActive ? 'text-red-100' : 'text-slate-300'
              }`}
            >
              {mod.subtitle}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {mod.pendingCount && mod.pendingCount > 0 ? (
            <span
              className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-md ${
                isActive
                  ? 'bg-white text-[#dc2626]'
                  : 'bg-amber-400 text-slate-900'
              }`}
            >
              {mod.pendingCount}
            </span>
          ) : (
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                isActive
                  ? 'bg-white/20 text-white'
                  : 'bg-white/10 text-slate-200'
              }`}
            >
              Activo
            </span>
          )}
        </div>
      </button>
    );
  };

  const sidebarContent = (
    <div className="h-full w-64 bg-[#0a2958] text-white flex flex-col shrink-0">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="bg-white rounded-lg px-1.5 py-1 flex items-center justify-center shrink-0 shadow-xs">
            <img
              src="/assets/aistudio/logo_mg_1d01fa65.png"
              alt="MG Consultores S.A.S"
              className="h-7 w-auto object-contain"
            />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-extrabold tracking-tight leading-none truncate">
              SISTEMA MTTO
            </p>
            <p className="text-[11px] text-slate-300 mt-1 truncate">
              Gestión de Mantenimiento
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          aria-label="Cerrar menú"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        <div>
          <div className="px-2 mb-3 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              Módulos Activos
            </span>
            <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200 border border-emerald-400/25">
              Operativos
            </span>
          </div>

          <nav className="space-y-2">{modules.map(renderModuleButton)}</nav>
        </div>

        {adminModules.length > 0 && (
          <div>
            <div className="px-2 mb-3 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                Administración
              </span>
              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-md bg-white/10 text-slate-200">
                Admin
              </span>
            </div>

            <nav className="space-y-2">{adminModules.map(renderModuleButton)}</nav>
          </div>
        )}
      </div>

      {/* Footer Session Info & Logout */}
      <div className="p-3 border-t border-white/10 shrink-0 space-y-2">
        <div className="px-3 py-2 rounded-xl bg-white/5 border border-white/10">
          <p className="text-xs font-semibold text-white truncate">
            {currentUser.nombre || currentUser.username}
          </p>
          <p className="text-[11px] text-slate-300 truncate mt-0.5">
            Sede {currentUser.sede} • {currentUser.rol}
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-200 hover:text-white hover:bg-white/10 transition flex items-center justify-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Cerrar sesión</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block fixed inset-y-0 left-0 z-30 w-64">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
