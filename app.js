'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const vista = $('#vista'), nav = $('#nav'), dlg = $('#dlg'), audio = $('#audio');
const N = window.Nativo || null;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nuovoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const STATI = { studio: 'Da studiare', prova: 'In prova', pronto: 'Pronto' };
const mmss = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const durata = t => { const m = /^\s*(\d{1,3})(?:[:.](\d{1,2}))?\s*$/.exec(t || ''); return m ? +m[1] * 60 + +(m[2] || 0) : 0; };

/* ---------- archivio ---------- */
let db;
const apriDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('quartacorda', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('brani', { keyPath: 'id' });
    r.result.createObjectStore('scalette', { keyPath: 'id' });
    r.result.createObjectStore('file'); // chiavi: "<id>:audio" e "<id>:tab"
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const op = (st, modo, f) => new Promise((ok, no) => {
  const t = db.transaction(st, modo), q = f(t.objectStore(st));
  t.oncomplete = () => ok(q && q.result);
  t.onerror = t.onabort = () => no(t.error || new Error('archivio'));
});
const tutti = st => op(st, 'readonly', s => s.getAll());
const leggi = (st, k) => op(st, 'readonly', s => s.get(k));
const metti = (st, v, k) => op(st, 'readwrite', s => k === undefined ? s.put(v) : s.put(v, k));
const togli = (st, k) => op(st, 'readwrite', s => s.delete(k));

let brani = [], scalette = [];
const brano = id => brani.find(b => b.id === id);
const scaletta = id => scalette.find(s => s.id === id);
async function ricarica() { [brani, scalette] = await Promise.all([tutti('brani'), tutti('scalette')]); }

/* ---------- utilita' ---------- */
let tAvviso;
function avviso(t) {
  const a = $('#avviso'); a.textContent = t; a.classList.add('on');
  clearTimeout(tAvviso); tAvviso = setTimeout(() => a.classList.remove('on'), 3200);
}
function scegliFile(accept, multiple) {
  return new Promise(ok => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = !!multiple;
    i.onchange = () => ok([...i.files]);
    i.oncancel = () => ok([]);
    i.click();
  });
}
// Copia i byte: il file originale puo' essere spostato o cancellato.
const copia = async f => ({ nome: f.name, tipo: f.type, blob: new Blob([await f.arrayBuffer()], { type: f.type }) });
const urlOk = u => /^https?:\/\/[^\s]+$/i.test(u || '');
const apri = u => { if (urlOk(u)) N ? N.apri(u) : window.open(u, '_blank', 'noopener'); };
const cerca = b => encodeURIComponent([b.artista, b.titolo].filter(Boolean).join(' '));
const urlYtm = b => urlOk(b.ytm) ? b.ytm : 'https://music.youtube.com/search?q=' + cerca(b);
const urlUg = b => urlOk(b.ug) ? b.ug : 'https://www.ultimate-guitar.com/search.php?search_type=title&type=400&value=' + cerca(b);
const schermo = on => { if (N) N.schermoAcceso(on); };

function dialogo(html, azioni) {
  dlg.innerHTML = html;
  $$('[data-d]', dlg).forEach(b => b.onclick = async () => {
    const f = azioni[b.dataset.d];
    if (!f || await f(b) !== false) dlg.close();
  });
  if (dlg.open) dlg.close();
  dlg.showModal();
}
const conferma = (titolo, testo, etichetta, fai) => dialogo(
  `<h2>${esc(titolo)}</h2><p>${esc(testo)}</p><div class="riga"><button data-d="no" class="cresce">Annulla</button><button data-d="si" class="cresce per">${esc(etichetta)}</button></div>`,
  { si: fai });

