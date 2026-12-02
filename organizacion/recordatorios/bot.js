// Recordatorios de fechas límite de GKD-2027.xlsx en el grupo de WhatsApp.
// Cada tarea se recuerda una sola vez, DIAS_ANTES días antes de su fecha límite.
// launchd lo corre cada hora; si una pasada falla, la siguiente reintenta.
//
//   node bot.js --ensayo [--hoy 2026-11-27]   muestra los mensajes sin enviarlos
//   node bot.js --vincular [--codigo]         vincula WhatsApp (QR o código de 8 letras) y revisa los números del grupo
//   node bot.js --resumen [--ensayo]          manda lo vencido sin Done y lo próximo de cada persona
//   node bot.js                               envía los recordatorios pendientes

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { JWT } from 'google-auth-library';
import QRCode from 'qrcode';
import pino from 'pino';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const CREDENCIALES = path.resolve(DIR, '../../credentials.json');
const AUTH_DIR = path.join(DIR, 'auth');
const ENVIADOS = path.join(DIR, 'enviados.json');
const QR_PNG = path.join(DIR, 'qr.png');
const DIAS_ANTES = 2;
const ZONA = 'America/Santiago';
const HORA_DESDE = 9;
const HORA_HASTA = 22;
// Si el Mac se duerme a mitad de la conexión, cortar y dejar que la próxima pasada lo reintente.
const TIEMPO_MAXIMO_MS = 3 * 60 * 1000;

const { grupo: NOMBRE_GRUPO, archivo: ARCHIVO_DRIVE, personas: PERSONAS } = JSON.parse(
  fs.readFileSync(path.join(DIR, 'personas.json'), 'utf8'),
);

const MESES = { ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5, jul: 6, ago: 7, sep: 8, oct: 9, nov: 10, dic: 11 };
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const args = process.argv.slice(2);
const ENSAYO = args.includes('--ensayo');
const VINCULAR = args.includes('--vincular');
const CON_CODIGO = args.includes('--codigo');
const RESUMEN = args.includes('--resumen');
const HOY = args.includes('--hoy') ? args[args.indexOf('--hoy') + 1] : hoyEnChile();

function log(...m) {
  console.log(new Date().toISOString(), ...m);
}

function hoyEnChile() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(new Date());
}

function sumarDias(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// "Dom 29 nov" -> "2026-11-29". La temporada parte en noviembre de 2026, así que enero-junio es 2027.
function parsearFecha(texto) {
  const m = String(texto ?? '').trim().match(/^\S+\s+(\d{1,2})\s+([a-záéí]{3})/i);
  if (!m || !(m[2].toLowerCase() in MESES)) return null;
  const mes = MESES[m[2].toLowerCase()];
  const anio = mes >= 6 ? 2026 : 2027;
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function fechaLarga(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  const mes = Object.keys(MESES)[d.getUTCMonth()];
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${mes}`;
}

function texto(celda) {
  const v = celda.value;
  if (v && typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('');
  return v == null ? '' : String(v).trim();
}

async function bajarExcel() {
  const { client_email, private_key } = JSON.parse(fs.readFileSync(CREDENCIALES, 'utf8'));
  const cliente = new JWT({
    email: client_email,
    key: private_key,
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
  });
  const res = await cliente.request({
    url: `https://www.googleapis.com/drive/v3/files/${ARCHIVO_DRIVE}?alt=media`,
    responseType: 'arraybuffer',
  });
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(Buffer.from(res.data));
  return libro;
}

function leerTareas(libro) {
  const hoja = libro.getWorksheet('Tareas');
  let filaTitulos = 0;
  const col = {};
  hoja.eachRow((fila, n) => {
    if (filaTitulos) return;
    const titulos = fila.values.map((v) => (v == null ? '' : String(v).trim()));
    if (titulos.includes('Tarea') && titulos.includes('Fecha límite')) {
      filaTitulos = n;
      titulos.forEach((t, i) => t && (col[t] = i));
    }
  });
  if (!filaTitulos) throw new Error('No encontré los títulos de la hoja Tareas');

  const tareas = [];
  for (let n = filaTitulos + 1; n <= hoja.rowCount; n++) {
    const fila = hoja.getRow(n);
    const tarea = texto(fila.getCell(col['Tarea']));
    if (!tarea) continue;
    tareas.push({
      tarea,
      responsable: texto(fila.getCell(col['Responsable'])),
      dupla: texto(fila.getCell(col['Dupla'])),
      fechaTexto: texto(fila.getCell(col['Fecha límite'])),
      fecha: parsearFecha(texto(fila.getCell(col['Fecha límite']))),
      lista:
        texto(fila.getCell(col['Done'])).toLowerCase().startsWith('s') ||
        texto(fila.getCell(col['Estado'])) === 'Listo',
    });
  }
  return tareas;
}

