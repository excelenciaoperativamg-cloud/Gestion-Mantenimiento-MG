/**
 * Google Apps Script para "BD Tareas Mtto V2"
 * Conecta Vercel con Google Sheets para actualizar Artículos, Catálogos y validar PASSWORD
 * SIN pedir conexión de correo al usuario.
 *
 * CÓMO IMPLEMENTAR:
 * 1. Abre tu hoja "BD Tareas Mtto V2" en Google Sheets.
 * 2. Ve a: Extensiones -> Apps Script.
 * 3. Borra el contenido existente en Code.gs y pega todo este archivo.
 * 4. (Opcional recomendado) En Configuración del proyecto -> Propiedades de la secuencia de comandos:
 *    Agrega la propiedad: APPS_SCRIPT_SECRET  con un texto aleatorio largo.
 *    (Usa el mismo valor en Vercel como GOOGLE_APPS_SCRIPT_SECRET).
 * 5. Haz clic en: Implementar -> Nueva implementación.
 * 6. Tipo: Aplicación web.
 *    - Ejecutar como: Yo (tu cuenta)
 *    - Quién tiene acceso: Cualquier persona
 * 7. Autoriza el acceso la primera vez y copia la URL terminada en /exec.
 * 8. Pega esa URL en Vercel -> Settings -> Environment Variables como:
 *    GOOGLE_APPS_SCRIPT_URL
 */

function normalizeKey_(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function jsonOutput_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getConfiguredSecret_() {
  return String(
    PropertiesService.getScriptProperties().getProperty('APPS_SCRIPT_SECRET') || ''
  ).trim();
}

function isAuthorized_(providedToken) {
  var secret = getConfiguredSecret_();
  if (!secret) return true;
  var token = String(providedToken || '').trim();
  if (token.length !== secret.length) return false;
  var diff = 0;
  for (var i = 0; i < secret.length; i++) {
    diff |= token.charCodeAt(i) ^ secret.charCodeAt(i);
  }
  return diff === 0;
}

function findSheet_(ss, matchers) {
  var sheets = ss.getSheets();
  var i, j, m, titleNorm;

  for (j = 0; j < matchers.length; j++) {
    m = normalizeKey_(matchers[j]);
    for (i = 0; i < sheets.length; i++) {
      titleNorm = normalizeKey_(sheets[i].getName());
      if (titleNorm === m) return sheets[i];
    }
  }
  for (j = 0; j < matchers.length; j++) {
    m = normalizeKey_(matchers[j]);
    for (i = 0; i < sheets.length; i++) {
      titleNorm = normalizeKey_(sheets[i].getName());
      if (titleNorm.indexOf(m) !== -1) return sheets[i];
    }
  }
  return null;
}

function getSheetRows_(sheet) {
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) return [];
  return sheet.getRange(1, 1, lastRow, Math.min(lastCol, 26)).getDisplayValues();
}

function parseArticulos_(rows) {
  if (!rows.length) return [];
  var headers = rows[0].map(function (h) { return normalizeKey_(h); });

  var codigoIdx = headers.findIndex(function (h) {
    return h === 'codigo' || h === 'cod' || h.indexOf('codigo') !== -1 || h.indexOf('referencia') !== -1 || h === 'ref' || h === 'id';
  });
  var descIdx = headers.findIndex(function (h) {
    return h.indexOf('descripcion') !== -1 || h.indexOf('articulo') !== -1 || h.indexOf('nombre') !== -1 || h.indexOf('producto') !== -1 || h.indexOf('item') !== -1;
  });

  var hasMultiple = rows[0].length > 1;
  if (codigoIdx === -1 && descIdx === -1) {
    codigoIdx = 0;
    descIdx = hasMultiple ? 1 : 0;
  } else if (codigoIdx === -1) {
    codigoIdx = hasMultiple ? (descIdx === 0 ? 1 : 0) : descIdx;
  } else if (descIdx === -1) {
    descIdx = hasMultiple ? (codigoIdx === 0 ? 1 : 0) : codigoIdx;
  }

  var headerCheck = (headers[codigoIdx] || '') + ' ' + (headers[descIdx] || '');
  var startIdx = (
    headerCheck.indexOf('codigo') !== -1 ||
    headerCheck.indexOf('cod') !== -1 ||
    headerCheck.indexOf('descripcion') !== -1 ||
    headerCheck.indexOf('articulo') !== -1 ||
    headerCheck.indexOf('nombre') !== -1 ||
    headerCheck.indexOf('producto') !== -1 ||
    headerCheck.indexOf('item') !== -1 ||
    headerCheck.indexOf('referencia') !== -1
  ) ? 1 : 0;

  var result = [];
  var seen = {};
  for (var i = startIdx; i < rows.length; i++) {
    var row = rows[i];
    if (!row) continue;
    var codigo = String(row[codigoIdx] || '').trim();
    var descripcion = String(row[descIdx] || '').trim();
    var key = (codigo || descripcion).toLowerCase();
    if (key && !seen[key]) {
      seen[key] = true;
      result.push({
        codigo: codigo || descripcion,
        descripcion: descripcion || codigo
      });
    }
  }
  return result;
}

