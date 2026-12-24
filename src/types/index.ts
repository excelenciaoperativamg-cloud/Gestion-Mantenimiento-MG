export interface MaintenanceTask {
  id: string; // ID
  fechaSolicitud: string; // Fecha solicitud (YYYY-MM-DD HH:mm)
  sedeCrea: string; // Sede_Crea
  areaCreacion: string; // Area_Creación
  areaSolicitud: string; // Area_Solicitud
  quienSolicita: string; // Quien_Solicita
  etapa: 'Solicitud' | 'Diagnóstico' | 'En Proceso' | 'En Espera de Repuestos' | 'Validación' | 'Finalizada' | 'Cancelada' | string; // Etapa
  tecnico: string; // Técnico
  equipo: string; // Equipo
  mantenimiento: 'Preventivo' | 'Correctivo' | 'Predictivo' | 'Locativo' | 'Mejora' | 'Calibración' | string; // Mantenimiento
  tiposMantenimiento: string; // Tipos de mantenimiento (Mecánico, Eléctrico, etc.)
  fechaProgramada: string; // Fecha Programada (YYYY-MM-DD)
  prioridad: 'Baja' | 'Media' | 'Alta' | 'Crítica' | string; // Prioridad
  descripcion: string; // Descripción
  foto?: string; // Foto (URL / Base64 data URL)
  fechaEjecucion?: string; // Fecha Ejecución (YYYY-MM-DD HH:mm)
  estado: 'Pendiente' | 'En Ejecución' | 'Completada' | 'En Pausa' | 'Cancelada' | string; // Estado
  evidenciaFotografica?: string; // Evidencia Fotografica (URL / Base64 data URL)
  duracionActividad?: string; // Duración de la actividad (ej. "2 horas", "45 min")
  observacion?: string; // Observación

  // Local sync metadata
  syncStatus: 'synced' | 'pending_sync' | 'sync_error';
  syncError?: string;
  updatedAt: string;
  sheetRowIndex?: number; // Row index in Google Sheets if known
}

export interface UserCredential {
  id?: string; // Composite key: e.g. "HA_alz" or "MG_gh"
  username: string;
  password: string;
  nombre: string;
  rol: 'Administrador' | 'Técnico' | 'Supervisor' | 'Operador' | string;
  sede: string;
  area?: string;
}

