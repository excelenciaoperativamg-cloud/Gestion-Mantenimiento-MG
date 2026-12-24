import React, { useState, useEffect, useMemo } from 'react';
import {
  PackageMinus,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Search,
  Lock,
  CloudUpload,
  Users,
  X,
  RefreshCw,
  Calendar,
  Clock
} from 'lucide-react';
import {
  SalidaMtto,
  ArticuloItem,
  UserCredential,
  SALIDA_ESTADO_ACCIONES
} from '../types';
import {
  getSupervisoresList,
  addSupervisor,
  removeSupervisor,
  getArticulosCatalog,
  getCentrosCostosList,
  isUserAdmin
} from '../services/db';

interface SalidasMttoViewProps {
  salidas: SalidaMtto[];
  currentUser: UserCredential;
  isSyncing: boolean;
  isRefreshingCatalogs: boolean;
  catalogVersion: number;
  onSaveSalida: (salida: SalidaMtto) => Promise<void>;
  onUpdateSalidaEstado: (salida: SalidaMtto, newEstado: string) => Promise<void>;
  onDeleteSalida: (idSalidas: string) => Promise<void>;
  onRefreshCatalogs: () => void;
  onSyncDrive: () => void;
  onOpenSyncDrawer: () => void;
}

const WEEKDAY_NAMES_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado'
];