/* ---------- navigazione ---------- */
let pila = [{ v: 'repertorio' }];
let gira = 0; // cambia a ogni pagina: scarta i caricamenti arrivati tardi
const VISTE = {};
function mostra() {
  gira++;
  fermaScorri();
  const p = pila[pila.length - 1];
  if (p.v !== 'brano') { scarica(); schermo(false); }
  nav.hidden = pila.length > 1;
  $$('button', nav).forEach(b => b.dataset.vai === p.v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  VISTE[p.v](p);
  vista.scrollTop = p.y || 0;
}
function vai(p) { pila[pila.length - 1].y = vista.scrollTop; pila.push(p); mostra(); }
function cambia(p) { pila[pila.length - 1] = p; mostra(); }
function indietro() {
  if (dlg.open) { dlg.close(); return true; }
  if (pila.length > 1) {
    const p = pila[pila.length - 1];
    if (p.v === 'modifica' && p.sporco) {
      conferma('Uscire senza salvare?', 'Le modifiche a questo brano andranno perse.', 'Esci', () => { pila.pop(); mostra(); });
      return true;
    }
    pila.pop(); mostra(); return true;
  }
  if (pila[0].v !== 'repertorio') { pila = [{ v: 'repertorio' }]; mostra(); return true; }
  return false;
}
window.onIndietro = indietro;
nav.onclick = e => { const b = e.target.closest('[data-vai]'); if (b) { pila = [{ v: b.dataset.vai }]; mostra(); } };
const testata = (destra = '') => `<div class="riga" style="margin:-8px -8px 6px"><button class="nudo" data-a="indietro">‹ Indietro</button><span class="cresce"></span>${destra}</div>`;
function azioni(m) {
  vista.onclick = e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'indietro') return void indietro();
    const f = m[b.dataset.a];
    if (f) Promise.resolve(f(b)).catch(x => { console.error(x); avviso(x && x.name === 'QuotaExceededError' ? 'Spazio esaurito sul telefono' : 'Qualcosa è andato storto, riprova'); });
  };
}

/* ---------- repertorio ---------- */
let filtro = '', filtroStato = '', ordine = 'titolo';
VISTE.repertorio = () => {
  vista.innerHTML = `<div class="riga"><h1 class="cresce">Repertorio</h1><button class="pri" data-a="nuovo">Aggiungi brano</button></div><div class="corde"></div>
  ${brani.length ? `<input id="q" type="search" placeholder="Cerca titolo o artista" aria-label="Cerca" value="${esc(filtro)}">
  <div class="riga" style="margin-top:8px"><select id="fs" aria-label="Filtra per stato"><option value="">Tutti gli stati</option>${Object.entries(STATI).map(([k, v]) => `<option value="${k}"${k === filtroStato ? ' selected' : ''}>${v}</option>`).join('')}</select>
  <select id="or" aria-label="Ordina"><option value="titolo">Per titolo</option><option value="artista"${ordine === 'artista' ? ' selected' : ''}>Per artista</option></select></div>
  <ul class="lista"></ul>` : `<div class="vuoto"><p>Qui vanno i pezzi che suonate. Per ognuno puoi tenere audio, tablatura, tonalità e note.</p>
  <p class="dim">I dati restano in questo browser. Per passarli a un altro dispositivo usa la sezione Backup.</p></div>`}`;
  const lista = () => {
    const ul = $('ul.lista', vista); if (!ul) return;
    const q = filtro.trim().toLowerCase();
    const r = brani.filter(b => (!q || (b.titolo + ' ' + b.artista).toLowerCase().includes(q)) && (!filtroStato || b.stato === filtroStato))
      .sort((a, b) => (ordine === 'artista' ? a.artista.localeCompare(b.artista, 'it') : 0) || a.titolo.localeCompare(b.titolo, 'it'));
    ul.innerHTML = r.map(b => `<li><button class="brano" data-a="apri" data-id="${esc(b.id)}"><b>${esc(b.titolo)}</b><small>${esc([b.artista, b.tono, b.bpm && b.bpm + ' bpm'].filter(Boolean).join(', '))}</small></button><span class="stato s-${b.stato}">${STATI[b.stato]}</span></li>`).join('') || '<li class="vuoto dim">Nessun brano corrisponde.</li>';
  };
  lista();
  if ($('#q')) {
    $('#q').oninput = e => { filtro = e.target.value; lista(); };
    $('#fs').onchange = e => { filtroStato = e.target.value; lista(); };
    $('#or').onchange = e => { ordine = e.target.value; lista(); };
  }
  azioni({ nuovo: () => vai({ v: 'modifica', dati: {} }), apri: b => vai({ v: 'brano', id: b.dataset.id }) });
};