function leerEnviados() {
  return fs.existsSync(ENVIADOS) ? JSON.parse(fs.readFileSync(ENVIADOS, 'utf8')) : {};
}

// Pendiente = no está lista, no se ha recordado y hoy cae entre el día del aviso y la fecha límite.
// Si el Mac estuvo apagado el día del aviso, sale apenas vuelva a correr.
function pendientes(tareas, enviados) {
  return tareas.filter(
    (t) => t.fecha && !t.lista && !enviados[t.tarea] && sumarDias(t.fecha, -DIAS_ANTES) <= HOY && HOY <= t.fecha,
  );
}

function nombres(campo) {
  if (!campo || campo === '—') return [];
  if (campo === 'Los 7') return Object.keys(PERSONAS);
  return Object.keys(PERSONAS).filter((n) => new RegExp(`\\b${n}\\b`).test(campo));
}

// menciones: nombre -> { jid, etiqueta }. En ensayo la etiqueta es el nombre.
function armarMensajes(tareas, menciones) {
  const porFecha = new Map();
  for (const t of tareas) porFecha.set(t.fecha, [...(porFecha.get(t.fecha) ?? []), t]);

  return [...porFecha.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, lista]) => {
      const faltan = Math.round((new Date(fecha) - new Date(HOY)) / 86400000);
      const cuando = faltan === 0 ? 'Hoy' : faltan === 1 ? 'Mañana' : `En ${faltan} días`;
      const jids = new Set();
      const lineas = lista.map((t) => {
        const etiquetar = (n) => {
          const m = menciones[n];
          if (m?.jid) jids.add(m.jid);
          return m ? `@${m.etiqueta}` : n;
        };
        const resp = nombres(t.responsable).map(etiquetar).join(t.responsable === 'Los 7' ? ' ' : ', ');
        const dupla = nombres(t.dupla).filter((n) => !nombres(t.responsable).includes(n));
        const conDupla = dupla.length ? ` (con ${dupla.map(etiquetar).join(', ')})` : '';
        return `• ${t.tarea}\n   👉 ${resp}${conDupla}`;
      });
      const textoMsj =
        `⏰ *Recordatorio GKD*\n${cuando} (${fechaLarga(fecha)}) vence:\n\n` +
        `${lineas.join('\n\n')}\n\n` +
        `Si ya está lista, marquen *Sí* en la columna Done del Excel.`;
      return { fecha, tareas: lista, texto: textoMsj, mentions: [...jids] };
    });
}

function etiquetador(menciones, jids) {
  return (n) => {
    const m = menciones[n];
    if (m?.jid) jids.add(m.jid);
    return m ? `@${m.etiqueta}` : n;
  };
}

function fechaCorta(t) {
  return t.fecha ? fechaLarga(t.fecha).replace(/^(\S{3})\S*/, '$1') : t.fechaTexto;
}