function parseCentrosCostos_(rows) {
  if (!rows.length) return [];
  var headers = rows[0].map(function (h) { return normalizeKey_(h); });
  var colIdx = headers.findIndex(function (h) {
    return h.indexOf('centro') !== -1 || h.indexOf('costo') !== -1 || h.indexOf('nombre') !== -1 || h.indexOf('descripcion') !== -1;
  });
  if (colIdx === -1) colIdx = 0;

  var h = headers[colIdx] || '';
  var startIdx = (
    h.indexOf('centro') !== -1 ||
    h.indexOf('costo') !== -1 ||
    h.indexOf('nombre') !== -1 ||
    h.indexOf('descripcion') !== -1 ||
    h.indexOf('codigo') !== -1
  ) ? 1 : 0;

  var items = [];
  var seen = {};
  for (var i = startIdx; i < rows.length; i++) {
    var val = String((rows[i] && rows[i][colIdx]) || '').trim();
    var key = val.toLowerCase();
    if (val && !seen[key]) {
      seen[key] = true;
      items.push(val);
    }
  }

  items.sort(function (a, b) {
    return a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true });
  });
  return items;
}

function parseProcesos_(rows) {
  if (!rows.length) return [];
  var headers = rows[0].map(function (h) { return normalizeKey_(h); });
  var colIdx = headers.findIndex(function (h) {
    return h.indexOf('nombre proceso') !== -1 || h.indexOf('nombre_proceso') !== -1 || h.indexOf('proceso') !== -1;
  });
  if (colIdx === -1) colIdx = 0;

  var h = headers[colIdx] || '';
  var startIdx = (h.indexOf('proceso') !== -1 || h.indexOf('nombre') !== -1) ? 1 : 0;

  var list = [];
  for (var i = startIdx; i < rows.length; i++) {
    var val = String((rows[i] && rows[i][colIdx]) || '').trim();
    if (val && list.indexOf(val) === -1) list.push(val);
  }
  return list;
}

function parseEquipos_(rows) {
  if (rows.length < 2) return [];
  var headers = rows[0].map(function (h) { return normalizeKey_(h); });
  var sedeIdx = headers.findIndex(function (h) {
    return h === 'sede_mt' || h === 'sede' || h.indexOf('sede') !== -1 || h.indexOf('planta') !== -1;
  });
  var eqIdx = headers.findIndex(function (h) {
    return h === 'equipo_mt' || h === 'equipo' || h.indexOf('equipo') !== -1 || h.indexOf('maquina') !== -1;
  });
  var tecIdx = headers.findIndex(function (h) {
    return h === 'tecino_r' || h === 'tecnico_r' || h.indexOf('tecino') !== -1 || h.indexOf('tecnico') !== -1;
  });

  if (sedeIdx === -1) sedeIdx = 0;
  if (eqIdx === -1) eqIdx = 1;

  var list = [];
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.length) continue;
    var rawSede = String(row[sedeIdx] || '').trim().toUpperCase();
    var rawEquipo = String(row[eqIdx] || '').trim();
    var rawTec = tecIdx >= 0 ? String(row[tecIdx] || '').trim() : '';
    if (rawEquipo) {
      list.push({
        sede: rawSede === 'HA' ? 'HA' : 'MG',
        equipo: rawEquipo,
        tecinoR: rawTec
      });
    }
  }
  return list;
}

function parseDias_(rows) {
  if (rows.length < 2) return {};
  var headers = rows[0].map(function (h) { return normalizeKey_(h); });
  var eqIdx = headers.findIndex(function (h) {
    return h === 'equipo' || h.indexOf('equipo') !== -1 || h.indexOf('maquina') !== -1;
  });
  var diasIdx = headers.findIndex(function (h) {
    return h === 'dias' || h.indexOf('dia') !== -1 || h.indexOf('cantidad') !== -1 || h.indexOf('frecuencia') !== -1;
  });

  if (eqIdx === -1) eqIdx = 0;
  if (diasIdx === -1) diasIdx = 1;

  var map = {};
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.length) continue;
    var eq = String(row[eqIdx] || '').trim().toUpperCase();
    var dias = parseInt(String(row[diasIdx] || '').trim(), 10);
    if (eq && !isNaN(dias) && dias > 0) {
      map[eq] = dias;
    }
  }
  return map;
}