/* ---------- modifica ---------- */
const pulisci = d => ({
  id: String(d.id || nuovoId()), titolo: String(d.titolo || '').trim(), artista: String(d.artista || '').trim(),
  tono: String(d.tono || '').trim(), bpm: String(d.bpm || '').replace(/\D/g, '').slice(0, 3), accordatura: String(d.accordatura || '').trim(),
  durata: String(d.durata || '').trim(), stato: Object.hasOwn(STATI, d.stato) ? d.stato : 'studio',
  ytm: urlOk(d.ytm) ? String(d.ytm) : '', ug: urlOk(d.ug) ? String(d.ug) : '', note: String(d.note || ''), tab: String(d.tab || '')
});
VISTE.modifica = p => {
  const b = { stato: 'studio', accordatura: 'E A D G', ...(p.id ? brano(p.id) : {}), ...p.dati };
  const campo = (k, et, extra = '') => `<label class="campo"><span>${et}</span><input name="${k}" value="${esc(b[k])}" ${extra}></label>`;
  vista.innerHTML = `${testata()}<h1>${p.id ? 'Modifica brano' : 'Nuovo brano'}</h1><div class="corde"></div><form autocomplete="off">
  ${campo('titolo', 'Titolo', 'required')}${campo('artista', 'Artista')}
  <div class="due">${campo('tono', 'Tonalità', 'placeholder="es. La minore"')}${campo('bpm', 'BPM', 'inputmode="numeric" maxlength="3"')}
  ${campo('accordatura', 'Accordatura')}${campo('durata', 'Durata', 'placeholder="es. 3:45"')}</div>
  <label class="campo"><span>Stato</span><select name="stato">${Object.entries(STATI).map(([k, v]) => `<option value="${k}"${k === b.stato ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
  ${campo('ytm', 'Link YouTube Music', 'type="url" placeholder="https://music.youtube.com/…"')}${campo('ug', 'Link Ultimate Guitar', 'type="url" placeholder="https://tabs.ultimate-guitar.com/…"')}
  <label class="campo"><span>Note</span><textarea name="note" rows="4" placeholder="es. attacco in levare, stop dopo il secondo ritornello">${esc(b.note)}</textarea></label>
  <button class="pri" style="width:100%">Salva brano</button></form>
  ${p.id ? '<button class="per" data-a="elimina" style="width:100%;margin-top:12px">Elimina brano</button>' : ''}`;
  const f = $('form', vista);
  f.oninput = () => { p.sporco = true; };
  f.onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    for (const [k, n] of [['ytm', 'YouTube Music'], ['ug', 'Ultimate Guitar']])
      if (d[k].trim() && !urlOk(d[k].trim())) return avviso(`Il link ${n} non è valido`);
    d.ytm = d.ytm.trim(); d.ug = d.ug.trim();
    if (!d.titolo.trim()) return avviso('Serve almeno il titolo');
    if (d.durata.trim() && !durata(d.durata)) return avviso('Scrivi la durata come 3:45');
    const nuovo = pulisci({ ...b, ...d });
    try { await metti('brani', nuovo); } catch (x) { return avviso('Non sono riuscito a salvare'); }
    await ricarica();
    if (p.id) { pila.pop(); mostra(); } else cambia({ v: 'brano', id: nuovo.id });
  };
  azioni({
    elimina: () => conferma('Eliminare il brano?', `“${b.titolo}” sparirà anche dalle scalette, insieme ad audio e tablatura.`, 'Elimina', async () => {
      await Promise.all([togli('brani', p.id), togli('file', p.id + ':audio'), togli('file', p.id + ':tab'),
        ...scalette.filter(s => s.brani.includes(p.id)).map(s => metti('scalette', { ...s, brani: s.brani.filter(x => x !== p.id) }))]);
      await ricarica(); pila = pila.filter(x => x.id !== p.id); if (!pila.length) pila = [{ v: 'repertorio' }]; mostra();
    })
  });
};

/* ---------- audio ---------- */
let urlAudio = '', audioDi = '', A = null, B = null;
function scarica() {
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if (urlAudio) URL.revokeObjectURL(urlAudio);
  urlAudio = ''; audioDi = ''; A = B = null;
}
function statoLettore() {
  const l = $('.lett', vista); if (!l || !$('#pos')) return;
  const d = isFinite(audio.duration) ? audio.duration : 0;
  $('#pos').max = d || 1; $('#pos').value = audio.currentTime;
  $('#tempo').textContent = mmss(audio.currentTime) + ' / ' + mmss(d);
  $('#play').textContent = audio.paused ? 'Suona' : 'Pausa';
  $('#la').setAttribute('aria-pressed', A !== null); $('#lb').setAttribute('aria-pressed', B !== null);
  $('#la').textContent = A === null ? 'Inizio A' : 'A ' + mmss(A);
  $('#lb').textContent = B === null ? 'Fine B' : 'B ' + mmss(B);
}
['timeupdate', 'play', 'pause', 'loadedmetadata', 'seeked'].forEach(ev => audio.addEventListener(ev, () => {
  if (ev === 'timeupdate' && A !== null && B !== null && audio.currentTime >= B) audio.currentTime = A;
  statoLettore();
}));
audio.addEventListener('ended', () => { if (A !== null && B !== null) { audio.currentTime = A; audio.play(); } });
audio.addEventListener('error', () => { if (urlAudio) avviso('Questo file audio non si può riprodurre'); });

/* ---------- tablatura ---------- */
let corpo = 13, passo = 18, anim = 0;
try { corpo = +localStorage.corpo || 13; passo = +localStorage.passo || 18; } catch (e) { }
const ricorda = () => { try { localStorage.corpo = corpo; localStorage.passo = passo; } catch (e) { } };
function fermaScorri() { cancelAnimationFrame(anim); anim = 0; const b = $('#scorri'); if (b) { b.textContent = 'Scorri'; b.setAttribute('aria-pressed', 'false'); } }
function scorri() {
  if (anim) return fermaScorri();
  const b = $('#scorri'); b.textContent = 'Ferma'; b.setAttribute('aria-pressed', 'true');
  let prima = performance.now(), y = vista.scrollTop;
  const giro = t => {
    if (Math.abs(vista.scrollTop - y) > 3) y = vista.scrollTop; // spostato col dito
    y += passo * Math.min(.1, (t - prima) / 1000); prima = t;
    vista.scrollTop = y;
    if (vista.scrollTop + vista.clientHeight >= vista.scrollHeight - 1) return fermaScorri();
    anim = requestAnimationFrame(giro);
  };
  anim = requestAnimationFrame(giro);
}
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
async function pdf(blob, dove, vivo) {
  if (!window.pdfjsLib) { await script('pdf/pdf.worker.min.js'); await script('pdf/pdf.min.js'); }
  const doc = await pdfjsLib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false, standardFontDataUrl: new URL('pdf/fonts/', location.href).href }).promise;
  for (let n = 1; n <= doc.numPages && vivo(); n++) {
    const pag = await doc.getPage(n), largo = Math.min(1600, dove.clientWidth * Math.min(2, devicePixelRatio || 1));
    const vp = pag.getViewport({ scale: largo / pag.getViewport({ scale: 1 }).width });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    await pag.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    if (vivo()) dove.append(c);
  }
  doc.destroy();
}

/* ---------- pagina del brano ---------- */
VISTE.brano = p => {
  const b = brano(p.id);
  if (!b) { pila.pop(); if (!pila.length) pila = [{ v: 'repertorio' }]; return mostra(); }
  const giro = gira, vivo = () => giro === gira;
  schermo(true);
  const s = p.scaletta && scaletta(p.scaletta), i = p.pos ?? -1;
  const pr = s && brano(s.brani[i - 1]), su = s && brano(s.brani[i + 1]);
  const dati = [['Tonalità', b.tono], ['BPM', b.bpm], ['Accordatura', b.accordatura], ['Durata', b.durata]].filter(x => x[1]);
  vista.innerHTML = `${testata('<button class="nudo" data-a="modifica">Modifica</button>')}
  <h1>${esc(b.titolo)}</h1><p class="dim" style="margin:4px 0 0">${esc(b.artista)}</p><div class="corde"></div>
  <div class="dati">${dati.map(([k, v]) => `<span><span class="dim">${k}</span> <b>${esc(v)}</b></span>`).join('')}<span class="s-${b.stato}">${STATI[b.stato]}</span></div>
  ${b.note ? `<p class="note">${esc(b.note)}</p>` : ''}
  <div class="lett" id="lett"></div>
  <div class="link"><button data-a="ytm">YouTube Music<small>${b.ytm ? 'Apri il brano' : 'Cerca il brano'}</small></button><button data-a="ug">Ultimate Guitar<small>${b.ug ? 'Apri la tab' : 'Cerca la tab di basso'}</small></button></div>
  <h2>Tablatura</h2><div id="zona"></div>
  ${s ? `<div class="palco"><button data-a="prec" ${pr ? '' : 'disabled'}>Prima</button><span class="cresce">${i + 1} di ${s.brani.length}${su ? '<br><span class="dim">Poi: ' + esc(su.titolo) + '</span>' : '<br><span class="dim">Ultimo pezzo</span>'}</span><button class="pri" data-a="succ" ${su ? '' : 'disabled'}>Dopo</button></div>` : ''}`;

  const lettore = async () => {
    if (audioDi !== b.id) {
      scarica();
      const f = await leggi('file', b.id + ':audio');
      if (!vivo()) return;
      if (f) { urlAudio = URL.createObjectURL(f.blob); audioDi = b.id; audio.src = urlAudio; }
    }
    if (!vivo()) return;
    $('#lett').innerHTML = audioDi ? `<div class="riga"><button id="play" class="pri" data-a="play" style="min-width:86px">Suona</button><input id="pos" class="cresce" type="range" min="0" max="1" step="0.1" value="0" aria-label="Posizione"><span id="tempo" class="tempo"></span></div>
      <div class="riga wrap"><button id="la" data-a="la">Inizio A</button><button id="lb" data-a="lb">Fine B</button><button data-a="via">Togli loop</button></div>
      <div class="riga"><label for="vel" class="tempo">Velocità <span id="velt"></span></label><input id="vel" class="cresce" type="range" min="50" max="110" step="5" value="${Math.round(audio.playbackRate * 100)}"></div>
      <div class="riga"><button class="nudo" data-a="audio">Cambia file</button><button class="per" data-a="viaaudio">Togli audio</button></div>`
      : `<div class="riga wrap"><span class="cresce" style="min-width:170px">Nessun audio in questo browser</span><button class="pri" data-a="audio">Importa audio</button></div>`;
    if (audioDi) {
      const v = () => { audio.playbackRate = $('#vel').value / 100; $('#velt').textContent = $('#vel').value + '%'; };
      $('#vel').oninput = v; v();
      $('#pos').oninput = e => { audio.currentTime = +e.target.value; };
      statoLettore();
    }
  };

  const tab = async () => {
    const files = await leggi('file', b.id + ':tab') || [];
    if (!vivo()) return;
    const z = $('#zona');
    if (!b.tab && !files.length) {
      z.innerHTML = `<p class="dim">Incolla il testo della tua tab o importa un PDF, un'immagine o un file .txt. Resta salvata in questo browser.</p><div class="riga wrap"><button data-a="incolla">Incolla testo</button><button data-a="importa">Importa file</button></div>`;
      return;
    }
    z.innerHTML = `<div class="barra riga"><button id="scorri" data-a="scorri" aria-pressed="false">Scorri</button><button data-a="lento" aria-label="Scorri più piano">− vel.</button><button data-a="veloce" aria-label="Scorri più veloce">+ vel.</button>${b.tab ? '<button data-a="meno" aria-label="Testo più piccolo">A−</button><button data-a="piu" aria-label="Testo più grande">A+</button><button data-a="adatta">Adatta</button>' : ''}</div>
    ${b.tab ? `<pre class="tab" style="font-size:${corpo}px" tabindex="0">${esc(b.tab)}</pre>` : ''}<div class="tab-file"></div>
    <div class="riga wrap" style="margin-top:14px"><button data-a="incolla">${b.tab ? 'Modifica testo' : 'Incolla testo'}</button><button data-a="importa">${files.length ? 'Sostituisci file' : 'Importa file'}</button>${files.length ? '<button class="per" data-a="viatab">Togli file</button>' : ''}</div>`;
    const dove = $('.tab-file', z);
    for (const f of files) {
      if (!vivo() || !dove.isConnected) return;
      if (f.tipo === 'application/pdf') {
        try { await pdf(f.blob, dove, () => vivo() && dove.isConnected); } catch (x) { console.error(x); avviso('Non riesco ad aprire ' + f.nome); }
      } else {
        const im = new Image(), u = URL.createObjectURL(f.blob);
        im.onload = im.onerror = () => URL.revokeObjectURL(u); im.alt = f.nome; im.src = u; dove.append(im);
      }
    }
  };
  const salvaTab = async t => { b.tab = t; await metti('brani', b); fermaScorri(); await tab(); };
  const dim = n => { corpo = Math.max(6, Math.min(30, n)); ricorda(); $('pre.tab', vista).style.fontSize = corpo + 'px'; };
  const vaiA = n => cambia({ v: 'brano', id: s.brani[n], scaletta: s.id, pos: n });

  azioni({
    modifica: () => { fermaScorri(); vai({ v: 'modifica', id: b.id }); },
    ytm: () => apri(urlYtm(b)), ug: () => apri(urlUg(b)),
    prec: () => vaiA(i - 1), succ: () => vaiA(i + 1),
    play: () => { if (!audio.paused) return audio.pause(); if (A !== null && B !== null && audio.currentTime >= B) audio.currentTime = A; return audio.play(); },
    la: () => { A = audio.currentTime; if (B !== null && B <= A + .3) B = null; statoLettore(); },
    lb: () => { const t = audio.currentTime; if (t <= (A ?? 0) + .3) return avviso('La fine deve stare dopo l’inizio'); if (A === null) A = 0; B = t; audio.currentTime = A; statoLettore(); },
    via: () => { A = B = null; statoLettore(); },
    audio: async () => {
      const [f] = await scegliFile('audio/*'); if (!f) return;
      if (f.type && !/^(audio|video)\/|ogg/.test(f.type)) return avviso('Scegli un file audio');
      await metti('file', await copia(f), b.id + ':audio'); audioDi = ''; if (vivo()) await lettore();
      if (vivo() && !b.durata) audio.addEventListener('loadedmetadata', async () => { if (audioDi === b.id && !b.durata && isFinite(audio.duration)) { b.durata = mmss(audio.duration); await metti('brani', b); } }, { once: true });
    },
    viaaudio: () => conferma('Togliere l’audio?', 'La copia in questo browser verrà cancellata. Il file originale resta dov’è.', 'Togli', async () => { await togli('file', b.id + ':audio'); scarica(); await lettore(); }),
    incolla: () => dialogo(`<h2>Testo della tab</h2><textarea id="tt" rows="12" wrap="off" spellcheck="false" style="font:13px/1.3 monospace;background:var(--bg)" aria-label="Testo della tab">${'\n' + esc(b.tab)}</textarea><div class="riga" style="margin-top:12px"><button data-d="no" class="cresce">Annulla</button><button data-d="si" class="cresce pri">Salva</button></div>`,
      { si: () => salvaTab($('#tt').value.replace(/\s+$/, '')) }),
    importa: async () => {
      const f = await scegliFile('application/pdf,image/*,text/plain', true); if (!f.length) return;
      const eTesto = x => x.type === 'text/plain' || /\.(txt|tab|btab)$/i.test(x.name), ePdf = x => x.type === 'application/pdf' || /\.pdf$/i.test(x.name);
      const buoni = f.filter(x => eTesto(x) || ePdf(x) || x.type.startsWith('image/'));
      if (buoni.length < f.length) avviso('Uso solo PDF, immagini e file .txt');
      const testi = buoni.filter(eTesto), altri = buoni.filter(x => !eTesto(x));
      if (altri.length) {
        const c = await Promise.all(altri.map(copia));
        c.forEach((x, k) => { if (ePdf(altri[k])) x.tipo = 'application/pdf'; });
        await metti('file', c, b.id + ':tab');
      }
      if (testi.length) { b.tab = [b.tab, ...await Promise.all(testi.map(x => x.text()))].filter(Boolean).join('\n\n'); await metti('brani', b); }
      if (vivo()) { fermaScorri(); await tab(); }
    },
    viatab: () => conferma('Togliere i file della tab?', 'Le copie in questo browser verranno cancellate.', 'Togli', async () => { await togli('file', b.id + ':tab'); await tab(); }),
    scorri, lento: () => { passo = Math.max(4, passo / 1.25); ricorda(); }, veloce: () => { passo = Math.min(200, passo * 1.25); ricorda(); },
    meno: () => dim(corpo - 1), piu: () => dim(corpo + 1),
    adatta: () => { const t = $('pre.tab', vista); dim(Math.max(6, Math.floor(corpo * t.clientWidth / t.scrollWidth * 10) / 10)); if (t.scrollWidth <= t.clientWidth) { while (corpo < 16 && t.scrollWidth <= t.clientWidth) dim(corpo + .5); if (t.scrollWidth > t.clientWidth) dim(corpo - .5); } }
  });
  const errore = x => { console.error(x); avviso('Non riesco a leggere i file del brano'); };
  lettore().catch(errore); tab().catch(errore);
};

