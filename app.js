(function () {
'use strict';

var $ = function (s, r) { return (r || document).querySelector(s); };
var tickets = [];
var memOnly = false;
/* couleurs de la charte LHCA 2026 : [haut, bas, couleur du texte] */
var COLORS = [['#324A7A', '#273961', '#fff'], ['#C2294B', '#AE1E3E', '#fff'], ['#2A92CC', '#1E7FB5', '#fff'], ['#8F5A40', '#7A4A33', '#fff'],
  ['#4D5A73', '#3E4A61', '#fff'], ['#F7C52E', '#F2B705', '#1F2A44'], ['#FFF8F0', '#FBF1E6', '#1F2A44']];
var STOP = '1100011101011';
var MONTHS = { janvier: 1, 'février': 2, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, 'août': 8, aout: 8,
  septembre: 9, octobre: 10, novembre: 11, 'décembre': 12, decembre: 12 };

/* ---------- stockage (IndexedDB) ---------- */
var dbp = null;
function openDB() {
  if (dbp) return dbp;
  dbp = new Promise(function (res, rej) {
    try {
      var r = indexedDB.open('billetterie', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('tickets', { keyPath: 'id' }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    } catch (e) { rej(e); }
  });
  return dbp;
}
function tx(mode, fn) {
  return openDB().then(function (db) {
    return new Promise(function (res, rej) {
      var t = db.transaction('tickets', mode);
      var out = fn(t.objectStore('tickets'));
      t.oncomplete = function () { res(out && out.result); };
      t.onerror = function () { rej(t.error); };
    });
  });
}
function loadAll() {
  return tx('readonly', function (s) { return s.getAll(); }).then(function (r) { tickets = r || []; })
    .catch(function () { memOnly = true; tickets = []; });
}
function saveT(t) {
  var i = tickets.findIndex(function (x) { return x.id === t.id; });
  if (i >= 0) tickets[i] = t; else tickets.push(t);
  if (memOnly) return Promise.resolve();
  return tx('readwrite', function (s) { return s.put(t); }).catch(function () { memOnly = true; showBanner(); });
}
function delT(id) {
  tickets = tickets.filter(function (x) { return x.id !== id; });
  if (memOnly) return Promise.resolve();
  return tx('readwrite', function (s) { return s.delete(id); }).catch(function () {});
}

/* ---------- utilitaires ---------- */
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function sentence(s) {
  s = (s || '').trim();
  if (s.length > 3 && s === s.toUpperCase()) { s = s.toLowerCase(); s = s.charAt(0).toUpperCase() + s.slice(1); }
  return s;
}
function titleCase(s) {
  return (s || '').toLowerCase().replace(/(^|[\s'-])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); });
}
function toast(msg) {
  var t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 3200);
}
function busy(on, text) { $('#busy').hidden = !on; if (text) $('#busyText').textContent = text; }
function showBanner() {
  var b = $('#banner');
  if (memOnly) { b.hidden = false; b.textContent = 'Le stockage de ton iPhone est indisponible : les billets seront perdus à la fermeture de l’appli.'; }
  else b.hidden = true;
}
function nextTick() { return new Promise(function (r) { setTimeout(r, 0); }); }

/* ---------- dates ---------- */
function parseFrDate(text) {
  var m = /(\d{1,2})\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\s+(\d{4})(?:[^\d]{0,12}?(\d{1,2})\s*[h:]\s*(\d{2})?)?/i.exec(text || '');
  if (!m) return null;
  var mo = MONTHS[m[2].toLowerCase()];
  if (!mo) return null;
  var hh = m[4] ? +m[4] : 20, mm = m[5] ? +m[5] : 0;
  if (!m[4]) hh = 0;
  return m[3] + '-' + pad(mo) + '-' + pad(+m[1]) + 'T' + pad(hh) + ':' + pad(mm);
}
function isPast(t) { return !!t.date && (new Date(t.date).getTime() + 6 * 3600e3 < Date.now()); }
function fmtDate(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d)) return '';
  var s = d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return s + ' · ' + d.getHours() + 'h' + pad(d.getMinutes());
}
function shortDate(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' · ' + d.getHours() + 'h' + pad(d.getMinutes());
}
function ordered() {
  var up = [], und = [], past = [];
  tickets.forEach(function (t) { (isPast(t) ? past : (t.date ? up : und)).push(t); });
  up.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.created - b.created; });
  und.sort(function (a, b) { return a.created - b.created; });
  past.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  return up.concat(und, past);
}

/* ---------- codes-barres : rendu ---------- */
function c128Modules(text) {
  var T = window.C128_TABLE, vals = [], start, i;
  if (/^\d+$/.test(text) && text.length % 2 === 0) {
    start = 105;
    for (i = 0; i < text.length; i += 2) vals.push(+text.substr(i, 2));
  } else {
    start = 104;
    for (i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i) - 32;
      if (c < 0 || c > 95) return null;
      vals.push(c);
    }
  }
  var sum = start;
  vals.forEach(function (v, k) { sum += v * (k + 1); });
  var seq = [start].concat(vals, [sum % 103]);
  return seq.map(function (v) { return T[v]; }).join('') + STOP;
}
function c128Svg(text) {
  var m = c128Modules(text);
  if (!m) return null;
  var q = 10, rects = '', i = 0;
  while (i < m.length) {
    if (m.charAt(i) === '1') {
      var j = i;
      while (j < m.length && m.charAt(j) === '1') j++;
      rects += '<rect x="' + (i + q) + '" y="0" width="' + (j - i) + '" height="100"/>';
      i = j;
    } else i++;
  }
  var w = m.length + 2 * q;
  return '<svg viewBox="0 0 ' + w + ' 100" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Code-barres"><rect width="' + w + '" height="100" fill="#fff"/><g fill="#000">' + rects + '</g></svg>';
}
function qrSvg(text) {
  var qr = window.qrcode(0, 'M');
  qr.addData(text); qr.make();
  var n = qr.getModuleCount(), q = 4, rects = '';
  for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
    if (qr.isDark(r, c)) rects += '<rect x="' + (c + q) + '" y="' + (r + q) + '" width="1" height="1"/>';
  }
  var w = n + 2 * q;
  return '<svg viewBox="0 0 ' + w + ' ' + w + '" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="' + w + '" height="' + w + '" fill="#fff"/><g fill="#000">' + rects + '</g></svg>';
}
function codeHtml(t) {
  var c = t.code;
  if (!c || !c.text) {
    return '<div class="none">Code non lu. Touche « Modifier » pour le saisir, ou ouvre « Voir le billet complet ».</div>';
  }
  var svg = null;
  try {
    if (c.type === 'c128') svg = c128Svg(c.text);
    else if (c.type === 'qr') svg = qrSvg(c.text);
  } catch (e) { svg = null; }
  if (svg) {
    return '<div class="' + (c.type === 'qr' ? 'qr' : 'c128') + '">' + svg + '</div><div class="num">' + esc(c.text) + '</div>';
  }
  return '<img class="alt" alt="Billet" src="' + t.img + '"><div class="num">' + esc(c.text) + '</div>';
}