// Dos mensajes: lo que ya venció sin Done, y la próxima fecha de cada persona.
function armarResumen(tareas, menciones) {
  const abiertas = tareas.filter((t) => !t.lista);
  const vencidas = abiertas.filter((t) => t.fecha && t.fecha <= HOY);
  const dueños = [...Object.keys(PERSONAS), 'Los 7'];
  const esDe = (t, n) => (n === 'Los 7' ? t.responsable === 'Los 7' : t.responsable !== 'Los 7' && nombres(t.responsable).includes(n));

  const jidsA = new Set();
  const etqA = etiquetador(menciones, jidsA);
  const conDupla = (t, etq) => {
    const d = nombres(t.dupla).filter((n) => !nombres(t.responsable).includes(n));
    return d.length ? ` (con ${d.map(etq).join(', ')})` : '';
  };
  const bloquesA = dueños
    .map((n) => {
      const suyas = vencidas.filter((t) => esDe(t, n)).sort((a, b) => a.fecha.localeCompare(b.fecha));
      if (!suyas.length) return null;
      const quien = n === 'Los 7' ? 'Los 7' : etqA(n);
      return `*${quien}*\n${suyas.map((t) => `• ${t.tarea} _(${fechaCorta(t)})_${conDupla(t, etqA)}`).join('\n')}`;
    })
    .filter(Boolean);
  const vencidasTexto =
    `📋 *Estado GKD al ${fechaLarga(HOY)}*\n` +
    `Estas tareas ya deberían estar listas y en el Excel no tienen Done:\n\n` +
    `${bloquesA.join('\n\n')}\n\n` +
    `Si ya están hechas, marquen *Sí* en Done. Si alguna está trabada, avisen acá.`;

  const jidsB = new Set();
  const etqB = etiquetador(menciones, jidsB);
  const proximas = [];
  const bloquesB = dueños
    .map((n) => {
      const futuras = abiertas.filter((t) => t.fecha && t.fecha > HOY && esDe(t, n));
      if (!futuras.length) return null;
      const primera = futuras.map((t) => t.fecha).sort()[0];
      const suyas = futuras.filter((t) => t.fecha === primera);
      proximas.push(...suyas);
      const quien = n === 'Los 7' ? 'Los 7' : etqB(n);
      return `*${quien}* · ${fechaLarga(primera)}\n${suyas.map((t) => `• ${t.tarea}${conDupla(t, etqB)}`).join('\n')}`;
    })
    .filter(Boolean);
  const proximasTexto = `🔜 *Lo próximo de cada uno*\n\n${bloquesB.join('\n\n')}`;

  return {
    mensajes: [
      { texto: vencidasTexto, mentions: [...jidsA] },
      { texto: proximasTexto, mentions: [...jidsB] },
    ],
    // Cuentan como recordadas las vencidas y las próximas cuyo aviso normal ya habría salido.
    recordadas: [...vencidas, ...proximas.filter((t) => sumarDias(t.fecha, -DIAS_ANTES) <= HOY)],
  };
}

function conectar() {
  return new Promise(async (resolve, reject) => {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestWaWebVersion().catch(() => fetchLatestBaileysVersion());
    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: Browsers.macOS('Desktop'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    sock.ev.on('creds.update', saveCreds);
    let abierto = false;
    let codigoPedido = false;
    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        if (!VINCULAR) {
          sock.end();
          return reject(new Error('WhatsApp no está vinculado. Corre: node bot.js --vincular'));
        }
        if (CON_CODIGO) {
          if (codigoPedido) return;
          codigoPedido = true;
          const codigo = await sock.requestPairingCode(PERSONAS.Nico);
          log(`Código: ${codigo}. WhatsApp > Dispositivos vinculados > Vincular un dispositivo > Vincular con número de teléfono`);
          return;
        }
        await QRCode.toFile(QR_PNG, qr, { width: 480 });
        execFile('open', [QR_PNG]);
        log('Escanea qr.png: WhatsApp > Dispositivos vinculados > Vincular un dispositivo');
      }
      if (connection === 'open') {
        if (fs.existsSync(QR_PNG)) fs.unlinkSync(QR_PNG);
        abierto = true;
        resolve(sock);
      }
      if (connection === 'close' && !abierto) {
        const codigo = lastDisconnect?.error?.output?.statusCode;
        if (codigo === DisconnectReason.restartRequired) return conectar().then(resolve, reject);
        if (codigo === DisconnectReason.loggedOut) {
          fs.rmSync(AUTH_DIR, { recursive: true, force: true });
          return reject(new Error('WhatsApp cerró la sesión. Corre: node bot.js --vincular'));
        }
        reject(new Error(`Conexión cerrada (${codigo ?? 'sin código'})`));
      }
    });
  });
}