/* ---------- scalette ---------- */
const minuti = s => { const t = s.brani.reduce((n, id) => n + durata(brano(id)?.durata), 0); return t ? Math.max(1, Math.round(t / 60)) + ' min' : ''; };
const quanti = n => n === 1 ? '1 brano' : n + ' brani';
const nomeScaletta = (s, ok) => dialogo(`<h2>${s ? 'Rinomina scaletta' : 'Nuova scaletta'}</h2><label class="campo"><span>Nome</span><input id="ns" value="${esc(s ? s.nome : '')}" placeholder="es. Concerto di sabato"></label><div class="riga"><button data-d="no" class="cresce">Annulla</button><button data-d="si" class="cresce pri">Salva</button></div>`,
  { si: async () => { const n = $('#ns').value.trim(); if (!n) { avviso('Dai un nome alla scaletta'); return false; } await ok(n); } });
VISTE.scalette = () => {
  vista.innerHTML = `<div class="riga"><h1 class="cresce">Scalette</h1><button class="pri" data-a="nuova">Crea scaletta</button></div><div class="corde"></div>
  ${scalette.length ? `<ul class="lista">${[...scalette].sort((a, b) => a.nome.localeCompare(b.nome, 'it')).map(s => `<li><button class="brano" data-a="apri" data-id="${esc(s.id)}"><b>${esc(s.nome)}</b><small>${[quanti(s.brani.length), minuti(s)].filter(Boolean).join(', ')}</small></button></li>`).join('')}</ul>`
    : '<p class="vuoto">Metti in ordine i brani per una prova o un concerto e passa da uno all’altro con un tocco.</p>'}`;
  azioni({
    nuova: () => nomeScaletta(null, async n => { const s = { id: nuovoId(), nome: n, brani: [] }; await metti('scalette', s); await ricarica(); vai({ v: 'scaletta', id: s.id }); }),
    apri: b => vai({ v: 'scaletta', id: b.dataset.id })
  });
};
VISTE.scaletta = p => {
  const s = scaletta(p.id);
  if (!s) { pila = [{ v: 'scalette' }]; return mostra(); }
  vista.innerHTML = `${testata('<button class="nudo" data-a="nome">Rinomina</button>')}<h1>${esc(s.nome)}</h1><p class="dim" style="margin:4px 0 0">${[quanti(s.brani.length), minuti(s)].filter(Boolean).join(', ')}</p><div class="corde"></div>
  <div class="riga"><button class="pri cresce" data-a="via" ${s.brani.length ? '' : 'disabled'}>Inizia a suonare</button><button class="cresce" data-a="scegli">Scegli brani</button></div>
  <ul class="lista">${s.brani.map((id, i) => { const b = brano(id); return `<li><span class="num">${i + 1}</span><button class="brano" data-a="apri" data-i="${i}"><b>${esc(b.titolo)}</b><small>${esc([b.artista, b.tono, b.durata].filter(Boolean).join(', '))}</small></button><button class="ico" data-a="su" data-i="${i}" aria-label="Sposta su" ${i ? '' : 'disabled'}>↑</button><button class="ico" data-a="giu" data-i="${i}" aria-label="Sposta giù" ${i < s.brani.length - 1 ? '' : 'disabled'}>↓</button></li>`; }).join('')}</ul>
  <button class="per" data-a="elimina" style="width:100%;margin-top:20px">Elimina scaletta</button>`;
  const suona = i => vai({ v: 'brano', id: s.brani[i], scaletta: s.id, pos: i });
  const salva = async () => { await metti('scalette', s); p.y = vista.scrollTop; mostra(); };
  const sposta = (i, d) => { [s.brani[i], s.brani[i + d]] = [s.brani[i + d], s.brani[i]]; return salva(); };
  azioni({
    via: () => suona(0), apri: b => suona(+b.dataset.i), su: b => sposta(+b.dataset.i, -1), giu: b => sposta(+b.dataset.i, 1),
    nome: () => nomeScaletta(s, n => { s.nome = n; return salva(); }),
    elimina: () => conferma('Eliminare la scaletta?', 'I brani restano nel repertorio.', 'Elimina', async () => { await togli('scalette', s.id); await ricarica(); pila = [{ v: 'scalette' }]; mostra(); }),
    scegli: () => {
      if (!brani.length) return avviso('Prima aggiungi qualche brano al repertorio');
      dialogo(`<h2>Brani in scaletta</h2>${[...brani].sort((a, b) => a.titolo.localeCompare(b.titolo, 'it')).map(b => `<label class="riga" style="min-height:48px"><input type="checkbox" value="${esc(b.id)}" style="width:22px;min-height:22px;accent-color:var(--acc)"${s.brani.includes(b.id) ? ' checked' : ''}><span class="cresce">${esc(b.titolo)} <span class="dim">${esc(b.artista)}</span></span></label>`).join('')}<div class="riga" style="margin-top:12px"><button data-d="no" class="cresce">Annulla</button><button data-d="si" class="cresce pri">Salva</button></div>`,
        { si: () => { const v = $$('input:checked', dlg).map(x => x.value); s.brani = [...s.brani.filter(x => v.includes(x)), ...v.filter(x => !s.brani.includes(x))]; return salva(); } });
    }
  });
};

