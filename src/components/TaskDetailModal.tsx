import React, { useState } from 'react';
import {
  X,
  Edit3,
  Trash2,
  Calendar,
  Clock,
  MapPin,
  User,
  Wrench,
  CheckCircle2,
  Cloud,
  CloudOff,
  AlertTriangle,
  FileText,
  Tag,
  ArrowRight
} from 'lucide-react';
import { MaintenanceTask } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface TaskDetailModalProps {
  task: MaintenanceTask | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (task: MaintenanceTask) => void;
  onDelete: (id: string) => Promise<void>;
  onQuickStatusChange: (task: MaintenanceTask, newStatus: string) => Promise<void>;
}

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  task,
  isOpen,
  onClose,
  onEdit,
  onDelete,
  onQuickStatusChange
}) => {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  if (!isOpen || !task) return null;

  const handleDelete = async () => {
    setShowDeleteConfirm(false);
    await onDelete(task.id);
    onClose();
  };

  const handleStatusUpdate = async (status: string) => {
    setIsUpdating(true);
    try {
      await onQuickStatusChange(task, status);
    } finally {
      setIsUpdating(false);
    }
  };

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
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-150">
        <div className="w-full max-w-3xl my-6 bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[92vh]">
          
          {/* Header */}
          <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <span className="font-mono font-bold text-sm bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 px-3 py-1 rounded-xl border border-sky-300 dark:border-sky-800">
                {task.id}
              </span>
              <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${getStatusBadgeClass(task.estado)}`}>
                {task.estado}
              </span>
              <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${getPriorityBadgeClass(task.prioridad)}`}>
                {task.prioridad}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onEdit(task)}
                className="p-2 text-slate-600 dark:text-slate-300 hover:text-sky-600 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer"
                title="Editar tarea"
              >
                <Edit3 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl transition cursor-pointer"
                title="Eliminar tarea"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6 text-slate-800 dark:text-slate-200 text-sm">
            
            {/* Title & Equipment */}
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400 mb-1">
                <Wrench className="w-3.5 h-3.5" />
                <span>{task.mantenimiento} • {task.tiposMantenimiento}</span>
              </div>
              <h3 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                {task.equipo}
              </h3>
            </div>

            {/* Quick Status Action Bar */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Cambio rápido de estado:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {['Pendiente', 'En Ejecución', 'Completada', 'En Pausa'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={isUpdating || task.estado === st}
                    onClick={() => handleStatusUpdate(st)}
                    className={`px-3 py-1 rounded-xl text-xs font-medium transition cursor-pointer ${
                      task.estado === st
                        ? 'bg-sky-600 text-white shadow-xs font-bold'
                        : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-600 hover:border-sky-500'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Description */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                Descripción de la Actividad
              </h4>
              <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                {task.descripcion || 'Sin descripción ingresada.'}
              </p>
            </div>

            {/* Key Attributes Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Sede Crea</span>
                <span className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-sky-500" />
                  {task.sedeCrea || 'N/A'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Área de Creación</span>
                <span className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white">
                  {task.areaCreacion || 'N/A'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Área de Solicitud</span>
                <span className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white">
                  {task.areaSolicitud || 'N/A'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Quién Solicita</span>
                <span className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  {task.quienSolicita || 'N/A'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Técnico Asignado</span>
                <span className="font-semibold text-xs sm:text-sm text-sky-600 dark:text-sky-400 flex items-center gap-1">
                  <Wrench className="w-3.5 h-3.5" />
                  {task.tecnico || 'Sin asignar'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Etapa</span>
                <span className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white">
                  {task.etapa || 'Solicitud'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Fecha Solicitud</span>
                <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  {task.fechaSolicitud || 'N/A'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Fecha Programada</span>
                <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  {task.fechaProgramada || 'N/A'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Fecha Ejecución</span>
                <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  {task.fechaEjecucion || 'Pendiente'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Duración Actividad</span>
                <span className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white">
                  {task.duracionActividad || 'No especificada'}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">Sincronización</span>
                <span className="font-semibold text-xs flex items-center gap-1">
                  {task.syncStatus === 'synced' ? (
                    <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <Cloud className="w-3.5 h-3.5" /> Sincronizado en Sheets
                    </span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1">
                      <CloudOff className="w-3.5 h-3.5" /> Pendiente de subida
                    </span>
                  )}
                </span>
              </div>
            </div>

            {/* Photos Section: Initial Photo vs Photographic Evidence */}
            <div>
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-3">
                Registro Fotográfico
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Foto Inicial */}
                <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-2">
                    Foto Inicial (Antes)
                  </span>
                  {task.foto ? (
                    <img
                      src={task.foto}
                      alt="Foto inicial"
                      className="w-full h-48 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                    />
                  ) : (
                    <div className="h-48 rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs text-slate-400">
                      Sin foto inicial registrada
                    </div>
                  )}
                </div>

                {/* Evidencia Fotográfica */}
                <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-2">
                    Evidencia Fotográfica (Después / Finalización)
                  </span>
                  {task.evidenciaFotografica ? (
                    <img
                      src={task.evidenciaFotografica}
                      alt="Evidencia fotográfica"
                      className="w-full h-48 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                    />
                  ) : (
                    <div className="h-48 rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs text-slate-400">
                      Sin evidencia final registrada
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Observation */}
            {task.observacion && (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                <h4 className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wider mb-1">
                  Observación Técnica
                </h4>
                <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {task.observacion}
                </p>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
            <span className="text-[11px] text-slate-400">
              Última actualización: {new Date(task.updatedAt || Date.now()).toLocaleString()}
            </span>
            <button
              onClick={onClose}
              className="px-5 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 rounded-xl text-xs sm:text-sm font-medium transition cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        title="Eliminar Registro de Tarea"
        message={`¿Está seguro de eliminar la tarea con ID "${task.id}" (${task.equipo})? Esta acción se sincronizará y no se puede deshacer.`}
        confirmLabel="Eliminar"
        isDestructive={true}
        onConfirm={handleDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </>
  );
};