function getFixedNow(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

interface DeliveryDateResult {
  fechaEntrega: string; // YYYY-MM-DD
  weekdayLabel: string;
  displayLabel: string;
  isBefore8AM: boolean;
}

/**
 * Regla de entrega de salidas (habilitada todos los días):
 * - Solicitud antes de las 8:00 a.m. -> entrega al día siguiente (+1 día).
 * - Solicitud desde las 8:00 a.m. -> entrega a los dos días (+2 días).
 * - Si la fecha resultante cae domingo, se corre al lunes.
 */
function calculateSalidaDeliveryDate(date: Date): DeliveryDateResult {
  const isBefore8AM = date.getHours() < 8;
  const daysToAdd = isBefore8AM ? 1 : 2;
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  target.setDate(target.getDate() + daysToAdd);

  if (target.getDay() === 0) {
    target.setDate(target.getDate() + 1);
  }

  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  const fechaEntrega = `${y}-${m}-${d}`;
  const weekdayLabel = WEEKDAY_NAMES_ES[target.getDay()];

  return {
    fechaEntrega,
    weekdayLabel,
    displayLabel: `${weekdayLabel} ${fechaEntrega}`,
    isBefore8AM
  };
}

function formatFechaEntregaDisplay(fechaEntrega?: string): string {
  if (!fechaEntrega) return '—';
  const match = fechaEntrega.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return fechaEntrega;
  const d = new Date(
    parseInt(match[1], 10),
    parseInt(match[2], 10) - 1,
    parseInt(match[3], 10)
  );
  if (isNaN(d.getTime())) return fechaEntrega;
  return `${WEEKDAY_NAMES_ES[d.getDay()].slice(0, 3)} ${match[1]}-${match[2]}-${match[3]}`;
}

function generateSalidaId(): string {
  const now = new Date();
  const yr = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `SAL-${yr}${mm}${dd}-${rand}`;
}

export const SalidasMttoView: React.FC<SalidasMttoViewProps> = ({
  salidas,
  currentUser,
  isSyncing,
  isRefreshingCatalogs,
  catalogVersion,
  onSaveSalida,
  onUpdateSalidaEstado,
  onDeleteSalida,
  onRefreshCatalogs,
  onSyncDrive,
  onOpenSyncDrawer
}) => {
  // Reference catalogs
  const isAdmin = useMemo(() => isUserAdmin(currentUser), [currentUser]);
  const [supervisores, setSupervisores] = useState<string[]>([]);
  const [articulosCatalog, setArticulosCatalog] = useState<ArticuloItem[]>([]);
  const [centrosCostos, setCentrosCostos] = useState<string[]>([]);

  // Supervisor management UI
  const [showSupManager, setShowSupManager] = useState(false);
  const [newSupervisorName, setNewSupervisorName] = useState('');

  // Form state
  const [idSalidas, setIdSalidas] = useState<string>(() => generateSalidaId());
  const [fecha, setFecha] = useState<string>(() => getFixedNow());
  const [deliveryInfo, setDeliveryInfo] = useState<DeliveryDateResult>(() =>
    calculateSalidaDeliveryDate(new Date())
  );
  const [supervisor, setSupervisor] = useState<string>('');
  const [codigo, setCodigo] = useState<string>('');
  const [descripcion, setDescripcion] = useState<string>('');
  const [cantidad, setCantidad] = useState<string>('1');
  const [centroCostos, setCentroCostos] = useState<string>('');
  const [observacion, setObservacion] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Table filters
  const [searchQuery, setSearchQuery] = useState('');
  const [supervisorFilter, setSupervisorFilter] = useState('TODOS');
  const [estadoFilter, setEstadoFilter] = useState('TODOS');

  const loadCatalogs = async () => {
    const [supList, artCat, ccList] = await Promise.all([
      getSupervisoresList(),
      getArticulosCatalog(),
      getCentrosCostosList()
    ]);
    setSupervisores(supList);
    setArticulosCatalog(artCat);
    setCentrosCostos(
      [...ccList].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true }))
    );
    setSupervisor((prev) => (prev && supList.includes(prev) ? prev : supList[0] || ''));
  };

  useEffect(() => {
    loadCatalogs();
  }, [salidas.length, isSyncing, catalogVersion]);

  const handleCodigoChange = (newCodigo: string) => {
    setCodigo(newCodigo);
    const clean = newCodigo.trim().toLowerCase();
    if (!clean) {
      setDescripcion('');
      return;
    }
    const matched = articulosCatalog.find(
      (a) => a.codigo.trim().toLowerCase() === clean
    );
    if (matched) {
      setDescripcion(matched.descripcion);
    }
  };

  const isDescripcionAutoFilled = useMemo(() => {
    const clean = codigo.trim().toLowerCase();
    if (!clean) return false;
    return articulosCatalog.some((a) => a.codigo.trim().toLowerCase() === clean);
  }, [codigo, articulosCatalog]);

  const resetForm = () => {
    const now = new Date();
    setIdSalidas(generateSalidaId());
    setFecha(getFixedNow());
    setDeliveryInfo(calculateSalidaDeliveryDate(now));
    setSupervisor(supervisores[0] || '');
    setCodigo('');
    setDescripcion('');
    setCantidad('1');
    setCentroCostos('');
    setObservacion('');
    setErrorMsg(null);
  };

  const handleAddSupervisor = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSupervisorName.trim();
    if (!trimmed) return;
    const updated = await addSupervisor(trimmed);
    setSupervisores(updated);
    setSupervisor(trimmed);
    setNewSupervisorName('');
  };

  const handleRemoveSupervisor = async (name: string) => {
    const updated = await removeSupervisor(name);
    setSupervisores(updated);
    if (supervisor === name) {
      setSupervisor(updated[0] || '');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!supervisor.trim()) {
      setErrorMsg('Selecciona un supervisor.');
      return;
    }
    if (!codigo.trim() && !descripcion.trim()) {
      setErrorMsg('Selecciona un código de artículo.');
      return;
    }
    if (!descripcion.trim()) {
      setErrorMsg('Ingresa o selecciona una descripción válida.');
      return;
    }
    const qty = parseFloat(cantidad.replace(',', '.'));
    if (isNaN(qty) || qty <= 0) {
      setErrorMsg('Ingresa una cantidad válida mayor a 0.');
      return;
    }
    if (!centroCostos.trim()) {
      setErrorMsg('Selecciona o ingresa el centro de costos.');
      return;
    }

    setIsSubmitting(true);
    try {
      const now = new Date();
      const computedDelivery = calculateSalidaDeliveryDate(now);
      const nuevaSalida: SalidaMtto = {
        idSalidas: idSalidas.trim(),
        fecha, // Fija
        fechaEntrega: computedDelivery.fechaEntrega,
        supervisor: supervisor.trim(),
        codigo: codigo.trim(),
        descripcion: descripcion.trim(),
        cantidad: qty,
        centroCostos: centroCostos.trim(),
        observacion: observacion.trim(),
        estado: 'En proceso',
        sede: currentUser.sede || 'MG',
        usuarioCrea: currentUser.username,
        syncStatus: 'pending_sync',
        updatedAt: now.toISOString()
      };

      await onSaveSalida(nuevaSalida);
      setSuccessMsg(
        `Salida registrada en estado "En proceso". Entrega programada: ${computedDelivery.displayLabel}.`
      );
      resetForm();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al guardar la salida.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredSalidas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return salidas.filter((s) => {
      if (supervisorFilter !== 'TODOS' && s.supervisor !== supervisorFilter) {
        return false;
      }
      const currentEstado = s.estado || 'En proceso';
      if (estadoFilter !== 'TODOS' && currentEstado !== estadoFilter) {
        return false;
      }
      if (!q) return true;
      return [
        s.codigo,
        s.supervisor,
        s.descripcion,
        s.centroCostos,
        s.observacion,
        s.fecha,
        s.fechaEntrega,
        currentEstado
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [salidas, searchQuery, supervisorFilter, estadoFilter]);

  const stats = useMemo(() => {
    const todayPrefix = getFixedNow().slice(0, 10);
    const hoy = salidas.filter((s) => (s.fecha || '').startsWith(todayPrefix)).length;
    const enProceso = salidas.filter(
      (s) => (s.estado || 'En proceso').trim().toLowerCase() === 'en proceso'
    ).length;
    const pendientes = salidas.filter((s) => s.syncStatus !== 'synced').length;
    return { hoy, enProceso, pendientes };
  }, [salidas]);

  return (
    <div className="space-y-6">
      {/* Dark Navy Hero Banner */}
      <div className="rounded-2xl bg-[#0a2958] text-white px-6 py-6 sm:px-8 sm:py-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Salidas Mtto
          </h1>
          <p className="text-sm text-slate-200 mt-1">
            Registro de solicitud de salidas diarias de artículos Mtto
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onSyncDrive}
            disabled={isSyncing}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isSyncing ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <CloudUpload className="w-4 h-4" />
            )}
            <span>
              {isSyncing
                ? 'Sincronizando...'
                : stats.pendientes > 0
                ? `Sincronizar con Drive (${stats.pendientes})`
                : 'Sincronizar con Drive'}
            </span>
          </button>
          <button
            type="button"
            onClick={onRefreshCatalogs}
            disabled={isRefreshingCatalogs || isSyncing}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshingCatalogs || isSyncing ? 'animate-spin' : ''}`} />
            <span>{isRefreshingCatalogs || isSyncing ? 'Actualizando...' : 'Actualizar catálogos'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Registradas Hoy</p>
            <p className="text-2xl font-extrabold text-[#0a2958] tabular-nums mt-1">
              {stats.hoy}
            </p>
          </div>
          <Calendar className="w-5 h-5 text-[#0a2958]/70" />
        </div>
        <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">En proceso</p>
            <p
              className={`text-2xl font-extrabold tabular-nums mt-1 ${
                stats.enProceso > 0 ? 'text-amber-600' : 'text-slate-400'
              }`}
            >
              {stats.enProceso}
            </p>
          </div>
          <Clock
            className={`w-5 h-5 ${stats.enProceso > 0 ? 'text-amber-500' : 'text-slate-300'}`}
          />
        </div>
        <button
          type="button"
          onClick={onOpenSyncDrawer}
          className="text-left p-4 rounded-xl bg-white border border-slate-200 hover:border-amber-400 flex items-center justify-between transition cursor-pointer"
          title="Abrir sincronización con Google Drive / Sheets"
        >
          <div>
            <p className="text-xs font-medium text-slate-500">Por Subir a Sheets</p>
            <p
              className={`text-2xl font-extrabold tabular-nums mt-1 ${
                stats.pendientes > 0 ? 'text-amber-600' : 'text-slate-400'
              }`}
            >
              {stats.pendientes}
            </p>
          </div>
          <CloudUpload
            className={`w-5 h-5 ${stats.pendientes > 0 ? 'text-amber-500' : 'text-slate-300'}`}
          />
        </button>
      </div>

      {/* Form Card */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#0a2958] text-white">
              <PackageMinus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Registrar Nueva Salida
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowSupManager((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0a2958] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Gestionar Supervisores</span>
          </button>
        </div>

        {/* Supervisor Manager Drawer/Panel */}
        {showSupManager && (
          <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Supervisores ({supervisores.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowSupManager(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddSupervisor} className="flex gap-2">
              <input
                type="text"
                value={newSupervisorName}
                onChange={(e) => setNewSupervisorName(e.target.value)}
                placeholder="Nombre del nuevo supervisor..."
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0a2958] hover:bg-[#082146] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Agregar</span>
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {supervisores.map((sup) => (
                <div
                  key={sup}
                  className="inline-flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-800"
                >
                  <span>{sup}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSupervisor(sup)}
                    className="p-0.5 text-slate-400 hover:text-[#dc2626] rounded cursor-pointer"
                    title={`Eliminar a ${sup}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {supervisores.length === 0 && (
                <p className="text-xs text-slate-500">
                  No hay supervisores registrados. Agrega uno arriba.
                </p>
              )}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Row 1: Fecha (Fija), Fecha Entrega (Calculada según regla 8 a.m.), Supervisor */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <span>Fecha</span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
                  <Lock className="w-3 h-3" /> Fija
                </span>
              </label>
              <input
                type="text"
                value={fecha}
                readOnly
                disabled
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-sm font-mono text-slate-700 tabular-nums cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#0a2958]" />
                <span>Fecha Entrega</span>
              </label>
              <input
                type="text"
                value={deliveryInfo.displayLabel}
                readOnly
                disabled
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#0a2958]/20 bg-[#0a2958]/5 text-sm font-semibold text-[#0a2958] tabular-nums cursor-not-allowed"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Antes de las 8:00 a.m.: día siguiente. Desde las 8:00 a.m.: 2 días (sin domingo).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Supervisor *
              </label>
              <select
                value={supervisor}
                onChange={(e) => setSupervisor(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
              >
                <option value="" disabled>
                  Selecciona un supervisor...
                </option>
                {supervisores.map((sup) => (
                  <option key={sup} value={sup}>
                    {sup}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: Código (Artículos), Descripción (automática según Código), Cantidad, Centro Costos */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Código *
              </label>
              <input
                list="articulos-codigos-list"
                type="text"
                value={codigo}
                onChange={(e) => handleCodigoChange(e.target.value)}
                placeholder={
                  articulosCatalog.length > 0
                    ? 'Buscar código...'
                    : 'Escribe o sincroniza códigos...'
                }
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
              />
              <datalist id="articulos-codigos-list">
                {articulosCatalog.map((art) => (
                  <option key={art.codigo} value={art.codigo}>
                    {art.descripcion}
                  </option>
                ))}
              </datalist>
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Descripción *
              </label>
              <input
                type="text"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                readOnly={isDescripcionAutoFilled}
                placeholder="Se completa según el código..."
                required
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958] ${
                  isDescripcionAutoFilled
                    ? 'border-slate-200 bg-slate-50 text-slate-700'
                    : 'border-slate-300 bg-white'
                }`}
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Cantidad *
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono font-semibold text-slate-900 tabular-nums focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Centro Costos *
              </label>
              <input
                list="centros-costos-sheet-list"
                type="text"
                value={centroCostos}
                onChange={(e) => setCentroCostos(e.target.value)}
                placeholder={
                  centrosCostos.length > 0
                    ? 'Buscar centro...'
                    : 'Escribe o sincroniza...'
                }
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
              />
              <datalist id="centros-costos-sheet-list">
                {centrosCostos.map((cc) => (
                  <option key={cc} value={cc} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Row 3: Observación */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Observación
            </label>
            <textarea
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
              rows={2}
              placeholder="Detalle adicional de la entrega o equipo destino..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
            />
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-xl bg-[#0a2958] hover:bg-[#082146] text-white text-xs sm:text-sm font-bold transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'Guardando...' : 'Guardar Salida'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* History Table Card */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por código, supervisor, artículo, centro de costos u observación..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
            />
          </div>
          <select
            value={supervisorFilter}
            onChange={(e) => setSupervisorFilter(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
          >
            <option value="TODOS">Todos los supervisores</option>
            {supervisores.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={estadoFilter}
            onChange={(e) => setEstadoFilter(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
          >
            <option value="TODOS">Todos los estados</option>
            <option value="En proceso">En proceso</option>
            <option value="Entregado">Entregado</option>
            <option value="Devolución">Devolución</option>
            <option value="Cancelado">Cancelado</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Fecha</th>
                <th className="py-3 px-4">Fecha Entrega</th>
                <th className="py-3 px-4">Supervisor</th>
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Descripción</th>
                <th className="py-3 px-4 text-right">Cantidad</th>
                <th className="py-3 px-4">Centro Costos</th>
                <th className="py-3 px-4">Observación</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredSalidas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 px-4 text-center text-slate-500">
                    <PackageMinus className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">
                      No hay salidas registradas
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Diligencia el formulario superior para registrar la primera salida de mantenimiento.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredSalidas.map((s) => {
                  const currentEstado = s.estado || 'En proceso';
                  const estadoSelectStyle =
                    currentEstado === 'Entregado'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : currentEstado === 'Devolución'
                      ? 'bg-red-50 text-red-800 border-red-200'
                      : currentEstado === 'Cancelado'
                      ? 'bg-slate-100 text-slate-600 border-slate-300'
                      : 'bg-amber-50 text-amber-800 border-amber-200';
                  const isKnownAction = SALIDA_ESTADO_ACCIONES.includes(
                    currentEstado as (typeof SALIDA_ESTADO_ACCIONES)[number]
                  );

                  return (
                    <tr key={s.idSalidas} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <span>{s.fecha}</span>
                          {s.syncStatus === 'pending_sync' && (
                            <span title="Pendiente por subir a Google Sheets">
                              <CloudUpload className="w-3.5 h-3.5 text-amber-500" />
                            </span>
                          )}
                          {s.syncStatus === 'sync_error' && (
                            <span title={s.syncError || 'Error de sincronización'}>
                              <AlertCircle className="w-3.5 h-3.5 text-red-500" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-[#0a2958] tabular-nums whitespace-nowrap">
                        {formatFechaEntregaDisplay(s.fechaEntrega)}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {s.supervisor}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs font-bold text-[#0a2958] whitespace-nowrap">
                        {s.codigo || '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-800 max-w-[260px] truncate" title={s.descripcion}>
                        {s.descripcion}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {s.cantidad}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {s.centroCostos}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 max-w-[200px] truncate" title={s.observacion}>
                        {s.observacion || '—'}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {isAdmin ? (
                          <select
                            aria-label={`Estado de salida ${s.codigo || s.descripcion}`}
                            value={currentEstado}
                            onChange={(e) => onUpdateSalidaEstado(s, e.target.value)}
                            className={`text-xs font-semibold px-2.5 py-1 rounded-lg border focus:outline-hidden focus:ring-2 focus:ring-[#0a2958] cursor-pointer transition ${estadoSelectStyle}`}
                          >
                            {!isKnownAction && (
                              <option value={currentEstado} disabled>
                                {currentEstado}
                              </option>
                            )}
                            {SALIDA_ESTADO_ACCIONES.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-lg border ${estadoSelectStyle}`}
                            title="Solo el administrador puede cambiar el estado"
                          >
                            {currentEstado}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {currentEstado.trim().toLowerCase() === 'entregado' ? (
                          <span
                            className="inline-flex items-center justify-center p-1.5 text-slate-300"
                            title="No se puede eliminar una salida ya entregada"
                          >
                            <Lock className="w-4 h-4" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onDeleteSalida(s.idSalidas)}
                            className="p-1.5 text-slate-400 hover:text-[#dc2626] hover:bg-red-50 rounded-lg transition cursor-pointer"
                            title="Eliminar salida local"
                          >
                            <Trash2 className="w-4 h-4" />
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