/* ---------- backup ---------- */
VISTE.backup = () => {
  vista.innerHTML = `<h1>Backup</h1><div class="corde"></div>
  <p>Il file contiene brani, link, note, tab in testo e scalette. Puoi mandarlo agli altri del gruppo: chi apre il sito o l'app lo importa e si ritrova lo stesso repertorio.</p>
  <p class="dim">Audio, PDF e immagini non sono compresi: restano in questo browser.</p>
  <div class="riga wrap"><button class="pri" data-a="esporta" ${brani.length ? '' : 'disabled'}>Salva backup</button><button data-a="importa">Importa backup</button></div>`;
  azioni({
    esporta: () => {
      const testo = JSON.stringify({ app: 'quartacorda', versione: 1, brani, scalette }, null, 1), nome = 'repertorio.json';
      if (N) return N.salva(nome, testo);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([testo], { type: 'application/json' })); a.download = nome; a.click();
    },
    importa: async () => {
      const [f] = await scegliFile(''); if (!f) return;
      let d; try { d = JSON.parse(await f.text()); } catch (e) { }
      if (!d || d.app !== 'quartacorda' || !Array.isArray(d.brani)) return avviso('Questo non è un backup di Quarta Corda');
      const nb = d.brani.filter(x => x && x.id && x.titolo).map(pulisci), ids = new Set([...brani, ...nb].map(x => x.id));
      const ns = (Array.isArray(d.scalette) ? d.scalette : []).filter(x => x && x.id && Array.isArray(x.brani)).map(x => ({ id: String(x.id), nome: String(x.nome || 'Scaletta'), brani: x.brani.map(String).filter(y => ids.has(y)) }));
      conferma('Importare il backup?', `Contiene ${quanti(nb.length)}. I brani e le scalette già presenti vengono aggiornati con la versione del file, gli altri restano.`, 'Importa', async () => {
        for (const x of nb) await metti('brani', x);
        for (const x of ns) await metti('scalette', x);
        await ricarica(); pila = [{ v: 'repertorio' }]; mostra(); avviso('Repertorio importato');
      });
    }
  });
};

