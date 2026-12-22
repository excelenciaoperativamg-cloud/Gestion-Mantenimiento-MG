import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  Camera,
  Calendar,
  Clock,
  MapPin,
  User,
  Wrench,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Layers,
  FileText,
  Lock,
  Search
} from 'lucide-react';
import {
  MaintenanceTask,
  UserCredential,
  DEFAULT_SEDES,
  DEFAULT_PROCESOS,
  DEFAULT_PASSWORD_AREAS,
  DEFAULT_ETAPAS,
  DEFAULT_MANTENIMIENTOS,
  DEFAULT_TIPOS_MTTO,
  DEFAULT_PRIORIDADES,
  DEFAULT_ESTADOS,
  DEFAULT_EQUIPOS_MT,
  DEFAULT_EQUIPOS_DIAS
} from '../types';
import {
  getProcessesList,
  getAreasFromPasswordSheet,
  getEquiposMtBySede,
  getEquiposDiasMap,
  getTecnicoForEquipo
} from '../services/db';

interface TaskFormModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  onSave: (task: MaintenanceTask) => Promise<void>;
  editingTask?: MaintenanceTask | null;
  currentUser: UserCredential;
  embedded?: boolean;
  onCancelEdit?: () => void;
  tasks?: MaintenanceTask[];
  onSelectTaskForEdit?: (task: MaintenanceTask) => void;
  selectedSedeFilter?: string;
}

// Compress image to a sensible size (max 800px width/height, 0.75 quality) so offline IndexedDB and Sheets sync fast
async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_DIM = 900;
        let width = img.width;
        let height = img.height;

        if (width > height && width > MAX_DIM) {
          height = Math.round((height * MAX_DIM) / width);
          width = MAX_DIM;
        } else if (height > MAX_DIM) {
          width = Math.round((width * MAX_DIM) / height);
          height = MAX_DIM;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.75));
      };
      img.onerror = reject;
      img.src = e.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getNowDateTimeLocal(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
}

function getTodayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysToDate(baseDateStr: string, days: number): string {
  const dateOnly = (baseDateStr || getTodayDate()).slice(0, 10);
  const parts = dateOnly.split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const target = new Date(y, m, d + days);
    const targetY = target.getFullYear();
    const targetM = String(target.getMonth() + 1).padStart(2, '0');
    const targetD = String(target.getDate()).padStart(2, '0');
    return `${targetY}-${targetM}-${targetD}`;
  }
  const now = new Date();
  now.setDate(now.getDate() + days);
  return now.toISOString().slice(0, 10);
}

function generateTaskId(): string {
  const d = new Date();
  const yr = d.getFullYear();
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `MTTO-${yr}-${randomSuffix}`;
}

// Map the logged-in user to their corresponding process from the PROCESOS sheet
function findMatchingProcess(processes: string[], user: UserCredential): string {
  if (!processes || processes.length === 0) return user.area || 'Mantenimiento';
  const userArea = (user.area || '').trim().toLowerCase();
  const username = (user.username || '').trim().toLowerCase();

  // 1. Direct match with user.area
  const matchArea = processes.find((p) => p.trim().toLowerCase() === userArea);
  if (matchArea) return matchArea;

  // 2. Direct match with username
  const matchUser = processes.find((p) => p.trim().toLowerCase() === username);
  if (matchUser) return matchUser;

  // 3. Known mappings for plant roles & users
  if (username === 'gh' || userArea.includes('humana')) {
    const gh = processes.find((p) => p.toLowerCase().includes('humana') || p.toLowerCase().includes('gh'));
    if (gh) return gh;
  }
  if (username === 'mtto' || userArea.includes('mtto') || userArea.includes('mantenimiento')) {
    const mtto = processes.find((p) => p.toLowerCase().includes('mtto') || p.toLowerCase().includes('mantenimiento'));
    if (mtto) return mtto;
  }
  if (username === 'ti' || userArea.includes('ti')) {
    const ti = processes.find((p) => p.toLowerCase() === 'ti' || p.toLowerCase().includes('sistemas') || p.toLowerCase().includes('tecnolog'));
    if (ti) return ti;
  }
  if (username === 'sst' || userArea.includes('sst')) {
    const sst = processes.find((p) => p.toLowerCase() === 'sst' || p.toLowerCase().includes('seguridad y salud'));
    if (sst) return sst;
  }
  if (username === 'inp' || userArea.includes('inp')) {
    const inp = processes.find((p) => p.toLowerCase() === 'inp');
    if (inp) return inp;
  }
  if (username === 'mirfe' || userArea.includes('mirfe')) {
    const mirfe = processes.find((p) => p.toLowerCase() === 'mirfe');
    if (mirfe) return mirfe;
  }
  if (username === 'mipe' || userArea.includes('mipe')) {
    const mipe = processes.find((p) => p.toLowerCase() === 'mipe');
    if (mipe) return mipe;
  }

  // 4. Substring match
  const matchSub = processes.find((p) => {
    const pl = p.trim().toLowerCase();
    return (userArea && (pl.includes(userArea) || userArea.includes(pl))) ||
           (username && (pl.includes(username) || username.includes(pl)));
  });
  if (matchSub) return matchSub;

  return user.area || processes[0];
}