function parsePermisos_(rows) {
  var map = {};
  if (rows.length < 2) return map;
  var headers = rows[0].map(function (h) { return normalizeKey_(h); });
  var keyIdx = headers.findIndex(function (h) { return h === 'userkey' || h.indexOf('usuario') !== -1 || h.indexOf('key') !== -1 || h.indexOf('clave') !== -1; });
  var tareasIdx = headers.findIndex(function (h) { return h.indexOf('tarea') !== -1; });
  var salidasIdx = headers.findIndex(function (h) { return h.indexOf('salida') !== -1; });
  if (keyIdx === -1) keyIdx = 0;
  if (tareasIdx === -1) tareasIdx = 1;
  if (salidasIdx === -1) salidasIdx = 2;

  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.length) continue;
    var key = String(row[keyIdx] || '').trim();
    if (!key) continue;
    var rawTareas = String(row[tareasIdx] || '').trim().toUpperCase();
    var rawSalidas = String(row[salidasIdx] || '').trim().toUpperCase();
    map[key] = {
      tareas: !(rawTareas === 'FALSE' || rawTareas === '0' || rawTareas === 'NO'),
      salidas: rawSalidas === 'TRUE' || rawSalidas === '1' || rawSalidas === 'SI' || rawSalidas === 'SÍ'
    };
  }
  return map;
}

function parsePublicUsers_(rows) {
  if (rows.length < 2) return [];
  var firstRow = rows[0].map(function (h) { return String(h || '').trim(); });
  var isFirstRowData = firstRow[0].toUpperCase() === 'HA' || firstRow[0].toUpperCase() === 'MG';
  var headers = !isFirstRowData ? firstRow.map(function (h) { return normalizeKey_(h); }) : [];

  var sedeIdx = headers.findIndex(function (h) { return h.indexOf('sede') !== -1 || h.indexOf('planta') !== -1 || h.indexOf('sucursal') !== -1; });
  var userIdx = headers.findIndex(function (h) { return h.indexOf('usuario') !== -1 || h.indexOf('user') !== -1 || h.indexOf('login') !== -1; });
  var nameIdx = headers.findIndex(function (h) { return h.indexOf('nombre') !== -1 || h.indexOf('name') !== -1; });
  var roleIdx = headers.findIndex(function (h) { return h.indexOf('rol') !== -1 || h.indexOf('role') !== -1 || h.indexOf('cargo') !== -1; });
  var areaIdx = headers.findIndex(function (h) { return h.indexOf('area') !== -1 || h.indexOf('departamento') !== -1; });

  if (sedeIdx === -1) sedeIdx = 0;
  if (userIdx === -1) userIdx = 1;

  var startIdx = isFirstRowData ? 0 : 1;
  var list = [];
  var seen = {};
  for (var i = startIdx; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.length) continue;
    var rawUser = String(row[userIdx] || row[1] || '').trim();
    if (!rawUser) continue;
    var rawSede = String(row[sedeIdx] || row[0] || '').trim().toUpperCase();
    var cleanSede = rawSede === 'HA' || rawSede === 'MG' ? rawSede : (rawSede.indexOf('HA') !== -1 ? 'HA' : 'MG');
    var id = cleanSede + '_' + rawUser.toLowerCase();
    if (seen[id]) continue;
    seen[id] = true;
    list.push({
      id: id,
      username: rawUser,
      nombre: (nameIdx >= 0 && row[nameIdx]) ? String(row[nameIdx]).trim() : rawUser,
      rol: (roleIdx >= 0 && row[roleIdx]) ? String(row[roleIdx]).trim() : (rawUser.toLowerCase().indexOf('admin') !== -1 ? 'Administrador' : 'Técnico'),
      sede: cleanSede,
      area: (areaIdx >= 0 && row[areaIdx]) ? String(row[areaIdx]).trim() : 'Mantenimiento'
    });
  }
  return list;
}

function ensurePermisosSheet_(ss) {
  var sheet = findSheet_(ss, ['permisos', 'permiso']);
  if (!sheet) {
    sheet = ss.insertSheet('PERMISOS');
    sheet.getRange(1, 1, 1, 4).setValues([['UserKey', 'Tareas', 'Salidas', 'UpdatedAt']]);
  }
  return sheet;
}

function savePermisosMap_(permisosMap) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensurePermisosSheet_(ss);
  var nowIso = new Date().toISOString();
  var keys = Object.keys(permisosMap || {}).sort();
  var rows = [['UserKey', 'Tareas', 'Salidas', 'UpdatedAt']];

  for (var i = 0; i < keys.length; i++) {
    var k = String(keys[i] || '').trim();
    if (!k) continue;
    var entry = permisosMap[k] || {};
    rows.push([
      k,
      entry.tareas === false ? 'FALSE' : 'TRUE',
      entry.salidas === true ? 'TRUE' : 'FALSE',
      nowIso
    ]);
  }

  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 4).setValues(rows);
  return {
    ok: true,
    updatedAt: nowIso,
    count: rows.length - 1,
    permisos: parsePermisos_(rows)
  };
}