export const INITIAL_OFFICIAL_USERS: UserCredential[] = [
  // SEDE HA
  { id: 'HA_alz', sede: 'HA', username: 'alz', password: 'ALZ24', nombre: 'ALZ', rol: 'Técnico', area: 'Mantenimiento' },
  { id: 'HA_gh', sede: 'HA', username: 'gh', password: 'GH24', nombre: 'Gestión Humana HA', rol: 'Operador', area: 'Gestión Humana' },
  { id: 'HA_gyz', sede: 'HA', username: 'gyz', password: 'GYZ24', nombre: 'GYZ', rol: 'Técnico', area: 'Mantenimiento' },
  { id: 'HA_mipe', sede: 'HA', username: 'mipe', password: 'MIP24', nombre: 'MIPE HA', rol: 'Operador', area: 'MIPE' },
  { id: 'HA_poscosecha', sede: 'HA', username: 'poscosecha', password: 'POS24', nombre: 'Poscosecha HA', rol: 'Operador', area: 'Poscosecha' },
  { id: 'HA_produccion', sede: 'HA', username: 'produccion', password: 'PRO24', nombre: 'Producción HA', rol: 'Operador', area: 'Producción' },
  { id: 'HA_sst', sede: 'HA', username: 'sst', password: 'SST24', nombre: 'SST HA', rol: 'Operador', area: 'SST' },
  { id: 'HA_mtto', sede: 'HA', username: 'mtto', password: 'MTO25', nombre: 'Mantenimiento HA', rol: 'Técnico', area: 'Mantenimiento' },
  { id: 'HA_mirfe', sede: 'HA', username: 'mirfe', password: 'MIR24', nombre: 'MIRFE HA', rol: 'Operador', area: 'MIRFE' },
  { id: 'HA_admin', sede: 'HA', username: 'admin', password: 'admin24', nombre: 'Administrador HA', rol: 'Administrador', area: 'Mantenimiento' },

  // SEDE MG
  { id: 'MG_compostera', sede: 'MG', username: 'compostera', password: 'COM24', nombre: 'Compostera MG', rol: 'Operador', area: 'Compostera' },
  { id: 'MG_bienestar', sede: 'MG', username: 'bienestar', password: 'BIE24', nombre: 'Bienestar MG', rol: 'Operador', area: 'Bienestar' },
  { id: 'MG_gh', sede: 'MG', username: 'gh', password: 'GH24', nombre: 'Gestión Humana MG', rol: 'Operador', area: 'Gestión Humana' },
  { id: 'MG_hidraulica', sede: 'MG', username: 'hidraulica', password: 'HID24', nombre: 'Hidráulica MG', rol: 'Técnico', area: 'Hidráulica' },
  { id: 'MG_inp', sede: 'MG', username: 'inp', password: 'INP24', nombre: 'INP MG', rol: 'Operador', area: 'INP' },
  { id: 'MG_mipe', sede: 'MG', username: 'mipe', password: 'MIP24', nombre: 'MIPE MG', rol: 'Operador', area: 'MIPE' },
  { id: 'MG_mirfe', sede: 'MG', username: 'mirfe', password: 'MIR24', nombre: 'MIRFE MG', rol: 'Operador', area: 'MIRFE' },
  { id: 'MG_mtto', sede: 'MG', username: 'mtto', password: 'MTO25', nombre: 'Mantenimiento MG', rol: 'Técnico', area: 'Mantenimiento' },
  { id: 'MG_poscosecha', sede: 'MG', username: 'poscosecha', password: 'POS24', nombre: 'Poscosecha MG', rol: 'Operador', area: 'Poscosecha' },
  { id: 'MG_produccion', sede: 'MG', username: 'produccion', password: 'PRO24', nombre: 'Producción MG', rol: 'Operador', area: 'Producción' },
  { id: 'MG_propagacion', sede: 'MG', username: 'propagacion', password: 'PRO24', nombre: 'Propagación MG', rol: 'Operador', area: 'Propagación' },
  { id: 'MG_seleccion', sede: 'MG', username: 'seleccion', password: 'SEL24', nombre: 'Selección MG', rol: 'Operador', area: 'Selección' },
  { id: 'MG_sst', sede: 'MG', username: 'sst', password: 'SST24', nombre: 'SST MG', rol: 'Operador', area: 'SST' },
  { id: 'MG_TI', sede: 'MG', username: 'TI', password: 'TI25', nombre: 'TI MG', rol: 'Técnico', area: 'TI' },
  { id: 'MG_almacen', sede: 'MG', username: 'almacen', password: 'ALM24', nombre: 'Almacén MG', rol: 'Operador', area: 'Almacén' },
  { id: 'MG_seguridad', sede: 'MG', username: 'seguridad', password: 'SEG24', nombre: 'Seguridad MG', rol: 'Operador', area: 'Seguridad' },
  { id: 'MG_ruta', sede: 'MG', username: 'ruta', password: 'RUT24', nombre: 'Ruta MG', rol: 'Operador', area: 'Ruta' },
  { id: 'MG_sig', sede: 'MG', username: 'sig', password: 'SIG24', nombre: 'SIG MG', rol: 'Operador', area: 'SIG' },
  { id: 'MG_admin', sede: 'MG', username: 'admin', password: 'admin24', nombre: 'Administrador MG', rol: 'Administrador', area: 'Mantenimiento' }
];

export interface GoogleSheetFileInfo {
  id: string;
  name: string;
  url: string;
  lastModified?: string;
  sheetNames: string[];
}

export const SHEET_TASK_COLUMNS = [
  'ID',
  'Fecha solicitud',
  'Sede_Crea',
  'Area_Creación',
  'Area_Solicitud',
  'Quien_Solicita',
  'Etapa',
  'Técnico',
  'Equipo',
  'Mantenimiento',
  'Tipos de mantenimiento',
  'Fecha Programada',
  'Prioridad',
  'Descripción',
  'Foto',
  'Fecha Ejecución',
  'Estado',
  'Evidencia Fotografica',
  'Duración de la actividad',
  'Observación'
] as const;

export const DEFAULT_SEDES = [
  'MG',
  'HA'
];

export const DEFAULT_PROCESOS = [
  'Mantenimiento',
  'Gestión Humana',
  'MIPE',
  'Poscosecha',
  'Producción',
  'SST',
  'MIRFE',
  'Compostera',
  'Bienestar',
  'Hidráulica',
  'INP',
  'Propagación',
  'Selección',
  'TI',
  'Almacén',
  'Seguridad',
  'Ruta',
  'SIG',
  'Calidad',
  'Calderas',
  'Operaciones'
];

