{
  const P = window.SGPhysics;
  const MAX = 8;
  const SHOTS = [100, 1000, 10000, 100000];
  const AXES = [['z', 'Z'], ['x', 'X'], ['y', 'Y'], ['n', 'n̂']];
  const PRESETS = {
    z: [{ axis: 'z' }],
    zz: [{ axis: 'z', pass: '+' }, { axis: 'z' }],
    zmz: [{ axis: 'z', pass: '-' }, { axis: 'z' }],
    zx: [{ axis: 'z', pass: '+' }, { axis: 'x' }],
    zy: [{ axis: 'z', pass: '+' }, { axis: 'y' }],
    zxz: [{ axis: 'z', pass: '+' }, { axis: 'x', pass: '+' }, { axis: 'z' }],
    zn: [{ axis: 'z', pass: '+' }, { axis: 'n', theta: 60, phi: 0 }],
  };
  const STORE = 'stern-gerlach-v1';

  // Diagram geometry (SVG user units = CSS px).
  const H = 200, CY = 100, BX0 = 70, BX1 = 170, PUP = 76, PDN = 124;

  const $ = (s, el = document) => el.querySelector(s);
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const pct = (p) => +(p * 100).toFixed(1) + '%';
  const sw = (f) => (0.9 + 3.6 * f).toFixed(2);
  const dw = (f) => (2.6 + 4.4 * f).toFixed(2);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const clampInt = (v, lo, hi, dflt) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const mk = (d = {}) => ({
    axis: AXES.some(([k]) => k === d.axis) ? d.axis : 'z',
    theta: clampInt(d.theta, 0, 180, 45),
    phi: clampInt(d.phi, 0, 359, 0),
    pass: d.pass === '-' ? '-' : '+',
  });

  const S = {
    devices: PRESETS.zx.map(mk),
    preset: 'zx',
    perShot: 1000,
    counts: [], shown: [], fired: 0, shownFired: 0,
    streaming: false, timer: 0, theory: [],
  };

  try {
    const o = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (o && Array.isArray(o.devices) && o.devices.length) {
      S.devices = o.devices.slice(0, MAX).map(mk);
      S.preset = PRESETS[o.preset] ? o.preset : 'custom';
    }
    if (o && SHOTS.includes(o.perShot)) S.perShot = o.perShot;
  } catch (e) { /* storage unavailable: start from defaults */ }

  const save = () => {
    try { localStorage.setItem(STORE, JSON.stringify({ devices: S.devices, preset: S.preset, perShot: S.perShot })); } catch (e) { /* ignore */ }
  };

  const stage = $('#stage');
  const total = $('#total');
  const presetSel = $('#preset');
  const tip = $('#tip');

  function resetCounts() {
    S.counts = S.devices.map(() => ({ in: 0, up: 0, down: 0 }));
    S.shown = S.devices.map(() => ({ in: 0, up: 0, down: 0 }));
    S.fired = S.shownFired = 0;
  }

  /* ---------- drawing ---------- */

  function sourceSVG() {
    return `<svg viewBox="0 0 140 ${H}" width="140" height="${H}" role="img" aria-label="Oven producing an unpolarized beam">
      <rect class="shade" x="11" y="69" width="62" height="72" rx="4"/>
      <rect class="oven-body" x="6" y="64" width="62" height="72" rx="4"/>
      <path class="line" d="M16 122 l6 -8 l6 8 l6 -8 l6 8 l6 -8 l6 8"/>
      <text class="tiny" x="37" y="92" text-anchor="middle">oven</text>
      <rect class="shade" x="68" y="95" width="8" height="10"/>
      <rect class="shade" x="100" y="64" width="4" height="32"/>
      <rect class="shade" x="100" y="104" width="4" height="32"/>
      ${beam(`M76 ${CY} H140`, 1)}
    </svg>`;
  }

  function beam(d, flux, extra = '') {
    if (flux <= 1e-9) return `<path class="beam none" d="${d}" stroke-width="1" ${extra}/>`;
    return `<path class="beam" d="${d}" stroke-width="${sw(flux)}" ${extra}/><path class="dots" d="${d}" stroke-width="${dw(flux)}"/>`;
  }

  function axisLabel(d) {
    const x = BX0 + 44, cx = (BX0 + BX1) / 2 + 3;
    if (d.axis !== 'n') return `<text class="axis" x="${x}" y="${CY + 12}" text-anchor="middle">${d.axis.toUpperCase()}</text>`;
    return `<text class="axis" x="${x}" y="${CY + 12}" text-anchor="middle">n̂</text>
      <text class="small" x="${cx}" y="${CY + 74}" text-anchor="middle">θ ${d.theta}°  φ ${d.phi}°</text>`;
  }

  function deviceSVG(i, d, th, last) {
    const W = last ? 320 : 240;
    const fUp = th.in * th.pUp, fDn = th.in * th.pDown;
    const name = d.axis === 'n' ? `tilted axis, theta ${d.theta} degrees, phi ${d.phi} degrees` : `${d.axis.toUpperCase()} axis`;
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Device ${i + 1}: Stern-Gerlach device along the ${name}">`;
    s += beam(`M0 ${CY} H${BX0}`, th.in, 'marker-end="url(#arrow)"');

    if (last) {
      const dx = BX1 + 62;
      s += beam(`M${BX1} ${PUP} C${BX1 + 34} ${PUP} ${BX1 + 34} 56 ${dx - 2} 56`, fUp, 'marker-end="url(#arrow)"');
      s += beam(`M${BX1} ${PDN} C${BX1 + 34} ${PDN} ${BX1 + 34} 144 ${dx - 2} 144`, fDn, 'marker-end="url(#arrow)"');
      for (const [y, k, label, ly] of [[56, 'detup', 'spin up', 28], [144, 'detdn', 'spin down', 182]]) {
        s += `<rect class="shade" x="${dx + 4}" y="${y - 16}" width="76" height="36" rx="4"/>
          <rect class="det" x="${dx}" y="${y - 20}" width="76" height="36" rx="4"/>
          <text class="detn" data-k="${k}" x="${dx + 38}" y="${y + 5}" text-anchor="middle">0</text>
          <text class="tiny" x="${dx + 38}" y="${ly}" text-anchor="middle">${label}</text>`;
      }
    } else {
      const upPass = d.pass !== '-';
      const py = upPass ? PUP : PDN, qy = upPass ? PDN : PUP;
      const qy2 = upPass ? qy + 16 : qy - 16;
      s += beam(`M${BX1} ${py} C${BX1 + 40} ${py} ${BX1 + 32} ${CY} ${W} ${CY}`, upPass ? fUp : fDn);
      s += beam(`M${BX1} ${qy} L${BX1 + 34} ${qy2}`, upPass ? fDn : fUp);
      s += `<rect class="shade" x="${BX1 + 34}" y="${qy2 - 14}" width="9" height="28" rx="1"/>`;
    }

    s += `<rect class="shade" x="${BX0 + 6}" y="58" width="${BX1 - BX0}" height="96"/>
      <rect class="box" x="${BX0}" y="52" width="${BX1 - BX0}" height="96"/>
      <text class="tiny" x="${BX0 + 8}" y="68">SG</text>
      ${axisLabel(d)}
      <text class="port" x="${BX1 - 9}" y="${PUP + 6}" text-anchor="end">+</text>
      <text class="port" x="${BX1 - 9}" y="${PDN + 6}" text-anchor="end">−</text>`;
    if (!last) {
      s += `<rect class="hit" data-act="pass" data-v="+" x="${BX1 - 30}" y="44" width="${W - BX1 + 28}" height="${CY - 46}" rx="6"><title>Send the spin-up beam to device ${i + 2}</title></rect>
        <rect class="hit" data-act="pass" data-v="-" x="${BX1 - 30}" y="${CY + 2}" width="${W - BX1 + 28}" height="${CY - 46}" rx="6"><title>Send the spin-down beam to device ${i + 2}</title></rect>`;
    }
    return s + '</svg>';
  }

  function cardHTML(i, d, last) {
    const axisBtns = AXES.map(([k, l]) =>
      `<button data-act="axis" data-v="${k}" aria-pressed="${d.axis === k}" aria-label="${k === 'n' ? 'Tilted axis' : l + ' axis'}">${l}</button>`).join('');
    const angles = d.axis !== 'n' ? '' : `<div class="angles">
        <label>θ<input type="range" min="0" max="180" value="${d.theta}" data-act="theta" aria-label="Device ${i + 1} polar angle theta"><output data-k="theta">${d.theta}°</output></label>
        <label>φ<input type="range" min="0" max="359" value="${d.phi}" data-act="phi" aria-label="Device ${i + 1} azimuthal angle phi"><output data-k="phi">${d.phi}°</output></label>
      </div>`;
    const pass = last
      ? '<p class="row pred">Both beams go to the detectors.</p>'
      : `<div class="row"><span class="lbl">Send on to device ${i + 2}</span><div class="seg small" role="group" aria-label="Beam sent to device ${i + 2}">
          <button data-act="pass" data-v="+" aria-pressed="${d.pass !== '-'}">↑ Up</button><button data-act="pass" data-v="-" aria-pressed="${d.pass === '-'}">↓ Down</button>
        </div></div>`;
    const remove = S.devices.length > 1
      ? `<button class="x" data-act="remove" aria-label="Remove device ${i + 1}" title="Remove device">×</button>` : '';
    return `<div class="card">
      <div class="head"><h2>Device ${i + 1}</h2>${remove}</div>
      <div class="seg" role="group" aria-label="Measurement axis of device ${i + 1}">${axisBtns}</div>
      ${angles}
      <table class="tally"><tbody>
        <tr><th scope="row">Entered</th><td class="big-n" data-k="in">0</td><td class="pct"></td></tr>
        <tr><th scope="row">↑ Spin up</th><td data-k="up">0</td><td class="pct" data-k="uppct">—</td></tr>
        <tr><th scope="row">↓ Spin down</th><td data-k="down">0</td><td class="pct" data-k="dnpct">—</td></tr>
      </tbody></table>
      <div class="split" aria-hidden="true"><i data-k="bar"></i><b data-k="tick"></b></div>
      <p class="pred" data-k="pred"></p>
      ${pass}
    </div>`;
  }

  function render() {
    const n = S.devices.length;
    let html = `<div class="col src"><div class="fig">${sourceSVG()}</div><div class="card"><h2>Source</h2><p>An oven sends out an unpolarized beam, narrowed by two slits.</p></div></div>`;
    S.devices.forEach((d, i) => {
      const last = i === n - 1;
      html += `<div class="col dev${last ? ' last' : ''}" data-i="${i}"><div class="fig" data-k="fig"></div>${cardHTML(i, d, last)}</div>`;
    });
    html += n < MAX
      ? '<div class="col add"><button class="addbtn" data-act="add">+ Add device</button></div>'
      : `<div class="col add"><p class="maxnote">Up to ${MAX} devices.</p></div>`;
    stage.innerHTML = html;
    presetSel.value = S.preset;
    drawDevices();
    edge();
  }

  // Fade the right edge while more of the apparatus is off to the side.
  const plate = stage.parentElement;
  function edge() {
    const wide = stage.scrollWidth > stage.clientWidth + 4;
    plate.classList.toggle('more', stage.scrollLeft + stage.clientWidth < stage.scrollWidth - 4);
    tip.textContent = (wide ? 'Scroll sideways to see every device. ' : '') + 'Click a + or \u2212 port on a box to choose which beam continues.';
  }
  stage.addEventListener('scroll', edge, { passive: true });
  window.addEventListener('resize', edge);

  // Redraw the diagrams and predictions (they depend only on the configuration).
  function drawDevices() {
    S.theory = P.theory(S.devices);
    const n = S.devices.length;
    stage.querySelectorAll('.col.dev').forEach((col) => {
      const i = Number(col.dataset.i);
      const th = S.theory[i];
      $('[data-k=fig]', col).innerHTML = deviceSVG(i, S.devices[i], th, i === n - 1);
      $('[data-k=tick]', col).style.left = (th.pUp * 100).toFixed(2) + '%';
      $('[data-k=pred]', col).textContent = th.in > 1e-9
        ? `Theory: ${pct(th.pUp)} up, ${pct(th.pDown)} down. Gets ${pct(th.in)} of the oven’s beam.`
        : 'No electrons can reach this device.';
    });
    updateCounts();
  }

  function updateCounts() {
    stage.querySelectorAll('.col.dev').forEach((col) => {
      const c = S.shown[Number(col.dataset.i)];
      if (!c) return;
      const set = (k, v) => { const el = $(`[data-k=${k}]`, col); if (el) el.textContent = v; };
      set('in', fmt(c.in)); set('up', fmt(c.up)); set('down', fmt(c.down));
      set('detup', fmt(c.up)); set('detdn', fmt(c.down));
      const sum = c.up + c.down;
      set('uppct', sum ? (c.up / sum * 100).toFixed(1) + '%' : '—');
      set('dnpct', sum ? (c.down / sum * 100).toFixed(1) + '%' : '—');
      $('[data-k=bar]', col).style.width = sum ? (c.up / sum * 100).toFixed(2) + '%' : '0';
    });
    const lastIn = S.shown.length ? S.shown[S.shown.length - 1].in : 0;
    total.textContent = S.fired
      ? `${fmt(S.shownFired)} electrons fired · ${fmt(lastIn)} reached device ${S.devices.length}`
      : 'No electrons fired yet. Press Fire beam to start.';
  }

  /* ---------- counting animation ---------- */

  let raf = 0;
  const kick = () => { if (!raf) raf = requestAnimationFrame(step); };
  function ease(v, t, k) {
    if (v === t) return v;
    const n = v + (t - v) * k;
    return Math.abs(t - n) < 0.5 ? t : n;
  }
  function step() {
    raf = 0;
    const k = reduceMotion.matches ? 1 : 0.2;
    let moving = false;
    S.counts.forEach((c, i) => {
      for (const key of ['in', 'up', 'down']) {
        S.shown[i][key] = ease(S.shown[i][key], c[key], k);
        if (S.shown[i][key] !== c[key]) moving = true;
      }
    });
    S.shownFired = ease(S.shownFired, S.fired, k);
    if (S.shownFired !== S.fired) moving = true;
    updateCounts();
    if (moving) kick();
  }

  let flowTimer = 0;
  function flow() {
    stage.classList.add('flow');
    clearTimeout(flowTimer);
    flowTimer = setTimeout(() => { if (!S.streaming) stage.classList.remove('flow'); }, 900);
  }

  function fire(count) {
    const r = P.simulate(S.devices, count);
    r.forEach((t, i) => { S.counts[i].in += t.in; S.counts[i].up += t.up; S.counts[i].down += t.down; });
    S.fired += count;
    flow();
    kick();
  }

  /* ---------- changes ---------- */

  function snapCounts() {
    S.shown = S.counts.map((c) => ({ ...c }));
    S.shownFired = S.fired;
  }

  // Configuration changed: old counts no longer describe the apparatus.
  function changed({ rebuild = true, focus = null } = {}) {
    resetCounts();
    snapCounts();
    save();
    if (rebuild) render(); else drawDevices();
    if (focus) {
      const el = stage.querySelector(focus);
      if (el) el.focus();
    }
  }

  stage.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const act = el.dataset.act, v = el.dataset.v;
    const col = el.closest('.col.dev');
    const i = col ? Number(col.dataset.i) : -1;
    const d = S.devices[i];
    const inSvg = !!el.closest('svg');

    if (act === 'add') {
      if (S.devices.length >= MAX) return;
      S.devices.push(mk());
      S.preset = 'custom';
      changed();
      const btn = $('.addbtn', stage);
      (btn || $(`.col.dev[data-i="${S.devices.length - 1}"] [data-act=axis][aria-pressed=true]`, stage))?.focus();
      stage.scrollTo({ left: stage.scrollWidth, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      return;
    }
    if (!d) return;
    if (act === 'remove') {
      S.devices.splice(i, 1);
      S.preset = 'custom';
      const next = Math.min(i, S.devices.length - 1);
      changed({ focus: `.col.dev[data-i="${next}"] .x` });
      if (!stage.contains(document.activeElement)) $('.addbtn', stage)?.focus();
      return;
    }
    if (act === 'axis' && d.axis !== v) {
      d.axis = v;
      S.preset = 'custom';
      changed({ focus: `.col.dev[data-i="${i}"] [data-act=axis][data-v="${v}"]` });
      return;
    }
    if (act === 'pass' && d.pass !== v) {
      d.pass = v;
      S.preset = 'custom';
      changed({ focus: inSvg ? null : `.col.dev[data-i="${i}"] button[data-act=pass][data-v="${v}"]` });
    }
  });

  stage.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.act !== 'theta' && el.dataset.act !== 'phi') return;
    const col = el.closest('.col.dev');
    const d = S.devices[Number(col.dataset.i)];
    d[el.dataset.act] = Number(el.value);
    $(`output[data-k=${el.dataset.act}]`, col).textContent = el.value + '°';
    S.preset = 'custom';
    presetSel.value = 'custom';
    changed({ rebuild: false });
  });

  $('#shot').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S.perShot = Number(b.dataset.n);
    syncShots();
    save();
  });
  function syncShots() {
    document.querySelectorAll('#shot button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.n) === S.perShot)));
  }

  $('#fire').addEventListener('click', () => fire(S.perShot));

  const streamBtn = $('#stream');
  streamBtn.addEventListener('click', () => {
    S.streaming = !S.streaming;
    streamBtn.setAttribute('aria-pressed', String(S.streaming));
    streamBtn.textContent = S.streaming ? 'Stop' : 'Stream';
    clearInterval(S.timer);
    if (S.streaming) {
      stage.classList.add('flow');
      S.timer = setInterval(() => fire(Math.max(1, Math.round(S.perShot / 25))), 80);
    } else {
      flow();
    }
  });

  $('#reset').addEventListener('click', () => { resetCounts(); updateCounts(); });

  presetSel.addEventListener('change', () => {
    const p = PRESETS[presetSel.value];
    if (!p) { S.preset = 'custom'; save(); return; }
    S.devices = p.map(mk);
    S.preset = presetSel.value;
    changed();
  });

  resetCounts();
  syncShots();
  render();
  fire(S.perShot);
}