function buildCatalogsResponse_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var artSheet = findSheet_(ss, ['articulos', 'articulo', 'items', 'repuestos']);
  var ccSheet = findSheet_(ss, ['centro costos', 'centro de costos', 'centros costos', 'ccos', 'centrocosto']);
  var procSheet = findSheet_(ss, ['procesos', 'proceso']);
  var eqSheet = findSheet_(ss, ['mantenimientos', 'mantenimiento', 'equipos']);
  var diasSheet = findSheet_(ss, ['dias', 'dia', 'frecuencia']);
  var permSheet = findSheet_(ss, ['permisos', 'permiso']);
  var pwdSheet = findSheet_(ss, ['password', 'usuarios', 'claves']);

  return {
    ok: true,
    configured: true,
    source: 'apps_script',
    updatedAt: new Date().toISOString(),
    articulos: parseArticulos_(getSheetRows_(artSheet)),
    centrosCostos: parseCentrosCostos_(getSheetRows_(ccSheet)),
    procesos: parseProcesos_(getSheetRows_(procSheet)),
    equipos: parseEquipos_(getSheetRows_(eqSheet)),
    dias: parseDias_(getSheetRows_(diasSheet)),
    permisos: parsePermisos_(getSheetRows_(permSheet)),
    usuarios: parsePublicUsers_(getSheetRows_(pwdSheet))
  };
}

function verifyPasswordLogin_(username, password) {
  var cleanUser = String(username || '').trim();
  var cleanPass = String(password || '').trim();
  if (!cleanUser || !cleanPass) {
    return { ok: false, errorReason: 'INVALID_INPUT', error: 'Usuario y contraseña requeridos.' };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var pwdSheet = findSheet_(ss, ['password', 'usuarios', 'claves']);
  var rows = getSheetRows_(pwdSheet);
  if (rows.length < 2) {
    return { ok: false, errorReason: 'USER_NOT_FOUND', error: 'Hoja PASSWORD vacía o no encontrada.' };
  }

  var firstRow = rows[0].map(function (h) { return String(h || '').trim(); });
  var isFirstRowData = firstRow[0].toUpperCase() === 'HA' || firstRow[0].toUpperCase() === 'MG';
  var headers = !isFirstRowData ? firstRow.map(function (h) { return normalizeKey_(h); }) : [];

  var sedeIdx = headers.findIndex(function (h) { return h.indexOf('sede') !== -1 || h.indexOf('planta') !== -1 || h.indexOf('sucursal') !== -1; });
  var userIdx = headers.findIndex(function (h) { return h.indexOf('usuario') !== -1 || h.indexOf('user') !== -1 || h.indexOf('login') !== -1; });
  var passIdx = headers.findIndex(function (h) { return h.indexOf('contras') !== -1 || h.indexOf('pass') !== -1 || h.indexOf('clave') !== -1; });
  var nameIdx = headers.findIndex(function (h) { return h.indexOf('nombre') !== -1 || h.indexOf('name') !== -1; });
  var roleIdx = headers.findIndex(function (h) { return h.indexOf('rol') !== -1 || h.indexOf('role') !== -1 || h.indexOf('cargo') !== -1; });
  var areaIdx = headers.findIndex(function (h) { return h.indexOf('area') !== -1 || h.indexOf('departamento') !== -1; });

  if (sedeIdx === -1) sedeIdx = 0;
  if (userIdx === -1) userIdx = 1;
  if (passIdx === -1) passIdx = 2;

  var startIdx = isFirstRowData ? 0 : 1;
  var targetLower = cleanUser.toLowerCase();
  var foundUser = false;

  for (var i = startIdx; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.length) continue;

    var rawUser = String(row[userIdx] || row[1] || '').trim();
    if (rawUser.toLowerCase() !== targetLower) continue;

    foundUser = true;
    var rawPass = String(row[passIdx] || row[2] || '').trim();
    if (rawPass === cleanPass) {
      var rawSede = String(row[sedeIdx] || row[0] || '').trim().toUpperCase();
      var cleanSede = rawSede === 'HA' || rawSede === 'MG' ? rawSede : (rawSede.indexOf('HA') !== -1 ? 'HA' : 'MG');
      return {
        ok: true,
        user: {
          id: cleanSede + '_' + rawUser.toLowerCase(),
          username: rawUser,
          nombre: (nameIdx >= 0 && row[nameIdx]) ? String(row[nameIdx]).trim() : rawUser,
          rol: (roleIdx >= 0 && row[roleIdx]) ? String(row[roleIdx]).trim() : (rawUser.toLowerCase().indexOf('admin') !== -1 ? 'Administrador' : 'Técnico'),
          sede: cleanSede,
          area: (areaIdx >= 0 && row[areaIdx]) ? String(row[areaIdx]).trim() : 'Mantenimiento'
        }
      };
    }
  }

  return {
    ok: false,
    errorReason: foundUser ? 'INVALID_PASSWORD' : 'USER_NOT_FOUND',
    error: foundUser ? 'Contraseña incorrecta.' : 'Usuario no encontrado en la hoja PASSWORD.'
  };
}