export const TaskFormModal: React.FC<TaskFormModalProps> = ({
  isOpen = false,
  onClose,
  onSave,
  editingTask,
  currentUser,
  embedded = false,
  onCancelEdit,
  tasks = [],
  onSelectTaskForEdit,
  selectedSedeFilter
}) => {
  const [activeTab, setActiveTab] = useState<'general' | 'equipo' | 'ejecucion'>('general');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [adminSearchQuery, setAdminSearchQuery] = useState('');
  const stayOnEjecucionRef = useRef(false);

  // Check if current user is admin (admin has full access to tab 3 Ejecución y Cierre and whole form)
  const isAdmin =
    (currentUser.username || '').trim().toLowerCase() === 'admin' ||
    (currentUser.rol || '').trim().toLowerCase() === 'administrador' ||
    (currentUser.rol || '').trim().toLowerCase() === 'admin';

  // Processes from PROCESOS sheet (NOMBRE PROCESO)
  const [processesList, setProcessesList] = useState<string[]>(DEFAULT_PROCESOS);
  // Areas from PASSWORD sheet (field Area)
  const [passwordAreasList, setPasswordAreasList] = useState<string[]>(DEFAULT_PASSWORD_AREAS);

  // Initial official equipment list by logged-in sede (instant, no async delay)
  const initialEquipos = useMemo(() => {
    const target = (currentUser.sede || 'MG').trim().toUpperCase();
    const list = DEFAULT_EQUIPOS_MT.filter((e) => e.sede.toUpperCase() === target).map((e) => e.equipo);
    return list.length > 0 ? list : ['TUTORAJE'];
  }, [currentUser.sede]);

  // Equipos from MANTENIMIENTOS sheet (field EQUIPO_MT filtered by logged-in user's Sede)
  const [equiposList, setEquiposList] = useState<string[]>(initialEquipos);
  // Equipment days map from DIAS sheet
  const [equiposDiasMap, setEquiposDiasMap] = useState<Record<string, number>>(DEFAULT_EQUIPOS_DIAS);

  // Admin searchable records inside Tab 3 (scoped to selected sede or admin's sede)
  const adminSearchResults = useMemo(() => {
    if (!isAdmin) return [];
    const targetSede = (selectedSedeFilter || currentUser.sede || '').trim().toUpperCase();
    const scoped =
      targetSede && targetSede !== 'TODAS'
        ? tasks.filter((t) => (t.sedeCrea || '').trim().toUpperCase() === targetSede)
        : tasks;

    const q = adminSearchQuery.trim().toLowerCase();
    const filtered = q
      ? scoped.filter((t) =>
          [
            t.id,
            t.equipo,
            t.descripcion,
            t.quienSolicita,
            t.areaSolicitud,
            t.tecnico,
            t.estado,
            t.prioridad
          ]
            .filter(Boolean)
            .some((field) => field.toLowerCase().includes(q))
        )
      : scoped;

    // Show newest records first, capped at 25 for snappy rendering
    return [...filtered].reverse().slice(0, 25);
  }, [isAdmin, tasks, adminSearchQuery, selectedSedeFilter, currentUser.sede]);

  // Form Fields (all 20 requested fields)
  const [id, setId] = useState('');
  const [fechaSolicitud, setFechaSolicitud] = useState('');
  const [sedeCrea, setSedeCrea] = useState('');
  const [areaCreacion, setAreaCreacion] = useState('');
  const [areaSolicitud, setAreaSolicitud] = useState('');
  const [quienSolicita, setQuienSolicita] = useState('');
  const [etapa, setEtapa] = useState('Solicitud');
  const [tecnico, setTecnico] = useState('');
  const [equipo, setEquipo] = useState('');
  const [mantenimiento, setMantenimiento] = useState('Arreglar');
  const [tiposMantenimiento, setTiposMantenimiento] = useState('Correctivo');
  const [fechaProgramada, setFechaProgramada] = useState('');
  const [prioridad, setPrioridad] = useState('Media');
  const [descripcion, setDescripcion] = useState('');
  const [foto, setFoto] = useState<string>('');
  const [fechaEjecucion, setFechaEjecucion] = useState('');
  const [estado, setEstado] = useState('Pendiente');
  const [evidenciaFotografica, setEvidenciaFotografica] = useState<string>('');
  const [duracionActividad, setDuracionActividad] = useState('');
  const [observacion, setObservacion] = useState('');

  const getDaysFor = useCallback((eqName: string): number => {
    if (!eqName) return 15;
    const target = eqName.trim().toUpperCase();
    if (equiposDiasMap[target] !== undefined && !isNaN(equiposDiasMap[target])) {
      return Number(equiposDiasMap[target]);
    }
    for (const [key, val] of Object.entries(equiposDiasMap)) {
      if (key.trim().toUpperCase() === target && !isNaN(val)) return Number(val);
    }
    for (const [key, val] of Object.entries(equiposDiasMap)) {
      const k = key.trim().toUpperCase();
      if ((target.includes(k) || k.includes(target)) && !isNaN(val)) return Number(val);
    }
    return DEFAULT_EQUIPOS_DIAS[target] || 15;
  }, [equiposDiasMap]);

  const updateEquipoAndScheduledDate = useCallback(
    async (newEquipo: string, baseDate?: string) => {
      setEquipo(newEquipo);
      const days = getDaysFor(newEquipo);
      const dateToUse = baseDate || fechaSolicitud || getTodayDate();
      setFechaProgramada(addDaysToDate(dateToUse, days));

      // Asignar Técnico Asignado desde campo TECINO_R de la hoja MANTENIMIENTOS
      try {
        const tec = await getTecnicoForEquipo(currentUser.sede || 'MG', newEquipo);
        if (tec) {
          setTecnico(tec);
        }
      } catch (err) {
        console.warn('Error al obtener TECINO_R para equipo:', err);
      }
    },
    [getDaysFor, fechaSolicitud, currentUser.sede]
  );

  useEffect(() => {
    setEquiposList(initialEquipos);
    if (!editingTask) {
      const first = initialEquipos[0] || 'TUTORAJE';
      setEquipo((prev) => (prev && initialEquipos.includes(prev) ? prev : first));
      getTecnicoForEquipo(currentUser.sede || 'MG', first).then((tec) => {
        if (tec) setTecnico(tec);
      });
    }

    if (isOpen || embedded) {
      getProcessesList().then((list) => {
        if (list && list.length > 0) {
          setProcessesList(list);
        }
      });
      getAreasFromPasswordSheet().then((areas) => {
        if (areas && areas.length > 0) {
          setPasswordAreasList(areas);
        }
      });
      getEquiposMtBySede(currentUser.sede || 'MG').then((equipos) => {
        if (equipos && equipos.length > 0) {
          setEquiposList(equipos);
          if (!editingTask) {
            const chosen = equipos[0] || 'TUTORAJE';
            setEquipo((prev) => (prev && equipos.includes(prev) ? prev : chosen));
            getTecnicoForEquipo(currentUser.sede || 'MG', chosen).then((tec) => {
              if (tec) setTecnico(tec);
            });
          }
        }
      });
      getEquiposDiasMap().then((map) => {
        if (map && Object.keys(map).length > 0) {
          setEquiposDiasMap(map);
        }
      });
    }
  }, [isOpen, embedded, currentUser.sede, initialEquipos, editingTask]);

  const fileInputFotoRef = useRef<HTMLInputElement>(null);
  const fileInputEvidenciaRef = useRef<HTMLInputElement>(null);

  // Reset form fields for new task entry
  const resetForm = () => {
    setId(generateTaskId());
    const nowDateTime = getNowDateTimeLocal();
    setFechaSolicitud(nowDateTime);
    // 1. Vincular sede con el que se logueó
    setSedeCrea(currentUser.sede || DEFAULT_SEDES[0]);
    // 2. En área Creación concatenar sede y usuario de la persona que se logueó
    const userConcat = `${currentUser.sede || 'MG'} - ${currentUser.username || ''}`;
    setAreaCreacion(userConcat);
    // 3. En Área Solicitud mostrar listado del campo Area de la hoja PASSWORD
    setAreaSolicitud(passwordAreasList[0] || DEFAULT_PASSWORD_AREAS[0]);
    // 4. Quien solicita dejarlo en blanco para escribir libremente
    setQuienSolicita('');
    setEtapa('Solicitud');
    // 5. Equipo tomado de la lista de la hoja MANTENIMIENTOS
    const firstEq = initialEquipos[0] || 'TUTORAJE';
    setEquipo(firstEq);
    // Asignar técnico desde TECINO_R de MANTENIMIENTOS para ese equipo
    getTecnicoForEquipo(currentUser.sede || 'MG', firstEq).then((tec) => {
      if (tec) {
        setTecnico(tec);
      } else {
        setTecnico(currentUser.rol === 'Técnico' ? currentUser.nombre : '');
      }
    });
    // 6. Mantenimiento: Arreglar, cambiar, recoger y Otro
    setMantenimiento('Arreglar');
    setTiposMantenimiento('Correctivo');
    // 7. Fecha programada sumando los días de la hoja DIAS
    const days = getDaysFor(firstEq);
    setFechaProgramada(addDaysToDate(nowDateTime, days));
    setPrioridad('Media');
    setDescripcion('');
    setFoto('');
    setFechaEjecucion('');
    setEstado('Pendiente');
    setEvidenciaFotografica('');
    setDuracionActividad('');
    setObservacion('');
    setActiveTab('general');
    setFormError(null);
  };

  useEffect(() => {
    const userConcat = `${currentUser.sede || 'MG'} - ${currentUser.username || ''}`;
    if (editingTask) {
      setId(editingTask.id);
      setFechaSolicitud(editingTask.fechaSolicitud || getNowDateTimeLocal());
      setSedeCrea(editingTask.sedeCrea || currentUser.sede || DEFAULT_SEDES[0]);
      setAreaCreacion(editingTask.areaCreacion || userConcat);
      setAreaSolicitud(editingTask.areaSolicitud || passwordAreasList[0] || DEFAULT_PASSWORD_AREAS[0]);
      setQuienSolicita(editingTask.quienSolicita || '');
      setEtapa(editingTask.etapa || 'Solicitud');
      setTecnico(editingTask.tecnico || (currentUser.rol === 'Técnico' ? currentUser.nombre : ''));
      setEquipo(editingTask.equipo || initialEquipos[0] || 'TUTORAJE');
      setMantenimiento(editingTask.mantenimiento || 'Arreglar');
      setTiposMantenimiento(editingTask.tiposMantenimiento || 'Correctivo');
      setFechaProgramada(editingTask.fechaProgramada || getTodayDate());
      setPrioridad(editingTask.prioridad || 'Media');
      setDescripcion(editingTask.descripcion || '');
      setFoto(editingTask.foto || '');
      setFechaEjecucion(editingTask.fechaEjecucion || '');
      setEstado(editingTask.estado || 'Pendiente');
      setEvidenciaFotografica(editingTask.evidenciaFotografica || '');
      setDuracionActividad(editingTask.duracionActividad || '');
      setObservacion(editingTask.observacion || '');
      setActiveTab(stayOnEjecucionRef.current ? 'ejecucion' : 'general');
      stayOnEjecucionRef.current = false;
      setFormError(null);
    } else {
      resetForm();
    }
  }, [editingTask, isOpen, embedded, currentUser, passwordAreasList, initialEquipos]);

  // Guard: point 3 Ejecución y Cierre is only accessible to admin
  useEffect(() => {
    if (!isAdmin && activeTab === 'ejecucion') {
      setActiveTab('general');
    }
  }, [isAdmin, activeTab]);

  if (!embedded && !isOpen) return null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>, isEvidencia: boolean) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const compressed = await compressImageFile(file);
      if (isEvidencia) {
        setEvidenciaFotografica(compressed);
      } else {
        setFoto(compressed);
      }
    } catch (err: any) {
      console.error('Error procesando imagen:', err);
      setFormError('Error al cargar la imagen. Intente de nuevo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!id.trim()) {
      setFormError('El campo ID es obligatorio.');
      return;
    }
    if (!equipo.trim()) {
      setFormError('El campo Equipo es obligatorio.');
      setActiveTab('equipo');
      return;
    }
    if (!descripcion.trim()) {
      setFormError('Por favor agregue una descripción de la tarea.');
      setActiveTab('equipo');
      return;
    }

    setIsSubmitting(true);
    try {
      const taskData: MaintenanceTask = {
        id: id.trim(),
        fechaSolicitud,
        sedeCrea,
        areaCreacion,
        areaSolicitud,
        quienSolicita,
        etapa,
        tecnico: tecnico.trim(),
        equipo: equipo.trim(),
        mantenimiento,
        tiposMantenimiento,
        fechaProgramada,
        prioridad,
        descripcion: descripcion.trim(),
        foto,
        fechaEjecucion,
        estado,
        evidenciaFotografica,
        duracionActividad: duracionActividad.trim(),
        observacion: observacion.trim(),
        syncStatus: 'pending_sync', // marked for instant sync or offline queue
        updatedAt: new Date().toISOString(),
        sheetRowIndex: editingTask?.sheetRowIndex
      };

      await onSave(taskData);
      if (embedded) {
        resetForm();
      } else if (onClose) {
        onClose();
      }
    } catch (err: any) {
      setFormError(err.message || 'Error guardando la tarea.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formCard = (
    <div className={`w-full ${embedded ? 'max-w-4xl mx-auto rounded-3xl shadow-xs border border-slate-200 dark:border-slate-800' : 'max-w-3xl my-6 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh]'} bg-white dark:bg-slate-900 overflow-hidden flex flex-col`}>
      {/* Header */}
      <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-sky-600 text-white rounded-xl shadow-xs">
            <Wrench className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {editingTask ? `Editar Tarea: ${editingTask.id}` : 'Diligenciar Nueva Tarea de Mantenimiento'}
            </h2>
          </div>
        </div>
        {embedded ? (
          editingTask && (
            <button
              type="button"
              onClick={onCancelEdit || resetForm}
              className="px-3 py-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
            >
              Cancelar edición
            </button>
          )
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 px-6 bg-slate-100/50 dark:bg-slate-800/40 shrink-0 text-xs sm:text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`py-3 px-4 border-b-2 font-medium transition flex items-center gap-2 cursor-pointer ${
              activeTab === 'general'
                ? 'border-sky-600 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <MapPin className="w-4 h-4" />
            <span>1. Solicitud y Ubicación</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('equipo')}
            className={`py-3 px-4 border-b-2 font-medium transition flex items-center gap-2 cursor-pointer ${
              activeTab === 'equipo'
                ? 'border-sky-600 text-sky-600 dark:text-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>2. Equipo y Problema</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('ejecucion')}
              className={`py-3 px-4 border-b-2 font-medium transition flex items-center gap-2 cursor-pointer ${
                activeTab === 'ejecucion'
                  ? 'border-sky-600 text-sky-600 dark:text-sky-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>3. Ejecución y Cierre</span>
              <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded-sm bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                Solo Admin
              </span>
            </button>
          )}
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {formError && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs sm:text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* TAB 1: General & Ubicacion */}
          {activeTab === 'general' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Fecha Solicitud *
                  </label>
                  <input
                    type="datetime-local"
                    value={fechaSolicitud}
                    onChange={(e) => {
                      const newDate = e.target.value;
                      setFechaSolicitud(newDate);
                      if (equipo) {
                        const days = getDaysFor(equipo);
                        setFechaProgramada(addDaysToDate(newDate, days));
                      }
                    }}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                    <span>Área Solicitud (Ubicación del Equipo) *</span>
                    <span className="text-[10px] font-medium text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                      Hoja PASSWORD
                    </span>
                  </label>
                  <select
                    value={areaSolicitud}
                    onChange={(e) => setAreaSolicitud(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500"
                  >
                    {passwordAreasList.map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Quién Solicita *
                </label>
                <input
                  type="text"
                  value={quienSolicita}
                  onChange={(e) => setQuienSolicita(e.target.value)}
                  placeholder="Escribe el nombre de quien solicita..."
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="pt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveTab('equipo')}
                  className="px-5 py-2.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer"
                >
                  Siguiente: Equipo y Problema →
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: Equipo y Detalle */}
          {activeTab === 'equipo' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="space-y-4">
                {/* Equipo o Máquina - De la hoja MANTENIMIENTOS según sede logueada */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Equipo o Máquina *
                  </label>
                  <select
                    value={equipo}
                    onChange={(e) => updateEquipoAndScheduledDate(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 cursor-pointer"
                  >
                    <option value="" disabled>Seleccione el equipo o máquina...</option>
                    {equiposList.map((eq) => (
                      <option key={eq} value={eq}>
                        {eq}
                      </option>
                    ))}
                    {equipo && !equiposList.includes(equipo) && (
                      <option value={equipo}>{equipo}</option>
                    )}
                  </select>
                </div>

                {/* Mantenimiento - Botones de opción: Arreglar, Cambiar, Recoger, Otro */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Mantenimiento *
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {DEFAULT_MANTENIMIENTOS.map((opt) => {
                      const isSelected = (mantenimiento || '').toLowerCase() === opt.toLowerCase();
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setMantenimiento(opt)}
                          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                            isSelected
                              ? 'bg-sky-600 border-sky-600 text-white shadow-xs'
                              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/50'
                          }`}
                        >
                          {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Descripción del Problema o Actividad *
                </label>
                <textarea
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  rows={3}
                  placeholder="Detalle los síntomas, falla reportada o alcance de la tarea..."
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                />
              </div>

              {/* Foto Inicial */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-sky-600" />
                  <span>Foto Inicial (Falla / Condición)</span>
                </label>

                {foto ? (
                  <div className="relative inline-block border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden group">
                    <img
                      src={foto}
                      alt="Foto inicial"
                      className="w-48 h-36 object-cover rounded-2xl"
                    />
                    <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputFotoRef.current?.click()}
                        className="p-1.5 bg-white text-slate-900 rounded-lg text-xs font-medium"
                      >
                        Cambiar
                      </button>
                      <button
                        type="button"
                        onClick={() => setFoto('')}
                        className="p-1.5 bg-red-600 text-white rounded-lg text-xs"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputFotoRef.current?.click()}
                      className="px-4 py-2.5 border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-sky-500 rounded-2xl text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-sky-600 flex items-center gap-2 cursor-pointer transition"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Tomar o Cargar Foto</span>
                    </button>
                  </div>
                )}
                <input
                  type="file"
                  ref={fileInputFotoRef}
                  onChange={(e) => handlePhotoUpload(e, false)}
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                />
              </div>

              <div className="pt-4 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setActiveTab('general')}
                  className="px-4 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs sm:text-sm transition cursor-pointer"
                >
                  ← Volver a Ubicación
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('ejecucion')}
                    className="px-5 py-2.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>Siguiente: Ejecución y Cierre →</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Ejecucion y Cierre (Solo visible para el usuario admin) */}
          {isAdmin && activeTab === 'ejecucion' && (
            <div className="space-y-5 animate-in fade-in duration-150">
              {/* Buscador de registros existentes para Admin */}
              {onSelectTaskForEdit && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0a2958] flex items-center gap-1.5">
                      <Search className="w-3.5 h-3.5" />
                      <span>Buscar registro existente para asignar o cerrar</span>
                    </span>
                    {editingTask && (
                      <span className="text-[11px] font-mono font-semibold text-[#0a2958] bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md">
                        Editando: {editingTask.id}
                      </span>
                    )}
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={adminSearchQuery}
                      onChange={(e) => setAdminSearchQuery(e.target.value)}
                      placeholder="Buscar por ID, equipo, descripción, solicitante, área o técnico..."
                      className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0a2958]"
                    />
                    {adminSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setAdminSearchQuery('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {(adminSearchQuery.trim().length > 0 || adminSearchResults.length > 0) && (
                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                      {adminSearchResults.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500">
                          No se encontraron registros que coincidan con &ldquo;{adminSearchQuery}&rdquo;.
                        </div>
                      ) : (
                        adminSearchResults.map((item) => {
                          const isCurrent = editingTask?.id === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                stayOnEjecucionRef.current = true;
                                onSelectTaskForEdit(item);
                                setAdminSearchQuery('');
                              }}
                              className={`w-full text-left px-3.5 py-2.5 hover:bg-sky-50 transition flex items-center justify-between gap-3 cursor-pointer ${
                                isCurrent ? 'bg-sky-50' : ''
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-[#0a2958]">
                                    {item.id}
                                  </span>
                                  <span className="text-xs font-semibold text-slate-800 truncate">
                                    {item.equipo || 'Sin equipo'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {item.descripcion || 'Sin descripción'} • {item.quienSolicita || item.areaSolicitud || 'Sin solicitante'}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <span
                                  className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                    item.estado === 'Completada'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : item.estado === 'En Ejecución'
                                      ? 'bg-sky-50 text-[#0a2958] border border-sky-200'
                                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                                  }`}
                                >
                                  {item.estado || 'Pendiente'}
                                </span>
                                {item.sedeCrea && (
                                  <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                                    Sede {item.sedeCrea}
                                  </p>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Clasificación y Programación Técnica (movido desde 2. Equipo y Problema) */}
              <div className="p-4 rounded-2xl bg-sky-50/70 border border-sky-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0a2958] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" /> Clasificación y Programación Técnica
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#0a2958]/10 text-[#0a2958]">
                    Solo Admin
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tipos de Mantenimiento *
                    </label>
                    <select
                      value={tiposMantenimiento}
                      onChange={(e) => setTiposMantenimiento(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                    >
                      {DEFAULT_TIPOS_MTTO.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between gap-2">
                      <span>Fecha Programada *</span>
                      {equipo && (
                        <span className="text-[10px] font-bold text-[#0a2958] bg-white px-2 py-0.5 rounded-md border border-sky-200 tabular-nums">
                          +{getDaysFor(equipo)} días
                        </span>
                      )}
                    </label>
                    <input
                      type="date"
                      value={fechaProgramada}
                      onChange={(e) => setFechaProgramada(e.target.value)}
                      required={isAdmin}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Prioridad *
                    </label>
                    <select
                      value={prioridad}
                      onChange={(e) => setPrioridad(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 font-medium"
                    >
                      {DEFAULT_PRIORIDADES.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                    <span>Técnico Asignado</span>
                    {tecnico && (
                      <span className="text-[10px] font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 px-1.5 py-0.5 rounded-md border border-sky-200 dark:border-sky-800">
                        TECINO_R
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={tecnico}
                    onChange={(e) => setTecnico(e.target.value)}
                    placeholder="ej. Carlos Ramírez"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Etapa *
                  </label>
                  <select
                    value={etapa}
                    onChange={(e) => setEtapa(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  >
                    {DEFAULT_ETAPAS.map((et) => (
                      <option key={et} value={et}>{et}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Estado *
                  </label>
                  <select
                    value={estado}
                    onChange={(e) => setEstado(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white font-semibold text-sky-600 dark:text-sky-400"
                  >
                    {DEFAULT_ESTADOS.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Fecha Ejecución
                  </label>
                  <input
                    type="datetime-local"
                    value={fechaEjecucion}
                    onChange={(e) => setFechaEjecucion(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Duración de la Actividad
                  </label>
                  <input
                    type="text"
                    value={duracionActividad}
                    onChange={(e) => setDuracionActividad(e.target.value)}
                    placeholder="ej. 1h 30min, 45 min, 3 horas"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                  <div className="flex gap-1.5 mt-1.5">
                    {['30 min', '1 hora', '2 horas', '4 horas'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setDuracionActividad(preset)}
                        className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] rounded-md text-slate-600 dark:text-slate-400"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Evidencia Fotografica */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-emerald-600" />
                  <span>Evidencia Fotográfica (Trabajo Realizado / Solución)</span>
                </label>

                {evidenciaFotografica ? (
                  <div className="relative inline-block border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden group">
                    <img
                      src={evidenciaFotografica}
                      alt="Evidencia fotográfica"
                      className="w-48 h-36 object-cover rounded-2xl"
                    />
                    <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputEvidenciaRef.current?.click()}
                        className="p-1.5 bg-white text-slate-900 rounded-lg text-xs font-medium"
                      >
                        Cambiar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEvidenciaFotografica('')}
                        className="p-1.5 bg-red-600 text-white rounded-lg text-xs"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputEvidenciaRef.current?.click()}
                      className="px-4 py-2.5 border-2 border-dashed border-emerald-300 dark:border-emerald-800/80 hover:border-emerald-500 rounded-2xl text-xs sm:text-sm font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-2 cursor-pointer transition"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Tomar Evidencia de Finalización</span>
                    </button>
                  </div>
                )}
                <input
                  type="file"
                  ref={fileInputEvidenciaRef}
                  onChange={(e) => handlePhotoUpload(e, true)}
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Observación
                </label>
                <textarea
                  value={observacion}
                  onChange={(e) => setObservacion(e.target.value)}
                  rows={2}
                  placeholder="Repuestos instalados, observaciones técnicas o recomendaciones para la próxima revisión..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="pt-2 flex justify-start">
                <button
                  type="button"
                  onClick={() => setActiveTab('equipo')}
                  className="px-4 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs sm:text-sm transition"
                >
                  ← Volver a Equipo
                </button>
              </div>
            </div>
          )}

          {/* Footer with Actions */}
          <div className="pt-5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            {embedded ? (
              <button
                type="button"
                onClick={() => {
                  if (editingTask && onCancelEdit) {
                    onCancelEdit();
                  } else {
                    resetForm();
                  }
                }}
                disabled={isSubmitting}
                className="px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                {editingTask ? 'Cancelar Edición' : 'Limpiar Formulario'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                Cancelar
              </button>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 bg-sky-600 hover:bg-sky-500 active:bg-sky-700 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-lg shadow-sky-600/20 transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSubmitting ? 'Guardando...' : editingTask ? 'Actualizar Tarea' : 'Guardar y Registrar Tarea'}</span>
            </button>
          </div>
        </form>
    </div>
  );

  if (embedded) {
    return formCard;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-200">
      {formCard}
    </div>
  );
};