async function buscarGrupo(sock) {
  const grupos = Object.values(await sock.groupFetchAllParticipating());
  const grupo = grupos.find((g) => g.subject.trim() === NOMBRE_GRUPO);
  if (!grupo) throw new Error(`No encontré el grupo "${NOMBRE_GRUPO}"`);

  const numero = (jid) => jid?.split('@')[0].split(':')[0];
  const menciones = {};
  const faltan = [];
  for (const [nombre, tel] of Object.entries(PERSONAS)) {
    const p = grupo.participants.find(
      (x) => [x.phoneNumber, x.jid, x.id].some((j) => j?.endsWith('@s.whatsapp.net') && numero(j) === tel),
    );
    if (p) menciones[nombre] = { jid: p.id, etiqueta: numero(p.id) };
    else faltan.push(`${nombre} (+${tel})`);
  }
  return { grupo, menciones, faltan };
}

async function cerrar(sock) {
  await new Promise((r) => setTimeout(r, 4000));
  sock.end();
}

async function main() {
  if (VINCULAR) {
    const sock = await conectar();
    const { grupo, menciones, faltan } = await buscarGrupo(sock);
    log(`Vinculado. Grupo "${grupo.subject}" con ${grupo.participants.length} participantes.`);
    log(`Puedo etiquetar a: ${Object.keys(menciones).join(', ') || 'nadie'}`);
    if (faltan.length) {
      log(`No encontré en el grupo a: ${faltan.join(', ')}. Números del grupo:`);
      grupo.participants.forEach((p) => log('  ', p.phoneNumber ?? p.jid ?? p.id));
    }
    await cerrar(sock);
    return;
  }

  const tareas = leerTareas(await bajarExcel());
  const enviados = leerEnviados();

  if (RESUMEN) {
    if (ENSAYO) {
      const menciones = Object.fromEntries(Object.keys(PERSONAS).map((n) => [n, { etiqueta: n }]));
      for (const m of armarResumen(tareas, menciones).mensajes) console.log(`\n${m.texto}\n${'-'.repeat(40)}`);
      return;
    }
    const sock = await conectar();
    try {
      const { grupo, menciones } = await buscarGrupo(sock);
      const { mensajes, recordadas } = armarResumen(tareas, menciones);
      for (const m of mensajes) await sock.sendMessage(grupo.id, { text: m.texto, mentions: m.mentions });
      const ahora = new Date().toISOString();
      recordadas.forEach((t) => (enviados[t.tarea] ??= ahora));
      fs.writeFileSync(ENVIADOS, JSON.stringify(enviados, null, 2));
      log(`Resumen enviado. ${recordadas.length} tareas quedan como recordadas.`);
    } finally {
      await cerrar(sock);
    }
    return;
  }

  const lista = pendientes(tareas, enviados);
  log(`Hoy ${HOY}: ${tareas.length} tareas, ${lista.length} por recordar.`);
  if (!lista.length) return;

  const hora = Number(new Intl.DateTimeFormat('en-US', { timeZone: ZONA, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  if (!ENSAYO && (hora < HORA_DESDE || hora >= HORA_HASTA)) {
    log(`Fuera del horario de envío (${HORA_DESDE}:00 a ${HORA_HASTA}:00). Queda para la próxima.`);
    return;
  }

  if (ENSAYO) {
    const menciones = Object.fromEntries(Object.keys(PERSONAS).map((n) => [n, { etiqueta: n }]));
    for (const m of armarMensajes(lista, menciones)) console.log(`\n${m.texto}\n${'-'.repeat(40)}`);
    return;
  }

  const sock = await conectar();
  try {
    const { grupo, menciones, faltan } = await buscarGrupo(sock);
    if (faltan.length) log(`Sin etiqueta (no están en el grupo): ${faltan.join(', ')}`);
    for (const m of armarMensajes(lista, menciones)) {
      await sock.sendMessage(grupo.id, { text: m.texto, mentions: m.mentions });
      const ahora = new Date().toISOString();
      m.tareas.forEach((t) => (enviados[t.tarea] = ahora));
      fs.writeFileSync(ENVIADOS, JSON.stringify(enviados, null, 2));
      log(`Enviado: ${m.tareas.length} tareas que vencen el ${m.fecha}`);
    }
  } finally {
    await cerrar(sock);
  }
}

if (!VINCULAR) {
  setTimeout(() => {
    log('ERROR', 'Se demoró demasiado. Se reintenta en la próxima pasada.');
    process.exit(1);
  }, TIEMPO_MAXIMO_MS).unref();
}

main().then(
  () => process.exit(0),
  (e) => {
    log('ERROR', e.message);
    process.exit(1);
  },
);