function getSheetColLetter_(zeroBasedIdx) {
  var n = zeroBasedIdx + 1;
  var out = '';
  while (n > 0) {
    var rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || 'A';
}

function getHeaderIdx_(headers, exactList, partialList, fallback) {
  var i, j, target;
  for (j = 0; j < exactList.length; j++) {
    target = normalizeKey_(exactList[j]);
    for (i = 0; i < headers.length; i++) {
      if (headers[i] === target) return i;
    }
  }
  for (j = 0; j < partialList.length; j++) {
    target = normalizeKey_(partialList[j]);
    for (i = 0; i < headers.length; i++) {
      if (headers[i].indexOf(target) !== -1) return i;
    }
  }
  return fallback;
}

function ensureSalidasSheet_(ss) {
  var sheet = findSheet_(ss, ['salidas', 'salida']);
  if (!sheet) {
    sheet = ss.insertSheet('Salidas');
    sheet.getRange(1, 1, 1, 10).setValues([[
      'IdSalidas', 'Fecha', 'Fecha Entrega', 'Supervisor', 'Código',
      'Descripción', 'Cantidad', 'Centro Costos', 'Observación', 'Estado'
    ]]);
  }
  return sheet;
}

function parseSalidas_(rows) {
  if (!rows || rows.length < 2) return [];
  var headers = rows[0].map(function (h) { return normalizeKey_(h); });
  var idxId = getHeaderIdx_(headers, ['idsalidas', 'id salidas', 'id'], ['idsalida'], 0);
  var idxFecha = getHeaderIdx_(headers, ['fecha'], ['fecha'], 1);
  var idxEntrega = getHeaderIdx_(headers, ['fecha entrega', 'fecha_entrega'], ['entrega'], -1);
  var idxSup = getHeaderIdx_(headers, ['supervisor'], ['supervisor'], 3);
  var idxCod = getHeaderIdx_(headers, ['codigo', 'cod'], ['codigo', 'ref'], -1);
  var idxDesc = getHeaderIdx_(headers, ['descripcion', 'articulo'], ['descripcion', 'articulo'], 5);
  var idxCant = getHeaderIdx_(headers, ['cantidad', 'cant'], ['cantidad', 'cant'], 6);
  var idxCC = getHeaderIdx_(headers, ['centro costos', 'centro de costos'], ['centro', 'costo'], 7);
  var idxObs = getHeaderIdx_(headers, ['observacion', 'obs'], ['observacion', 'obs'], 8);
  var idxEstado = getHeaderIdx_(headers, ['estado'], ['estado'], -1);

  var list = [];
  var nowIso = new Date().toISOString();
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    if (!row || !row.length) continue;
    var hasData = false;
    for (var c = 0; c < row.length; c++) {
      if (String(row[c] || '').trim()) { hasData = true; break; }
    }
    if (!hasData) continue;

    var idVal = String(row[idxId] || '').trim() || ('SAL-ROW-' + (i + 1));
    var qtyNum = parseFloat(String(row[idxCant] || '0').replace(',', '.'));
    var estadoVal = idxEstado >= 0 ? String(row[idxEstado] || '').trim() : '';
    list.push({
      idSalidas: idVal,
      fecha: idxFecha >= 0 ? String(row[idxFecha] || '').trim() : '',
      fechaEntrega: idxEntrega >= 0 ? String(row[idxEntrega] || '').trim() : '',
      supervisor: idxSup >= 0 ? String(row[idxSup] || '').trim() : '',
      codigo: idxCod >= 0 ? String(row[idxCod] || '').trim() : '',
      descripcion: idxDesc >= 0 ? String(row[idxDesc] || '').trim() : '',
      cantidad: isNaN(qtyNum) ? 0 : qtyNum,
      centroCostos: idxCC >= 0 ? String(row[idxCC] || '').trim() : '',
      observacion: idxObs >= 0 ? String(row[idxObs] || '').trim() : '',
      estado: estadoVal || 'En proceso',
      syncStatus: 'synced',
      updatedAt: nowIso,
      sheetRowIndex: i + 1
    });
  }
  return list;
}

function buildSalidaRow_(s, rawHeaders) {
  return rawHeaders.map(function (hdr) {
    var h = normalizeKey_(hdr);
    if (h === 'idsalidas' || h === 'id salidas' || h === 'id') return String(s.idSalidas || '');
    if (h.indexOf('entrega') !== -1) return String(s.fechaEntrega || '');
    if (h.indexOf('fecha') !== -1) return String(s.fecha || '');
    if (h.indexOf('supervisor') !== -1) return String(s.supervisor || '');
    if (h.indexOf('codigo') !== -1 || h === 'cod') return String(s.codigo || '');
    if (h.indexOf('descripcion') !== -1 || h.indexOf('articulo') !== -1) return String(s.descripcion || '');
    if (h.indexOf('cantidad') !== -1 || h === 'cant') return (s.cantidad === undefined || s.cantidad === null) ? '' : Number(s.cantidad);
    if (h.indexOf('centro') !== -1 || h.indexOf('costo') !== -1) return String(s.centroCostos || '');
    if (h.indexOf('observacion') !== -1 || h.indexOf('obs') !== -1) return String(s.observacion || '');
    if (h.indexOf('estado') !== -1) return String(s.estado || 'En proceso');
    return '';
  });
}