/* ---------- affichage ---------- */
function pal(t) { return COLORS[(t.color || 0) % COLORS.length]; }
function isLight(t) { return pal(t)[2] !== '#fff'; }
function bg(t) { var c = pal(t); return 'background:linear-gradient(165deg,' + c[0] + ',' + c[1] + ');color:' + c[2]; }
function field(label, value, cls) {
  return value ? '<div class="' + (cls || '') + '"><span class="lab">' + esc(label) + '</span><span class="val">' + esc(value) + '</span></div>' : '';
}
function cardHtml(t) {
  var past = isPast(t);
  return '<button class="card' + (past ? ' past' : '') + (isLight(t) ? ' light' : '') + '" style="' + bg(t) + '" data-open="' + t.id + '">' +
    '<div class="head"><div class="t">' + esc(t.title || 'Billet') + '</div><div class="row2"><span class="n">' + esc(t.name) + '</span><span class="d">' + esc(shortDate(t.date)) + '</span></div></div>' +
    '<div class="meta">' + field('Place', t.place) +
    (past ? '<span class="tag">Passé</span>' : (t.code && t.code.text ? '' : '<span class="tag">Code non lu</span>')) + '</div></button>';
}

var WALLET = '<svg class="wallet" viewBox="120 150 785 745" aria-hidden="true">' +
  '<rect x="182" y="170" width="660" height="440" rx="60" fill="#7A4A33"/><rect x="222" y="214" width="170" height="24" rx="12" fill="#fff" opacity=".55"/>' +
  '<rect x="182" y="272" width="660" height="440" rx="60" fill="#F2B705"/><rect x="222" y="316" width="170" height="24" rx="12" fill="#1F2A44" opacity=".4"/>' +
  '<rect x="182" y="374" width="660" height="440" rx="60" fill="#1E7FB5"/><rect x="222" y="418" width="170" height="24" rx="12" fill="#fff" opacity=".6"/>' +
  '<path d="M122 640 Q122 580 182 580 H842 Q902 580 902 640 V800 Q902 884 818 884 H206 Q122 884 122 800 Z" fill="#FBF1E6"/>' +
  '<path d="M176 640 H848" stroke="#7A4A33" stroke-opacity=".38" stroke-width="7" stroke-linecap="round" stroke-dasharray="2 22"/>' +
  '<rect x="742" y="690" width="160" height="104" rx="52" fill="#7A4A33"/><circle cx="822" cy="742" r="20" fill="#FBF1E6"/></svg>';
