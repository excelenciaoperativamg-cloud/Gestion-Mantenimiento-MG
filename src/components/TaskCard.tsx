import React from 'react';
import {
  Wrench,
  Calendar,
  Clock,
  MapPin,
  User,
  Cloud,
  CloudOff,
  Camera,
  ChevronRight,
  AlertCircle
} from 'lucide-react';
import { MaintenanceTask } from '../types';

interface TaskCardProps {
  task: MaintenanceTask;
  onClick: () => void;
  onQuickStatusChange?: (task: MaintenanceTask, status: string) => void;
}

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  onClick,
  onQuickStatusChange
}) => {
  const getPriorityBadgeClass = (priority: string) => {
    switch (priority) {
      case 'Crítica':
        return 'bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30';
      case 'Alta':
        return 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30';
      case 'Media':
        return 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30';
      default:
        return 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30';
    }
  };

  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'Completada':
        return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';
      case 'En Ejecución':
        return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30';
      case 'Pendiente':
        return 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30';
      case 'En Pausa':
        return 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30';
      default:
        return 'bg-slate-500/15 text-slate-700 dark:text-slate-400 border-slate-500/30';
    }
  };

  return (
    <div
      onClick={onClick}
      className="group relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-500/60 dark:hover:border-sky-500/60 rounded-2xl p-4 sm:p-5 shadow-xs hover:shadow-md transition cursor-pointer flex flex-col justify-between"
    >
      <div>
        {/* Top Header: ID, Badges, and Cloud Status */}
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 px-2 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800">
              {task.id}
            </span>
            <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold border ${getStatusBadgeClass(task.estado)}`}>
              {task.estado}
            </span>
            <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold border ${getPriorityBadgeClass(task.prioridad)}`}>
              {task.prioridad}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {task.syncStatus === 'synced' ? (
              <span className="text-emerald-600 dark:text-emerald-400 p-1" title="Sincronizado en Google Sheets">
                <Cloud className="w-4 h-4" />
              </span>
            ) : task.syncStatus === 'sync_error' ? (
              <span className="text-red-500 p-1" title={`Error de sincronización: ${task.syncError || ''}`}>
                <AlertCircle className="w-4 h-4" />
              </span>
            ) : (
              <span className="text-amber-500 dark:text-amber-400 p-1 animate-pulse" title="Pendiente de subida a Google Sheets">
                <CloudOff className="w-4 h-4" />
              </span>
            )}
          </div>
        </div>

        {/* Equipment & Type */}
        <div className="mb-2">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1 mb-0.5">
            <Wrench className="w-3 h-3 text-sky-500" />
            <span>{task.mantenimiento} • {task.tiposMantenimiento}</span>
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition">
            {task.equipo}
          </h3>
        </div>

        {/* Description Snippet */}
        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mb-3 leading-relaxed">
          {task.descripcion || 'Sin descripción'}
        </p>

        {/* Photo thumbnail indicator if present */}
        {(task.foto || task.evidenciaFotografica) && (
          <div className="flex items-center gap-2 mb-3">
            {task.foto && (
              <div className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                <img src={task.foto} alt="Inicial" className="w-full h-full object-cover" />
                <span className="absolute bottom-0 inset-x-0 bg-slate-900/60 text-[8px] text-white text-center font-bold">
                  Inicial
                </span>
              </div>
            )}
            {task.evidenciaFotografica && (
              <div className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                <img src={task.evidenciaFotografica} alt="Evidencia" className="w-full h-full object-cover" />
                <span className="absolute bottom-0 inset-x-0 bg-emerald-900/80 text-[8px] text-emerald-200 text-center font-bold">
                  Final
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Info: Area, Technician, Date */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 truncate max-w-[140px]" title={task.areaSolicitud}>
            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
            {task.areaSolicitud || task.sedeCrea}
          </span>
          <span className="flex items-center gap-1 truncate max-w-[120px]" title={task.tecnico}>
            <User className="w-3 h-3 text-slate-400 shrink-0" />
            {task.tecnico || 'Sin asignar'}
          </span>
        </div>

        <div className="flex items-center gap-1 text-slate-400 font-mono">
          <Calendar className="w-3 h-3" />
          <span>{task.fechaProgramada || task.fechaSolicitud?.slice(0, 10)}</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition" />
        </div>
      </div>
    </div>
  );
};