function saveSalidasBatch_(items) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureSalidasSheet_(ss);
  var rows = getSheetRows_(sheet);
  if (!rows.length) {
    sheet.getRange(1, 1, 1, 10).setValues([[
      'IdSalidas', 'Fecha', 'Fecha Entrega', 'Supervisor', 'Código',
      'Descripción', 'Cantidad', 'Centro Costos', 'Observación', 'Estado'
    ]]);
    rows = getSheetRows_(sheet);
  }
  var rawHeaders = rows[0].map(function (h) { return String(h || '').trim(); });
  var normHeaders = rawHeaders.map(function (h) { return normalizeKey_(h); });
  var idxId = getHeaderIdx_(normHeaders, ['idsalidas', 'id salidas', 'id'], ['idsalida'], 0);

  var existingRowById = {};
  for (var i = 1; i < rows.length; i++) {
    var existingId = String((rows[i] && rows[i][idxId]) || '').trim().toLowerCase();
    if (existingId) existingRowById[existingId] = i + 1;
  }

  var savedCount = 0;
  var updatedCount = 0;
  var input = Array.isArray(items) ? items : [];
  for (var j = 0; j < input.length; j++) {
    var s = input[j];
    if (!s || !s.idSalidas) continue;
    var rowVals = buildSalidaRow_(s, rawHeaders);
    var key = String(s.idSalidas).trim().toLowerCase();
    var targetRow = existingRowById[key];
    if (targetRow && targetRow > 1) {
      sheet.getRange(targetRow, 1, 1, rawHeaders.length).setValues([rowVals]);
      updatedCount++;
    } else {
      sheet.appendRow(rowVals);
      existingRowById[key] = sheet.getLastRow();
      savedCount++;
    }
  }

  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    savedCount: savedCount,
    updatedCount: updatedCount,
    salidas: parseSalidas_(getSheetRows_(sheet))
  };
}

function ensureTasksSheet_(ss) {
  var sheet = findSheet_(ss, ['bd tareas mtto', 'tareas mtto', 'tareas']);
  if (!sheet) {
    sheet = ss.insertSheet('BD Tareas Mtto');
    sheet.getRange(1, 1, 1, 20).setValues([[
      'ID', 'Fecha solicitud', 'Sede_Crea', 'Area_Creación', 'Area_Solicitud',
      'Quien_Solicita', 'Etapa', 'Técnico', 'Equipo', 'Mantenimiento',
      'Tipos de mantenimiento', 'Fecha Programada', 'Prioridad', 'Descripción', 'Foto',
      'Fecha Ejecución', 'Estado', 'Evidencia Fotografica', 'Duración de la actividad', 'Observación'
    ]]);
  }
  return sheet;
}

function parseTasks_(rows) {
  if (!rows || rows.length < 2) return [];
  var headers = rows[0].map(function (h) { return normalizeKey_(h); });
  var idx = function (exact, partial, fb) { return getHeaderIdx_(headers, exact, partial, fb); };
  var iId = idx(['id'], ['id'], 0);
  var iFechaSol = idx(['fecha solicitud', 'fecha_solicitud'], ['solicitud'], 1);
  var iSede = idx(['sede_crea', 'sede crea', 'sede'], ['sede'], 2);
  var iAreaCrea = idx(['area_creacion', 'area creacion'], ['area_crea', 'creacion'], 3);
  var iAreaSol = idx(['area_solicitud', 'area solicitud'], ['area_sol'], 4);
  var iQuien = idx(['quien_solicita', 'quien solicita'], ['quien'], 5);
  var iEtapa = idx(['etapa'], ['etapa'], 6);
  var iTec = idx(['tecnico'], ['tecnico'], 7);
  var iEq = idx(['equipo'], ['equipo'], 8);
  var iMtto = idx(['mantenimiento'], ['mantenimiento'], 9);
  var iTipos = idx(['tipos de mantenimiento', 'tipo de mantenimiento'], ['tipos'], 10);
  var iFechaProg = idx(['fecha programada'], ['programada'], 11);
  var iPrio = idx(['prioridad'], ['prioridad'], 12);
  var iDesc = idx(['descripcion'], ['descripcion'], 13);
  var iFoto = idx(['foto'], ['foto'], 14);
  var iFechaEjec = idx(['fecha ejecucion'], ['ejecucion'], 15);
  var iEstado = idx(['estado'], ['estado'], 16);
  var iEvid = idx(['evidencia fotografica', 'evidencia'], ['evidencia'], 17);
  var iDur = idx(['duracion de la actividad', 'duracion'], ['duracion'], 18);
  var iObs = idx(['observacion', 'obs'], ['observacion', 'obs'], 19);

  var list = [];
  var nowIso = new Date().toISOString();
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r || !r.length) continue;
    var idVal = String(r[iId] || '').trim();
    if (!idVal) continue;
    list.push({
      id: idVal,
      fechaSolicitud: iFechaSol >= 0 ? String(r[iFechaSol] || '').trim() : '',
      sedeCrea: iSede >= 0 ? String(r[iSede] || '').trim() : 'MG',
      areaCreacion: iAreaCrea >= 0 ? String(r[iAreaCrea] || '').trim() : '',
      areaSolicitud: iAreaSol >= 0 ? String(r[iAreaSol] || '').trim() : '',
      quienSolicita: iQuien >= 0 ? String(r[iQuien] || '').trim() : '',
      etapa: iEtapa >= 0 ? String(r[iEtapa] || '').trim() : 'Solicitud',
      tecnico: iTec >= 0 ? String(r[iTec] || '').trim() : '',
      equipo: iEq >= 0 ? String(r[iEq] || '').trim() : '',
      mantenimiento: iMtto >= 0 ? String(r[iMtto] || '').trim() : '',
      tiposMantenimiento: iTipos >= 0 ? String(r[iTipos] || '').trim() : '',
      fechaProgramada: iFechaProg >= 0 ? String(r[iFechaProg] || '').trim() : '',
      prioridad: iPrio >= 0 ? String(r[iPrio] || '').trim() : 'Media',
      descripcion: iDesc >= 0 ? String(r[iDesc] || '').trim() : '',
      foto: iFoto >= 0 ? String(r[iFoto] || '').trim() : '',
      fechaEjecucion: iFechaEjec >= 0 ? String(r[iFechaEjec] || '').trim() : '',
      estado: iEstado >= 0 ? String(r[iEstado] || '').trim() : 'Pendiente',
      evidenciaFotografica: iEvid >= 0 ? String(r[iEvid] || '').trim() : '',
      duracionActividad: iDur >= 0 ? String(r[iDur] || '').trim() : '',
      observacion: iObs >= 0 ? String(r[iObs] || '').trim() : '',
      syncStatus: 'synced',
      updatedAt: nowIso,
      sheetRowIndex: i + 1
    });
  }
  return list;
}