function pocketHtml(n) {
  return '<div class="pocket"><span class="count">' + n + (n > 1 ? ' billets' : ' billet') + '</span><span class="tab"></span></div>';
}

function render() {
  var list = $('#list');
  showBanner();
  if (!tickets.length) {
    list.innerHTML = '<div class="empty">' + WALLET + '<h2>Aucun billet</h2><p>Importe le PDF d’un billet, ou une capture d’écran.</p><button class="btn" data-act="add">Ajouter un billet</button></div>';
    return;
  }
  var all = ordered(), up = all.filter(function (t) { return !isPast(t); }), past = all.filter(isPast);
  var html = '';
  if (up.length) html += '<div class="stack">' + up.map(cardHtml).join('') + pocketHtml(up.length) + '</div>';
  if (past.length) html += '<div class="section">Billets passés</div><div class="stack">' + past.map(cardHtml).join('') + '</div>';
  list.innerHTML = html;
}

var lock = null;
function keepAwake(on) {
  try {
    if (on && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { lock = l; }).catch(function () {});
    else if (!on && lock) { lock.release(); lock = null; }
  } catch (e) {}
}
function closeSheet() { $('#sheetHost').innerHTML = ''; keepAwake(false); }
function sheet(inner) {
  $('#sheetHost').innerHTML = '<div class="shade" data-shade="1"><div class="sheet"><div class="grab"></div>' + inner + '</div></div>';
}
function closeDetail() {
  var d = $('#detail');
  if (!d) { closeSheet(); return; }
  keepAwake(false);
  d.style.transform = ''; d.style.transition = '';
  d.classList.add('out');
  setTimeout(function () { var h = $('#sheetHost'); if (h && h.contains(d)) h.innerHTML = ''; }, 230);
}