/* ---------- link condivisi da altre app ---------- */
const maiusc = s => s.charAt(0).toUpperCase() + s.slice(1);
function daCondiviso({ testo = '', titolo = '' }) {
  const m = /https?:\/\/\S+/.exec(testo); if (!m) return null;
  let u; try { u = new URL(m[0]); } catch (e) { return null; }
  const di = d => u.hostname === d || u.hostname.endsWith('.' + d);
  if (di('youtube.com') || di('youtu.be')) return { campo: 'ytm', nome: 'YouTube Music', url: u.href, dati: { titolo: titolo.replace(/\s*[-–]\s*YouTube( Music)?$/i, '') } };
  if (di('ultimate-guitar.com')) {
    const p = /^\/tab\/([^/]+)\/([^/]+)/.exec(u.pathname), dati = {};
    if (p) {
      const chiaro = s => maiusc(s.replace(/[-_]+/g, ' ').trim());
      dati.artista = chiaro(p[1]);
      dati.titolo = chiaro(p[2].replace(/-\d+$/, '').replace(/-(bass|tabs?|chords|guitar-pro|official|drums|ukulele)$/, ''));
    }
    return { campo: 'ug', nome: 'Ultimate Guitar', url: u.href, dati };
  }
  return null;
}
window.onCondiviso = () => {
  const t = N && N.prendiCondiviso(); if (!t) return;
  const c = daCondiviso(JSON.parse(t));
  if (!c) return avviso('Accetto link di YouTube Music e Ultimate Guitar');
  const crea = () => vai({ v: 'modifica', dati: { ...c.dati, [c.campo]: c.url }, sporco: true });
  if (!brani.length) return crea();
  dialogo(`<h2>Link da ${c.nome}</h2><label class="campo"><span>Collegalo a</span><select id="cb"><option value="">Nuovo brano</option>${[...brani].sort((a, b) => a.titolo.localeCompare(b.titolo, 'it')).map(b => `<option value="${esc(b.id)}"${c.dati.titolo && b.titolo.toLowerCase() === c.dati.titolo.toLowerCase() ? ' selected' : ''}>${esc(b.titolo + (b.artista ? ' (' + b.artista + ')' : ''))}</option>`).join('')}</select></label><div class="riga"><button data-d="no" class="cresce">Annulla</button><button data-d="si" class="cresce pri">Collega</button></div>`,
    { si: async () => {
      const b = brano($('#cb').value); if (!b) return void crea();
      b[c.campo] = c.url; await metti('brani', b);
      avviso('Link collegato'); if (pila[pila.length - 1].v !== 'modifica') { pila = [{ v: 'repertorio' }, { v: 'brano', id: b.id }]; mostra(); }
    } });
};

(async () => {
  try {
    db = await apriDb();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
    await ricarica(); mostra(); window.onCondiviso();
  } catch (e) { console.error(e); vista.innerHTML = '<h1>Archivio non disponibile</h1><p>Chiudi e riapri l’app. Se succede ancora, controlla lo spazio libero sul telefono.</p>'; }
})();