function buildTaskRow_(t, rawHeaders) {
  return rawHeaders.map(function (hdr) {
    var h = normalizeKey_(hdr);
    if (h === 'id') return String(t.id || '');
    if (h.indexOf('solicitud') !== -1 && h.indexOf('fecha') !== -1) return String(t.fechaSolicitud || '');
    if (h.indexOf('sede') !== -1) return String(t.sedeCrea || '');
    if (h.indexOf('area') !== -1 && h.indexOf('crea') !== -1) return String(t.areaCreacion || '');
    if (h.indexOf('area') !== -1 && h.indexOf('sol') !== -1) return String(t.areaSolicitud || '');
    if (h.indexOf('quien') !== -1) return String(t.quienSolicita || '');
    if (h.indexOf('etapa') !== -1) return String(t.etapa || 'Solicitud');
    if (h.indexOf('tecnico') !== -1) return String(t.tecnico || '');
    if (h.indexOf('equipo') !== -1) return String(t.equipo || '');
    if (h.indexOf('tipos') !== -1) return String(t.tiposMantenimiento || '');
    if (h.indexOf('mantenimiento') !== -1) return String(t.mantenimiento || '');
    if (h.indexOf('programada') !== -1) return String(t.fechaProgramada || '');
    if (h.indexOf('prioridad') !== -1) return String(t.prioridad || 'Media');
    if (h.indexOf('descripcion') !== -1) return String(t.descripcion || '');
    if (h.indexOf('evidencia') !== -1) return String(t.evidenciaFotografica || '');
    if (h.indexOf('foto') !== -1) return String(t.foto || '');
    if (h.indexOf('ejecucion') !== -1) return String(t.fechaEjecucion || '');
    if (h.indexOf('estado') !== -1) return String(t.estado || 'Pendiente');
    if (h.indexOf('duracion') !== -1) return String(t.duracionActividad || '');
    if (h.indexOf('observacion') !== -1 || h.indexOf('obs') !== -1) return String(t.observacion || '');
    return '';
  });
}