export const DEFAULT_PASSWORD_AREAS = [
  'Almacén',
  'Bienestar',
  'Compostera',
  'Gestión Humana',
  'Hidráulica',
  'INP',
  'Mantenimiento',
  'MIPE',
  'MIRFE',
  'Poscosecha',
  'Producción',
  'Propagación',
  'Ruta',
  'Seguridad',
  'Selección',
  'SIG',
  'SST',
  'TI'
];

export const DEFAULT_AREAS = [
  'Mantenimiento General',
  'Línea de Producción 1',
  'Línea de Producción 2',
  'Envasado y Empaque',
  'Calderas y Vapor',
  'Subestación Eléctrica',
  'Cuarto de Bombas y Agua',
  'Sistemas de Refrigeración',
  'Almacén de Materia Prima',
  'Control de Calidad',
  'Taller Mecánico',
  'Instalaciones Locativas'
];

export const DEFAULT_ETAPAS = [
  'Solicitud',
  'Diagnóstico',
  'En Proceso',
  'En Espera de Repuestos',
  'Validación',
  'Finalizada',
  'Cancelada'
];

export interface EquipoMantenimiento {
  sede: string;
  equipo: string;
  tecinoR?: string;
}

export const DEFAULT_EQUIPOS_MT: EquipoMantenimiento[] = [
  // SEDE MG
  { sede: 'MG', equipo: 'TUTORAJE' },
  { sede: 'MG', equipo: 'PLASTICOS SC1' },
  { sede: 'MG', equipo: 'PLASTICOS SC2' },
  { sede: 'MG', equipo: 'TRANSPORTE' },
  { sede: 'MG', equipo: 'ELECTRICO' },
  { sede: 'MG', equipo: 'MECANICO' },
  { sede: 'MG', equipo: 'COMPOSTERA' },
  { sede: 'MG', equipo: 'PAISAJISMO' },
  { sede: 'MG', equipo: 'MTZ CAMAS' },
  { sede: 'MG', equipo: 'CARPINTERIA' },
  { sede: 'MG', equipo: 'SOLDADURA' },
  { sede: 'MG', equipo: 'CABLE VIA' },
  { sede: 'MG', equipo: 'OBRA CIVIL' },
  { sede: 'MG', equipo: 'OTROS ESMERALDA' },
  { sede: 'MG', equipo: 'OTROS WILFREDO' },
  { sede: 'MG', equipo: 'VARIOS TALLER' },
  { sede: 'MG', equipo: 'PINTURA Y DESPINCHE' },

  // SEDE HA
  { sede: 'HA', equipo: 'TUTORAJE' },
  { sede: 'HA', equipo: 'PLASTICOS' },
  { sede: 'HA', equipo: 'MTZ CAMAS' },
  { sede: 'HA', equipo: 'OTROS ESMERALDA' },
  { sede: 'HA', equipo: 'OTROS WILFREDO' },
  { sede: 'HA', equipo: 'TRANSPORTE' },
  { sede: 'HA', equipo: 'ELECTRICO' },
  { sede: 'HA', equipo: 'MECANICO' },
  { sede: 'HA', equipo: 'COMPOSTERA' },
  { sede: 'HA', equipo: 'PAISAJISMO' },
  { sede: 'HA', equipo: 'CARPINTERIA' },
  { sede: 'HA', equipo: 'SOLDADURA' },
  { sede: 'HA', equipo: 'CABLE VIA' },
  { sede: 'HA', equipo: 'OBRA CIVIL' },
  { sede: 'HA', equipo: 'VARIOS TALLER' },
  { sede: 'HA', equipo: 'PINTURA Y DESPINCHE' }
];

export const DEFAULT_MANTENIMIENTOS = [
  'Arreglar',
  'Cambiar',
  'Recoger',
  'Otro'
];

export const DEFAULT_TIPOS_MTTO = [
  'Correctivo',
  'Mecánico',
  'Preventivo'
];

export interface EquipoDias {
  equipo: string;
  dias: number;
}

export const DEFAULT_EQUIPOS_DIAS: Record<string, number> = {
  'TUTORAJE': 15,
  'PLASTICOS': 30,
  'PLASTICOS SC1': 30,
  'PLASTICOS SC2': 30,
  'TRANSPORTE': 7,
  'ELECTRICO': 15,
  'MECANICO': 15,
  'COMPOSTERA': 30,
  'PAISAJISMO': 30,
  'MTZ CAMAS': 20,
  'CARPINTERIA': 30,
  'SOLDADURA': 15,
  'CABLE VIA': 15,
  'OBRA CIVIL': 45,
  'OTROS ESMERALDA': 15,
  'OTROS WILFREDO': 15,
  'VARIOS TALLER': 15,
  'PINTURA Y DESPINCHE': 30
};