function openDetail(id) {
  var t = tickets.find(function (x) { return x.id === id; });
  if (!t) return;
  $('#sheetHost').innerHTML = '<div class="detail" id="detail"><div class="dbar"><button data-act="closeDetail">Terminé</button></div>' +
    '<div class="pass"><div class="inner" id="inner">' +
    '<div class="face front' + (isLight(t) ? ' light' : '') + '" style="' + bg(t) + '"><div class="top2"><div class="t">' + esc(t.title || 'Billet') + '</div>' +
    '<button class="info" data-act="flip" aria-label="Plus d’infos">i</button></div>' +
    '<div class="fields">' + field('Date', t.date ? fmtDate(t.date) : '', 'wide') + field('Place', t.place) + field('Nom', t.name) + '</div>' +
    '<div class="codebox">' + codeHtml(t) + '</div></div>' +
    '<div class="face back"><h4>' + esc(t.title || 'Billet') + '</h4><div class="group">' +
    '<button class="row" data-act="full" data-id="' + t.id + '">Voir le billet complet</button>' +
    (t.pdf ? '<button class="row" data-act="pdf" data-id="' + t.id + '">Ouvrir ou imprimer le PDF<small>Le fichier d’origine, tel que reçu</small></button>' : '') +
    '<button class="row" data-act="edit" data-id="' + t.id + '">Modifier</button>' +
    '<button class="row red" data-act="del" data-id="' + t.id + '">Supprimer</button></div>' +
    '<button class="cancel" data-act="flip">Retour au billet</button></div></div></div>' +
    '<p class="tip">L’écran reste allumé. Monte la luminosité avant le contrôle.</p></div>';
  keepAwake(true);
  var d = $('#detail'), y0 = null, dy = 0;
  d.addEventListener('touchstart', function (e) { y0 = d.scrollTop <= 0 ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  d.addEventListener('touchmove', function (e) {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0) { d.style.transition = 'none'; d.style.transform = 'translateY(' + (dy * 0.9) + 'px)'; }
  }, { passive: true });
  d.addEventListener('touchend', function () {
    if (y0 === null) return;
    if (dy > 110) closeDetail(); else { d.style.transition = 'transform .25s'; d.style.transform = ''; }
    y0 = null;
  }, { passive: true });
}

async function openPdf(id) {
  var t = tickets.find(function (x) { return x.id === id; });
  if (!t || !t.pdf) return;
  try {
    var blob = await (await fetch(t.pdf)).blob();
    var file = new File([blob], t.pdfName || 'billet.pdf', { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    var u = URL.createObjectURL(blob);
    if (!window.open(u, '_blank')) location.href = u;
  } catch (e) { if (e && e.name === 'AbortError') return; toast('Impossible d’ouvrir le PDF'); }
}
function fileToDataUrl(file) {
  return new Promise(function (res, rej) {
    var r = new FileReader();
    r.onload = function () { res(r.result); };
    r.onerror = function () { rej(r.error); };
    r.readAsDataURL(file);
  });
}

function viewFull(id) {
  var t = tickets.find(function (x) { return x.id === id; });
  if (!t || !t.img) return;
  var v = document.createElement('div');
  v.className = 'viewer'; v.id = 'viewer';
  v.innerHTML = '<button data-act="closeViewer">Fermer</button><img alt="Billet complet" src="' + t.img + '">';
  document.body.appendChild(v);
}

function editSheet(id) {
  var t = id ? tickets.find(function (x) { return x.id === id; }) : null;
  t = t || { title: '', name: '', place: '', date: '', code: { type: 'c128', text: '' } };
  var c = t.code || { type: 'c128', text: '' };
  var type = c.type === 'qr' ? 'qr' : 'c128';
  sheet('<h3>' + (id ? 'Modifier' : 'Nouveau billet') + '</h3>' +
    '<label class="field"><span>Titre</span><input id="fTitle" value="' + esc(t.title) + '"></label>' +
    '<div class="two"><label class="field"><span>Nom (facultatif)</span><input id="fName" value="' + esc(t.name) + '"></label>' +
    '<label class="field"><span>Place</span><input id="fPlace" value="' + esc(t.place) + '"></label></div>' +
    '<label class="field"><span>Date et heure</span><input id="fDate" type="datetime-local" value="' + esc(t.date || '') + '"></label>' +
    '<div class="two"><label class="field"><span>Type de code</span><select id="fType"><option value="c128"' + (type === 'c128' ? ' selected' : '') + '>Code 128</option><option value="qr"' + (type === 'qr' ? ' selected' : '') + '>QR code</option></select></label>' +
    '<label class="field"><span>Valeur du code</span><input id="fCode" value="' + esc(c.text) + '" autocapitalize="off" autocomplete="off"></label></div>' +
    '<button class="btn" data-act="saveEdit" data-id="' + (id || '') + '">Enregistrer</button>' +
    '<button class="cancel" data-act="closeSheet">Annuler</button>');
}

function saveEdit(id) {
  var old = id ? tickets.find(function (x) { return x.id === id; }) : null;
  var text = $('#fCode').value.trim();
  var t = old || { id: uid(), created: Date.now(), color: Math.floor(Math.random() * COLORS.length), img: '' };
  t.title = $('#fTitle').value.trim() || 'Billet';
  t.name = $('#fName').value.trim();
  t.place = $('#fPlace').value.trim();
  t.date = $('#fDate').value || '';
  t.code = text ? { type: $('#fType').value, text: text } : null;
  saveT(t).then(function () { closeSheet(); render(); if (id) openDetail(id); else toast('Billet ajouté'); });
}

function menuSheet() {
  sheet('<h3>Billetterie</h3>' +
    '<div class="group"><button class="row" data-act="backup">Sauvegarder mes billets<small>Crée un fichier à garder (Fichiers, iCloud)</small></button>' +
    '<button class="row" data-act="restore">Restaurer une sauvegarde<small>Recharge un fichier de sauvegarde</small></button></div>' +
    '<button class="cancel" data-act="closeSheet">Fermer</button>');
}
function addSheet() {
  sheet('<h3>Ajouter un billet</h3>' +
    '<div class="group"><button class="row" data-act="pick">Importer un PDF ou une image<small>Le code-barres est lu automatiquement</small></button>' +
    '<button class="row" data-act="manual">Saisir à la main<small>Titre, place, numéro du code</small></button></div>' +
    '<button class="cancel" data-act="closeSheet">Annuler</button>');
}

/* ---------- lecture des codes ---------- */
var HINTS = null;
function hints() {
  if (HINTS) return HINTS;
  var Z = window.ZXing, f = Z.BarcodeFormat;
  HINTS = new Map();
  HINTS.set(Z.DecodeHintType.POSSIBLE_FORMATS, [f.CODE_128, f.QR_CODE, f.CODE_39, f.EAN_13, f.ITF, f.PDF_417, f.DATA_MATRIX, f.AZTEC]);
  HINTS.set(Z.DecodeHintType.TRY_HARDER, true);
  return HINTS;
}
function tryDecode(canvas) {
  var Z = window.ZXing;
  try {
    var src = new Z.HTMLCanvasElementLuminanceSource(canvas);
    var bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(src));
    var r = new Z.MultiFormatReader().decode(bmp, hints());
    return { text: r.getText(), fmt: Z.BarcodeFormat[r.getBarcodeFormat()] };
  } catch (e) { return null; }
}
var TILES = [[0, 0, 1, 1], [0, 0, .55, 1], [.45, 0, .55, 1], [0, 0, 1, .55], [0, .45, 1, .55],
  [0, 0, .55, .55], [.45, 0, .55, .55], [0, .45, .55, .55], [.45, .45, .55, .55],
  [.33, 0, .67, .6], [.33, .3, .67, .7], [.6, .2, .4, .5], [.6, .35, .4, .45]];
async function decodeAll(canvas) {
  var found = {};
  var W = canvas.width, H = canvas.height;
  for (var k = 0; k < TILES.length; k++) {
    var t = TILES[k], x = Math.round(t[0] * W), y = Math.round(t[1] * H), w = Math.round(t[2] * W), h = Math.round(t[3] * H);
    var c = canvas;
    if (k > 0) {
      c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
    }
    var r = tryDecode(c);
    if (r) { var key = r.fmt + '|' + r.text; found[key] = found[key] || { fmt: r.fmt, text: r.text, n: 0 }; found[key].n++; }
    await nextTick();
  }
  var arr = Object.keys(found).map(function (k) { return found[k]; });
  if (!arr.length) return null;
  arr.sort(function (a, b) { return b.n - a.n; });
  return arr[0];
}
function codeFrom(r) {
  if (!r) return null;
  var type = r.fmt === 'CODE_128' ? 'c128' : r.fmt === 'QR_CODE' ? 'qr' : 'other';
  return { type: type, text: r.text, fmt: r.fmt };
}
function thumb(canvas) {
  var w = Math.min(1200, canvas.width), h = Math.round(canvas.height * w / canvas.width);
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(canvas, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.85);
}

/* ---------- lecture du texte du PDF ---------- */
function parseMeta(items) {
  var strs = items.map(function (i) { return i.str; });
  var joined = strs.join('\n');
  var best = null, bh = 0;
  items.forEach(function (i) {
    var s = (i.str || '').trim();
    var h = i.height || Math.hypot(i.transform[2], i.transform[3]);
    if (/[A-Za-zÀ-ÿ]{3,}/.test(s) && h > bh) { bh = h; best = s; }
  });
  var meta = { title: best ? sentence(best) : '', date: null, place: '', name: '' };
  var vm = /Valable le\s*:?\s*([^\n]+)/i.exec(joined);
  meta.date = parseFrDate(vm ? vm[1] : joined);
  var pm = /PLACE\s*\n?\s*((?:[A-Z]{1,3}\s*-\s*)?\d{1,3}[A-Z]?)\b/.exec(joined) || /\b([A-Z])\s*-\s*(\d{1,3})\b/.exec(joined);
  if (pm) meta.place = (pm[2] ? pm[1] + '-' + pm[2] : pm[1]).replace(/\s+/g, '');
  var ti = -1;
  for (var i = 0; i < strs.length; i++) { if (/^\s*Tarif/i.test(strs[i])) { ti = i; break; } }
  if (ti >= 0) {
    var names = [];
    for (var j = ti + 1; j < strs.length && names.length < 2; j++) {
      var s2 = strs[j].trim();
      if (/^[A-ZÀ-Ý][A-ZÀ-Ý' -]{2,40}$/.test(s2) && /\s/.test(s2)) names.push(s2);
    }
    if (names.length) meta.name = titleCase(names[names.length - 1]);
  }
  return meta;
}

/* ---------- import ---------- */
async function importPdf(file) {
  var pdfjs = window.pdfjsLib;
  pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  var buf = await file.arrayBuffer();
  var pdf = await pdfjs.getDocument({ data: buf }).promise;
  var pages = [];
  for (var p = 1; p <= pdf.numPages; p++) {
    busy(true, 'Lecture de la page ' + p + ' sur ' + pdf.numPages);
    await nextTick();
    var page = await pdf.getPage(p);
    var v1 = page.getViewport({ scale: 1 });
    var scale = Math.max(2, Math.min(3, 2800 / Math.max(v1.width, v1.height)));
    var vp = page.getViewport({ scale: scale });
    var c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    var tc = await page.getTextContent();
    var meta = parseMeta(tc.items);
    var res = await decodeAll(c);
    pages.push({ meta: meta, code: codeFrom(res), img: thumb(c) });
  }
  var withCode = pages.filter(function (x) { return x.code; });
  var use = withCode.length ? withCode : pages;
  return use.map(function (x) {
    return { title: x.meta.title || file.name.replace(/\.pdf$/i, ''), name: x.meta.name, place: x.meta.place, date: x.meta.date || '', code: x.code, img: x.img };
  });
}
function loadImage(file) {
  return new Promise(function (res, rej) {
    var u = URL.createObjectURL(file), im = new Image();
    im.onload = function () { URL.revokeObjectURL(u); res(im); };
    im.onerror = function () { rej(new Error('image')); };
    im.src = u;
  });
}
async function importImage(file) {
  var im = await loadImage(file);
  var k = Math.min(1, 2600 / Math.max(im.naturalWidth, im.naturalHeight));
  var c = document.createElement('canvas');
  c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
  busy(true, 'Lecture du code');
  var res = await decodeAll(c);
  return [{ title: sentence(file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ')) || 'Billet', name: '', place: '', date: '', code: codeFrom(res), img: thumb(c) }];
}
async function importFiles(files) {
  var added = 0, unread = 0;
  busy(true, 'Lecture du billet');
  try {
    for (var i = 0; i < files.length; i++) {
      var f = files[i], list;
      var isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name), pdfUrl = null;
      try {
        if (isPdf) pdfUrl = await fileToDataUrl(f);
        list = isPdf ? await importPdf(f) : await importImage(f);
      } catch (e) { toast('Impossible de lire « ' + f.name + ' »'); continue; }
      for (var j = 0; j < list.length; j++) {
        var r = list[j];
        var dup = r.code && tickets.some(function (t) { return t.code && t.code.text === r.code.text; });
        if (dup) continue;
        var t = { id: uid(), created: Date.now() + added, color: tickets.length + added, title: r.title, name: r.name, place: r.place, date: r.date, code: r.code, img: r.img };
        if (pdfUrl) { t.pdf = pdfUrl; t.pdfName = f.name; }
        await saveT(t);
        added++;
        if (!r.code) unread++;
      }
    }
  } finally { busy(false); }
  render();
  if (added) toast(added + (added > 1 ? ' billets ajoutés' : ' billet ajouté') + (unread ? ' (code non lu : ' + unread + ')' : ''));
  else toast('Aucun nouveau billet (déjà présent ou illisible)');
}

/* ---------- sauvegarde ---------- */
async function backup() {
  var blob = new Blob([JSON.stringify({ app: 'billetterie', v: 1, tickets: tickets })], { type: 'application/json' });
  var d = new Date();
  var name = 'billetterie-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json';
  try {
    var file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Sauvegarde Billetterie' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
async function restore(file) {
  try {
    var data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.tickets)) throw new Error('format');
    var n = 0;
    for (var i = 0; i < data.tickets.length; i++) {
      var t = data.tickets[i];
      if (!t || !t.id) continue;
      if (tickets.some(function (x) { return x.id === t.id; })) continue;
      await saveT(t); n++;
    }
    render(); toast(n + (n > 1 ? ' billets restaurés' : ' billet restauré'));
  } catch (e) { toast('Fichier de sauvegarde illisible'); }
}

/* ---------- évènements ---------- */
document.addEventListener('click', function (e) {
  var el = e.target.closest('[data-open],[data-act],[data-shade]');
  if (!el) return;
  if (el.dataset.shade && e.target === el) { closeSheet(); return; }
  if (el.dataset.open) { openDetail(el.dataset.open); return; }
  var act = el.dataset.act, id = el.dataset.id;
  if (act === 'add') addSheet();
  else if (act === 'closeSheet') closeSheet();
  else if (act === 'closeDetail') closeDetail();
  else if (act === 'flip') { var inn = $('#inner'); if (inn) inn.classList.toggle('flipped'); }
  else if (act === 'pick') { closeSheet(); $('#fileIn').click(); }
  else if (act === 'manual') editSheet(null);
  else if (act === 'full') viewFull(id);
  else if (act === 'pdf') openPdf(id);
  else if (act === 'closeViewer') { var v = $('#viewer'); if (v) v.remove(); }
  else if (act === 'edit') editSheet(id);
  else if (act === 'saveEdit') saveEdit(id || null);
  else if (act === 'del') {
    if (window.confirm('Supprimer ce billet ?')) delT(id).then(function () { closeSheet(); render(); toast('Billet supprimé'); });
  }
  else if (act === 'backup') { closeSheet(); backup(); }
  else if (act === 'restore') { closeSheet(); $('#jsonIn').click(); }
});
$('#btnAdd').addEventListener('click', addSheet);
$('#btnMenu').addEventListener('click', menuSheet);
$('#fileIn').addEventListener('change', function (e) {
  var f = Array.prototype.slice.call(e.target.files); e.target.value = '';
  if (f.length) importFiles(f);
});
$('#jsonIn').addEventListener('change', function (e) {
  var f = e.target.files[0]; e.target.value = '';
  if (f) restore(f);
});

/* ---------- démarrage ---------- */
loadAll().then(function () {
  render();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
}
window.__billetterie = { importFiles: importFiles, tickets: function () { return tickets; }, render: render, open: openDetail };
})();