function saveTasksBatch_(items) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureTasksSheet_(ss);
  var rows = getSheetRows_(sheet);
  if (!rows.length) {
    sheet.getRange(1, 1, 1, 20).setValues([[
      'ID', 'Fecha solicitud', 'Sede_Crea', 'Area_Creación', 'Area_Solicitud',
      'Quien_Solicita', 'Etapa', 'Técnico', 'Equipo', 'Mantenimiento',
      'Tipos de mantenimiento', 'Fecha Programada', 'Prioridad', 'Descripción', 'Foto',
      'Fecha Ejecución', 'Estado', 'Evidencia Fotografica', 'Duración de la actividad', 'Observación'
    ]]);
    rows = getSheetRows_(sheet);
  }
  var rawHeaders = rows[0].map(function (h) { return String(h || '').trim(); });
  var normHeaders = rawHeaders.map(function (h) { return normalizeKey_(h); });
  var idxId = getHeaderIdx_(normHeaders, ['id'], ['id'], 0);

  var existingRowById = {};
  for (var i = 1; i < rows.length; i++) {
    var existingId = String((rows[i] && rows[i][idxId]) || '').trim().toLowerCase();
    if (existingId) existingRowById[existingId] = i + 1;
  }

  var savedCount = 0;
  var updatedCount = 0;
  var input = Array.isArray(items) ? items : [];
  for (var j = 0; j < input.length; j++) {
    var t = input[j];
    if (!t || !t.id) continue;
    var rowVals = buildTaskRow_(t, rawHeaders);
    var key = String(t.id).trim().toLowerCase();
    var targetRow = existingRowById[key];
    if (targetRow && targetRow > 1) {
      sheet.getRange(targetRow, 1, 1, rawHeaders.length).setValues([rowVals]);
      updatedCount++;
    } else {
      sheet.appendRow(rowVals);
      existingRowById[key] = sheet.getLastRow();
      savedCount++;
    }
  }

  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    savedCount: savedCount,
    updatedCount: updatedCount,
    tasks: parseTasks_(getSheetRows_(sheet))
  };
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = String(params.action || 'catalogs').toLowerCase();

    if (action === 'ping') {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      return jsonOutput_({
        ok: true,
        spreadsheetName: ss.getName(),
        sheets: ss.getSheets().map(function (s) { return s.getName(); }),
        timestamp: new Date().toISOString()
      });
    }

    if (!isAuthorized_(params.token)) {
      return jsonOutput_({ ok: false, error: 'No autorizado.' });
    }

    if (action === 'catalogs') {
      return jsonOutput_(buildCatalogsResponse_());
    }
    if (action === 'permissions') {
      var ssPerm = SpreadsheetApp.getActiveSpreadsheet();
      return jsonOutput_({
        ok: true,
        updatedAt: new Date().toISOString(),
        permisos: parsePermisos_(getSheetRows_(findSheet_(ssPerm, ['permisos', 'permiso']))),
        usuarios: parsePublicUsers_(getSheetRows_(findSheet_(ssPerm, ['password', 'usuarios', 'claves'])))
      });
    }
    if (action === 'salidas') {
      var ssSal = SpreadsheetApp.getActiveSpreadsheet();
      return jsonOutput_({
        ok: true,
        updatedAt: new Date().toISOString(),
        salidas: parseSalidas_(getSheetRows_(findSheet_(ssSal, ['salidas', 'salida'])))
      });
    }
    if (action === 'tasks') {
      var ssTask = SpreadsheetApp.getActiveSpreadsheet();
      return jsonOutput_({
        ok: true,
        updatedAt: new Date().toISOString(),
        tasks: parseTasks_(getSheetRows_(findSheet_(ssTask, ['bd tareas mtto', 'tareas mtto', 'tareas'])))
      });
    }

    return jsonOutput_({ ok: false, error: 'Acción GET no soportada.' });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(raw);

    if (!isAuthorized_(body.token)) {
      return jsonOutput_({ ok: false, error: 'No autorizado.' });
    }

    var action = String(body.action || '').toLowerCase();
    if (action === 'catalogs') {
      return jsonOutput_(buildCatalogsResponse_());
    }
    if (action === 'login') {
      return jsonOutput_(verifyPasswordLogin_(body.username, body.password));
    }
    if (action === 'permissions') {
      var ssP = SpreadsheetApp.getActiveSpreadsheet();
      return jsonOutput_({
        ok: true,
        updatedAt: new Date().toISOString(),
        permisos: parsePermisos_(getSheetRows_(findSheet_(ssP, ['permisos', 'permiso']))),
        usuarios: parsePublicUsers_(getSheetRows_(findSheet_(ssP, ['password', 'usuarios', 'claves'])))
      });
    }
    if (action === 'save_permissions') {
      return jsonOutput_(savePermisosMap_(body.permisos));
    }
    if (action === 'salidas') {
      var ssS = SpreadsheetApp.getActiveSpreadsheet();
      return jsonOutput_({
        ok: true,
        updatedAt: new Date().toISOString(),
        salidas: parseSalidas_(getSheetRows_(findSheet_(ssS, ['salidas', 'salida'])))
      });
    }
    if (action === 'save_salidas') {
      return jsonOutput_(saveSalidasBatch_(body.salidas));
    }
    if (action === 'tasks') {
      var ssT = SpreadsheetApp.getActiveSpreadsheet();
      return jsonOutput_({
        ok: true,
        updatedAt: new Date().toISOString(),
        tasks: parseTasks_(getSheetRows_(findSheet_(ssT, ['bd tareas mtto', 'tareas mtto', 'tareas'])))
      });
    }
    if (action === 'save_tasks') {
      return jsonOutput_(saveTasksBatch_(body.tasks));
    }

    return jsonOutput_({ ok: false, error: 'Acción POST no soportada.' });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message || err) });
  }
}