export const DEFAULT_PRIORIDADES = [
  'Baja',
  'Media',
  'Alta',
  'Crítica'
];

export const DEFAULT_ESTADOS = [
  'Pendiente',
  'En Ejecución',
  'Completada',
  'En Pausa',
  'Cancelada'
];

/**
 * Parse various date formats (ISO, YYYY-MM-DD, DD/MM/YYYY, etc.) to a numeric timestamp.
 * Returns Infinity if empty or invalid so that items without dates are pushed to the end in ascending sort.
 */
export function parseFechaToTimestamp(dateStr?: string | null): number {
  if (!dateStr || typeof dateStr !== 'string' || !dateStr.trim()) {
    return Infinity;
  }
  const str = dateStr.trim();

  // 1. Standard Date.parse
  const native = Date.parse(str);
  if (!isNaN(native)) {
    return native;
  }

  // 2. Handle DD/MM/YYYY or DD-MM-YYYY (e.g. 15/10/2026, 15/10/2026 14:30)
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const month = parseInt(dmy[2], 10) - 1;
    const year = parseInt(dmy[3], 10);
    const hour = dmy[4] ? parseInt(dmy[4], 10) : 0;
    const min = dmy[5] ? parseInt(dmy[5], 10) : 0;
    const sec = dmy[6] ? parseInt(dmy[6], 10) : 0;
    const d = new Date(year, month, day, hour, min, sec);
    if (!isNaN(d.getTime())) return d.getTime();
  }

  // 3. Handle YYYY/MM/DD or YYYY-MM-DD
  const ymd = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (ymd) {
    const year = parseInt(ymd[1], 10);
    const month = parseInt(ymd[2], 10) - 1;
    const day = parseInt(ymd[3], 10);
    const hour = ymd[4] ? parseInt(ymd[4], 10) : 0;
    const min = ymd[5] ? parseInt(ymd[5], 10) : 0;
    const sec = ymd[6] ? parseInt(ymd[6], 10) : 0;
    const d = new Date(year, month, day, hour, min, sec);
    if (!isNaN(d.getTime())) return d.getTime();
  }

  return Infinity;
}

export interface ArticuloItem {
  codigo: string;
  descripcion: string;
}

export type SalidaEstado = 'En proceso' | 'Entregado' | 'Devolución' | 'Cancelado';

export const SALIDA_ESTADO_ACCIONES: SalidaEstado[] = ['Entregado', 'Devolución', 'Cancelado'];

export interface SalidaMtto {
  idSalidas: string;
  fecha: string; // Fija (YYYY-MM-DD HH:mm)
  fechaEntrega?: string; // Calculada según regla de 8:00 a.m. (YYYY-MM-DD)
  supervisor: string;
  codigo?: string; // De la hoja Artículos
  descripcion: string; // Automático según código de la hoja Artículos
  cantidad: number;
  centroCostos: string; // De la hoja Centro Costos
  observacion?: string;
  estado?: SalidaEstado | string; // En proceso (al registrar), Entregado, Devolución
  sede?: string;
  usuarioCrea?: string;

  // Local sync metadata
  syncStatus: 'synced' | 'pending_sync' | 'sync_error';
  syncError?: string;
  updatedAt: string;
  sheetRowIndex?: number;
}

export const SHEET_SALIDAS_COLUMNS = [
  'IdSalidas',
  'Fecha',
  'Fecha Entrega',
  'Supervisor',
  'Código',
  'Descripción',
  'Cantidad',
  'Centro Costos',
  'Observación',
  'Estado'
] as const;

export const DEFAULT_SUPERVISORES: string[] = [
  'Ezequiel',
  'Luis Rojas',
  'Edgar Acosta',
  'Esmeralda',
  'Wilfredo',
  'Carlos Lasso',
  'Andrés S.'
];

export const DEFAULT_ARTICULOS: string[] = [];

export const DEFAULT_CENTROS_COSTOS: string[] = [];

export type AppModuleId = 'tareas' | 'salidas' | 'permisos';

export interface UserModulePermissions {
  tareas: boolean;
  salidas: boolean;
}

export type UserPermissionsMap = Record<string, UserModulePermissions>;


