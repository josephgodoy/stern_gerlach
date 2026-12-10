{
  const P = window.SGPhysics;
  const MAX = 8;
  const SHOTS = [1, 100, 1000, 10000, 100000];
  const AXES = [['z', 'Z'], ['x', 'X'], ['y', 'Y'], ['n', 'n̂']];
  const PASSES = ['+', '-', 'both'];
  const STORE = 'stern-gerlach-v2';
  const MINUS = '−';

  const dev = (axis, pass = '+', theta, phi) => ({ axis, pass, theta, phi });
  const UNPOL = { kind: 'unpolarized' };
  const PRESETS = {
    z: { source: UNPOL, devices: [dev('z')] },
    zz: { source: UNPOL, devices: [dev('z'), dev('z')] },
    zmz: { source: UNPOL, devices: [dev('z', '-'), dev('z')] },
    zx: { source: UNPOL, devices: [dev('z'), dev('x')] },
    zy: { source: UNPOL, devices: [dev('z'), dev('y')] },
    zxz: { source: UNPOL, devices: [dev('z'), dev('x'), dev('z')] },
    zxbz: { source: UNPOL, devices: [dev('z'), dev('x', 'both'), dev('z')] },
    zn: { source: UNPOL, devices: [dev('z'), dev('n', '+', 60, 0)] },
    px: { source: { kind: 'prepared', axis: 'x', sign: '+' }, devices: [dev('z')] },
    mystery: { source: { kind: 'mystery' }, devices: [dev('n', '+', 90, 0)] },
  };

  // Diagram geometry (SVG user units = CSS px).
  const H = 200, CY = 100, BX0 = 70, BX1 = 170, PUP = 76, PDN = 124;

  const $ = (s, el = document) => el.querySelector(s);
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const pct = (p) => +(p * 100).toFixed(1) + '%';
  const sw = (f) => (0.9 + 3.6 * f).toFixed(2);
  const dw = (f) => (2.6 + 4.4 * f).toFixed(2);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- state ---------- */

  const clampInt = (v, lo, hi, dflt) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const okAxis = (a) => (AXES.some(([k]) => k === a) ? a : 'z');
  const mkDev = (d = {}) => ({
    axis: okAxis(d.axis),
    theta: clampInt(d.theta, 0, 180, 45),
    phi: clampInt(d.phi, 0, 359, 0),
    pass: PASSES.includes(d.pass) ? d.pass : '+',
  });
  const mkSource = (s = {}, keep) => {
    const kind = ['unpolarized', 'prepared', 'mystery'].includes(s.kind) ? s.kind : 'unpolarized';
    const h = s.hidden || (keep && keep.hidden);
    return {
      kind,
      axis: okAxis(s.axis),
      theta: clampInt(s.theta, 0, 180, 45),
      phi: clampInt(s.phi, 0, 359, 0),
      sign: s.sign === '-' ? '-' : '+',
      hidden: h ? { theta: clampInt(h.theta, 0, 180, 90), phi: clampInt(h.phi, 0, 359, 0) } : P.randomDirection(),
    };
  };

  const S = {
    source: mkSource(UNPOL),
    devices: PRESETS.zx.devices.map(mkDev),
    revealed: false,
    perShot: 1000,
    counts: [], shown: [], fired: 0, shownFired: 0,
    streaming: false, timer: 0, theory: [], lastPath: '', solved: false, enter: -1,
  };

  /* ---------- links: the setup lives in the URL hash ---------- */
  // e.g. #u-zp-xp-zp  p: spin up goes on, m: spin down goes on, b: both (recombined)
  //      #sxp-zp      source prepared in |+x>;   #q-n90a0p  mystery source
  const axCode = (d) => (d.axis === 'n' ? `n${d.theta}a${d.phi}` : d.axis);
  const PASS_CODE = { '+': 'p', '-': 'm', both: 'b' };
  const CODE_PASS = { p: '+', m: '-', b: 'both' };
  const TOKEN = /^(z|x|y|n(\d{1,3})a(\d{1,3}))(p|m|b)$/;

  function encode(source, devices) {
    const src = source.kind === 'prepared' ? `s${axCode(source)}${source.sign === '-' ? 'm' : 'p'}`
      : source.kind === 'mystery' ? 'q' : 'u';
    return [src, ...devices.map((d) => axCode(d) + PASS_CODE[d.pass])].join('-');
  }
  function decode(str) {
    const parts = String(str).split('-');
    if (parts.length < 2 || parts.length > MAX + 1) return null;
    const ax = (m) => (m[1][0] === 'n' ? { axis: 'n', theta: +m[2], phi: +m[3] } : { axis: m[1] });
    let source;
    if (parts[0] === 'u') source = UNPOL;
    else if (parts[0] === 'q') source = { kind: 'mystery' };
    else if (parts[0][0] === 's') {
      const m = TOKEN.exec(parts[0].slice(1));
      if (!m || m[4] === 'b') return null;
      source = { kind: 'prepared', ...ax(m), sign: m[4] === 'm' ? '-' : '+' };
    } else return null;
    const devices = [];
    for (const p of parts.slice(1)) {
      const m = TOKEN.exec(p);
      if (!m) return null;
      devices.push(mkDev({ ...ax(m), pass: CODE_PASS[m[4]] }));
    }
    // A shared mystery link keeps this browser's hidden direction, if it has one.
    return { source: mkSource(source, S.source.kind === 'mystery' ? S.source : null), devices };
  }
  const currentCode = () => encode(S.source, S.devices);
  const presetCode = (p) => encode(mkSource(p.source), p.devices.map(mkDev));

  function syncHash() {
    const c = currentCode();
    if (location.hash.slice(1) === c) return;
    try { location.replace('#' + c); } catch (e) { /* hash unavailable in this viewer */ }
  }

  // Restore: link first, then this browser's last setup, then the default.
  try {
    const o = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (o) {
      if (o.source) S.source = mkSource(o.source);
      if (Array.isArray(o.devices) && o.devices.length) S.devices = o.devices.slice(0, MAX).map(mkDev);
      if (SHOTS.includes(o.perShot)) S.perShot = o.perShot;
      S.revealed = !!o.revealed;
    } else {
      const v1 = JSON.parse(localStorage.getItem('stern-gerlach-v1') || 'null');
      if (v1 && Array.isArray(v1.devices) && v1.devices.length) S.devices = v1.devices.slice(0, MAX).map(mkDev);
      if (v1 && SHOTS.includes(v1.perShot)) S.perShot = v1.perShot;
    }
  } catch (e) { /* storage unavailable: start from defaults */ }
  const fromLink = decode(location.hash.slice(1));
  if (fromLink) {
    if (fromLink.source.kind === 'mystery' && S.source.kind !== 'mystery') S.revealed = false;
    S.source = fromLink.source;
    S.devices = fromLink.devices;
  }

  const save = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ source: S.source, devices: S.devices, perShot: S.perShot, revealed: S.revealed }));
    } catch (e) { /* ignore */ }
  };

  const stage = $('#stage');
  const total = $('#total');
  const pathEl = $('#path');
  const tip = $('#tip');
  const presetSel = $('#preset');
  const plate = stage.parentElement;

  function resetCounts() {
    S.counts = S.devices.map(() => ({ in: 0, up: 0, down: 0 }));
    S.shown = S.devices.map(() => ({ in: 0, up: 0, down: 0 }));
    S.fired = S.shownFired = 0;
    S.lastPath = '';
  }

  /* ---------- kets ---------- */

  const axisName = (d) => (d.axis === 'n' ? 'n' : d.axis);
  const ket = (d, sign) => `|${sign === '-' ? MINUS : '+'}${axisName(d)}⟩`;
  function sourceKet() {
    const s = S.source;
    if (s.kind === 'prepared') return ket(s, s.sign);
    if (s.kind === 'mystery') return '|?⟩';
    return 'unpolarized';
  }
  // Colour of a beam: 'up' (red), 'dn' (blue), or 'mix' (black) when unpolarized or unknown.
  const toneOf = (sign) => (sign === '-' ? 'dn' : 'up');
  const sourceTone = () => (S.source.kind === 'prepared' ? toneOf(S.source.sign) : 'mix');
  // The state label and colour of the beam entering each device.
  function inputs() {
    const out = [{ ket: sourceKet(), tone: sourceTone() }];
    S.devices.slice(0, -1).forEach((d, i) =>
      out.push(S.theory[i].recombined ? out[i] : { ket: ket(d, d.pass), tone: toneOf(d.pass) }));
    return out;
  }

  /* ---------- drawing ---------- */

  function beam(d, flux, tone = 'mix', arrow = false) {
    const m = arrow ? ` marker-end="url(#arrow-${tone})"` : '';
    if (flux <= 1e-9) return `<path class="beam none ${tone}" d="${d}" stroke-width="1"${m}/>`;
    return `<path class="beam ${tone}" d="${d}" stroke-width="${sw(flux)}"${m}/><path class="dots ${tone}" d="${d}" stroke-width="${dw(flux)}"/>`;
  }

  function sourceSVG() {
    const label = { unpolarized: 'oven', prepared: 'prepared', mystery: 'mystery' }[S.source.kind];
    return `<svg viewBox="0 0 200 ${H}" width="200" height="${H}" role="img" aria-label="Source: ${S.source.kind} beam">
      <rect class="shade" x="11" y="69" width="62" height="72" rx="4"/>
      <rect class="oven-body" x="6" y="64" width="62" height="72" rx="4"/>
      <path class="line coil" d="M16 122 l6 -8 l6 8 l6 -8 l6 8 l6 -8 l6 8"/>
      <text class="tiny" x="37" y="92" text-anchor="middle">${label}</text>
      <rect class="shade" x="68" y="95" width="8" height="10"/>
      <rect class="shade" x="100" y="64" width="4" height="32"/>
      <rect class="shade" x="100" y="104" width="4" height="32"/>
      ${beam(`M76 ${CY} H200`, 1, sourceTone())}
      <text class="ket ${sourceTone()}" x="154" y="${CY - 12}" text-anchor="middle">${sourceKet()}</text>
    </svg>`;
  }

  function axisLabel(d) {
    const x = BX0 + 44, cx = (BX0 + BX1) / 2 + 3;
    if (d.axis !== 'n') return `<text class="axis" x="${x}" y="${CY + 12}" text-anchor="middle">${d.axis.toUpperCase()}</text>`;
    return `<text class="axis" x="${x}" y="${CY + 12}" text-anchor="middle">n̂</text>
      <text class="small" x="${cx}" y="${CY + 74}" text-anchor="middle">θ ${d.theta}°  φ ${d.phi}°</text>`;
  }

  function deviceSVG(i, d, th, last, input) {
    const W = last ? 320 : 240;
    const fUp = th.in * th.pUp, fDn = th.in * th.pDown;
    const name = d.axis === 'n' ? `tilted axis, theta ${d.theta} degrees, phi ${d.phi} degrees` : `${d.axis.toUpperCase()} axis`;
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Device ${i + 1}: Stern-Gerlach device along the ${name}">`;
    s += beam(`M0 ${CY} H${BX0}`, th.in, input.tone, true);
    if (i > 0) s += `<text class="ket ${input.tone}" x="${BX0 / 2 - 2}" y="${CY - 12}" text-anchor="middle">${input.ket}</text>`;

    if (last) {
      const dx = BX1 + 56;
      s += beam(`M${BX1} ${PUP} C${BX1 + 30} ${PUP} ${BX1 + 30} 56 ${dx - 2} 56`, fUp, 'up', true);
      s += beam(`M${BX1} ${PDN} C${BX1 + 30} ${PDN} ${BX1 + 30} 144 ${dx - 2} 144`, fDn, 'dn', true);
      for (const [y, k, label, ly] of [[56, 'up', `spin up ${ket(d, '+')}`, 28], [144, 'dn', `spin down ${ket(d, '-')}`, 182]]) {
        s += `<g class="detg ${k}" data-k="g${k}"><rect class="shade" x="${dx + 4}" y="${y - 16}" width="80" height="36" rx="4"/>
          <rect class="det" x="${dx}" y="${y - 20}" width="80" height="36" rx="4"/>
          <text class="detn" data-k="det${k}" x="${dx + 40}" y="${y + 5}" text-anchor="middle">0</text></g>
          <text class="tiny ${k}" x="${dx + 40}" y="${ly}" text-anchor="middle">${label}</text>`;
      }
    } else if (d.pass === 'both') {
      s += beam(`M${BX1} ${PUP} C${BX1 + 40} ${PUP} ${BX1 + 32} ${CY} ${W} ${CY}`, fUp, 'up');
      s += beam(`M${BX1} ${PDN} C${BX1 + 40} ${PDN} ${BX1 + 32} ${CY} ${W} ${CY}`, fDn, 'dn');
    } else {
      const upPass = d.pass !== '-';
      const py = upPass ? PUP : PDN, qy = upPass ? PDN : PUP;
      const qy2 = upPass ? qy + 16 : qy - 16;
      s += beam(`M${BX1} ${py} C${BX1 + 40} ${py} ${BX1 + 32} ${CY} ${W} ${CY}`, upPass ? fUp : fDn, upPass ? 'up' : 'dn');
      s += beam(`M${BX1} ${qy} L${BX1 + 34} ${qy2}`, upPass ? fDn : fUp, upPass ? 'dn' : 'up');
      s += `<rect class="shade" x="${BX1 + 34}" y="${qy2 - 14}" width="9" height="28" rx="1"/>`;
    }

    s += `<rect class="shade" x="${BX0 + 6}" y="58" width="${BX1 - BX0}" height="96"/>
      <rect class="box" x="${BX0}" y="52" width="${BX1 - BX0}" height="96"/>
      <text class="tiny" x="${BX0 + 8}" y="68">SG</text>
      ${axisLabel(d)}
      <text class="port up" x="${BX1 - 9}" y="${PUP + 6}" text-anchor="end">+</text>
      <text class="port dn" x="${BX1 - 9}" y="${PDN + 6}" text-anchor="end">${MINUS}</text>`;
    if (!last) {
      s += `<rect class="hit up" data-act="pass" data-v="+" x="${BX1 - 30}" y="44" width="${W - BX1 + 28}" height="${CY - 46}" rx="6"><title>Send the spin-up beam to device ${i + 2}</title></rect>
        <rect class="hit dn" data-act="pass" data-v="-" x="${BX1 - 30}" y="${CY + 2}" width="${W - BX1 + 28}" height="${CY - 46}" rx="6"><title>Send the spin-down beam to device ${i + 2}</title></rect>`;
    }
    return s + '</svg>';
  }

  // Axis buttons and angle sliders, shared by device cards and the source card.
  function axisControls(d, what) {
    const btns = AXES.map(([k, l]) =>
      `<button data-act="axis" data-v="${k}" aria-pressed="${d.axis === k}" aria-label="${k === 'n' ? 'Tilted axis' : l + ' axis'}">${l}</button>`).join('');
    const angles = d.axis !== 'n' ? '' : `<div class="angles">
        <label>θ<input type="range" min="0" max="180" value="${d.theta}" data-act="theta" aria-label="${what} polar angle theta"><output data-k="theta">${d.theta}°</output></label>
        <label>φ<input type="range" min="0" max="359" value="${d.phi}" data-act="phi" aria-label="${what} azimuthal angle phi"><output data-k="phi">${d.phi}°</output></label>
      </div>`;
    return `<div class="seg" role="group" aria-label="Axis of ${what}">${btns}</div>${angles}`;
  }

  function preparedNote(s) {
    return `Every electron starts in <span class="nw">${ket(s, s.sign)}</span>${s.axis === 'n' ? ` (θ\u00A0${s.theta}°, φ\u00A0${s.phi}°)` : ''}.`;
  }

  function sourceCard() {
    const s = S.source;
    const opt = (v, l) => `<option value="${v}"${s.kind === v ? ' selected' : ''}>${l}</option>`;
    let body;
    if (s.kind === 'prepared') {
      body = `<span class="lbl">Spin along</span>${axisControls(s, 'the source')}
        <div class="seg small sign" role="group" aria-label="Prepared spin">
          <button class="t-up" data-act="sign" data-v="+" aria-pressed="${s.sign !== '-'}">↑ Up</button><button class="t-dn" data-act="sign" data-v="-" aria-pressed="${s.sign === '-'}">↓ Down</button>
        </div>
        <p class="pred" data-k="srcnote">${preparedNote(s)}</p>`;
    } else if (s.kind === 'mystery') {
      body = `<p class="pred">Every electron has the same hidden spin direction. Tilt a device until it reads 100% spin up.</p>
        ${S.solved ? '<p class="found">Found it!</p>' : ''}
        ${S.revealed ? `<p class="reveal">Hidden: θ\u00A0${s.hidden.theta}°, φ\u00A0${s.hidden.phi}°</p>` : ''}
        <div class="btnrow">${S.revealed ? '' : '<button data-act="reveal">Reveal</button>'}<button data-act="newmystery">New mystery</button></div>`;
    } else {
      body = '<p class="pred">Hot atoms leave with random spin directions. Two slits narrow the beam.</p>';
    }
    return `<div class="card">
      <div class="head"><h2>Source</h2></div>
      <select data-act="kind" aria-label="Kind of beam">${opt('unpolarized', 'Unpolarized')}${opt('prepared', 'Prepared state')}${opt('mystery', 'Mystery state')}</select>
      ${body}
    </div>`;
  }

  function cardHTML(i, d, last, th) {
    const passBtn = (v, l, t) => `<button class="${t}" data-act="pass" data-v="${v}" aria-pressed="${d.pass === v}">${l}</button>`;
    const pass = last
      ? '<p class="row pred">Both beams go to the detectors.</p>'
      : `<div class="row"><span class="lbl">Send on to device ${i + 2}</span><div class="seg small" role="group" aria-label="Beam sent to device ${i + 2}">
          ${passBtn('+', '↑ Up', 't-up')}${passBtn('-', '↓ Down', 't-dn')}${passBtn('both', 'Both', 't-both')}
        </div></div>`;
    const remove = S.devices.length > 1
      ? `<button class="x" data-act="remove" aria-label="Remove device ${i + 1}" title="Remove device">×</button>` : '';
    const results = th.recombined
      ? `<table class="tally"><tbody><tr><th scope="row">Entered</th><td class="big-n" data-k="in">0</td></tr></tbody></table>
        <p class="pred">Not measured. Both beams merge again with no record of the path, so the spin state passes through unchanged.</p>`
      : `<table class="tally"><tbody>
          <tr><th scope="row">Entered</th><td class="big-n" data-k="in">0</td><td class="pct"></td></tr>
          <tr class="up"><th scope="row"><span class="arw">↑</span> Spin up</th><td data-k="up">0</td><td class="pct" data-k="uppct">—</td></tr>
          <tr class="dn"><th scope="row"><span class="arw">↓</span> Spin down</th><td data-k="down">0</td><td class="pct" data-k="dnpct">—</td></tr>
        </tbody></table>
        <div class="split" data-k="split" aria-hidden="true"><i data-k="bar"></i><b data-k="tick"></b></div>
        <div class="range" aria-hidden="true"><u data-k="range"></u></div>
        <p class="pred" data-k="pred"></p>`;
    return `<div class="card">
      <div class="head"><h2>Device ${i + 1}</h2>${remove}</div>
      ${axisControls(d, `device ${i + 1}`)}
      ${results}
      ${pass}
    </div>`;
  }

  function render() {
    S.theory = P.theory(S.devices, S.source);
    const n = S.devices.length;
    let html = `<div class="col src"><div class="fig" data-k="fig"></div>${sourceCard()}</div>`;
    S.devices.forEach((d, i) => {
      const last = i === n - 1;
      html += `<div class="col dev${last ? ' last' : ''}" data-i="${i}"><div class="fig" data-k="fig"></div>${cardHTML(i, d, last, S.theory[i])}</div>`;
    });
    html += n < MAX
      ? '<div class="col add"><button class="addbtn" data-act="add"><span class="plus">+</span> Add device</button></div>'
      : `<div class="col add"><p class="maxnote">Up to ${MAX} devices.</p></div>`;
    stage.innerHTML = html;
    if (S.enter >= 0) $(`.col.dev[data-i="${S.enter}"]`, stage)?.classList.add('enter');
    S.enter = -1;
    drawDevices();
    edge();
  }

  // Redraw the diagrams and predictions (they depend only on the setup).
  function drawDevices() {
    S.theory = P.theory(S.devices, S.source);
    const ins = inputs();
    const n = S.devices.length;
    $('.col.src [data-k=fig]', stage).innerHTML = sourceSVG();
    stage.querySelectorAll('.col.dev').forEach((col) => {
      const i = Number(col.dataset.i);
      const th = S.theory[i];
      $('[data-k=fig]', col).innerHTML = deviceSVG(i, S.devices[i], th, i === n - 1, ins[i]);
      const tick = $('[data-k=tick]', col);
      if (tick) tick.style.left = (th.pUp * 100).toFixed(2) + '%';
      const pred = $('[data-k=pred]', col);
      if (pred) {
        pred.textContent = th.in > 1e-9
          ? `Theory: ${pct(th.pUp)} up, ${pct(th.pDown)} down. Gets ${pct(th.in)} of the source beam.`
          : 'No electrons can reach this device.';
      }
    });
    const code = currentCode();
    const match = Object.keys(PRESETS).find((k) => presetCode(PRESETS[k]) === code);
    presetSel.value = match || 'custom';
    updateCounts();
  }

  function updateCounts() {
    stage.querySelectorAll('.col.dev').forEach((col) => {
      const i = Number(col.dataset.i);
      const c = S.shown[i], th = S.theory[i];
      if (!c || !th) return;
      const set = (k, v) => { const el = $(`[data-k=${k}]`, col); if (el) el.textContent = v; };
      set('in', fmt(c.in)); set('up', fmt(c.up)); set('down', fmt(c.down));
      set('detup', fmt(c.up)); set('detdn', fmt(c.down));
      const sum = c.up + c.down;
      set('uppct', sum ? pct(c.up / sum) : '—');
      set('dnpct', sum ? pct(c.down / sum) : '—');
      const bar = $('[data-k=bar]', col);
      if (bar) bar.style.width = sum ? (c.up / sum * 100).toFixed(2) + '%' : '0';
      $('[data-k=split]', col)?.classList.toggle('has', sum > 0);
      // Bracket: where the measured spin-up fraction lands in 95% of runs this size.
      const range = $('[data-k=range]', col);
      if (range) {
        const sd = sum ? Math.sqrt(th.pUp * th.pDown / sum) : 0;
        const lo = Math.max(0, th.pUp - 2 * sd), hi = Math.min(1, th.pUp + 2 * sd);
        range.style.left = (lo * 100).toFixed(2) + '%';
        range.style.width = ((hi - lo) * 100).toFixed(2) + '%';
        range.style.visibility = hi - lo > 0.004 ? 'visible' : 'hidden';
      }
    });
    const lastIn = S.shown.length ? S.shown[S.shown.length - 1].in : 0;
    total.textContent = S.fired
      ? `${fmt(S.shownFired)} electron${Math.round(S.shownFired) === 1 ? '' : 's'} fired · ${fmt(lastIn)} reached device ${S.devices.length}`
      : 'No electrons fired yet. Press Fire to start.';
    pathEl.innerHTML = S.lastPath;
    pathEl.hidden = !S.lastPath;
  }

  // Fade the right edge while more of the apparatus is off to the side.
  function edge() {
    const wide = stage.scrollWidth > stage.clientWidth + 4;
    plate.classList.toggle('more', stage.scrollLeft + stage.clientWidth < stage.scrollWidth - 4);
    tip.textContent = (wide ? 'Scroll sideways to see every device. ' : '') + `Click a + or ${MINUS} port on a box to choose which beam continues.`;
  }
  stage.addEventListener('scroll', edge, { passive: true });
  window.addEventListener('resize', edge);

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

  // Describe one electron's trip from its tallies.
  function describe(r) {
    const steps = [];
    let end = '';
    const last = r.length - 1;
    for (let i = 0; i <= last; i++) {
      const t = r[i];
      if (!t.in) break;
      if (S.theory[i].recombined) { steps.push(`passed device ${i + 1}`); continue; }
      const up = t.up > 0;
      steps.push(`${up ? '<span class="up">↑ up</span>' : '<span class="dn">↓ down</span>'} at device ${i + 1}`);
      if (i === last) end = `then hit the ${up ? '<span class="up">spin-up</span>' : '<span class="dn">spin-down</span>'} detector`;
      else if ((S.devices[i].pass === '-') === up) { end = 'then blocked'; break; }
    }
    return `Electron ${fmt(S.fired)}: ${steps.join(', ')}, ${end}.`;
  }

  function pulse(k, cls, ms) {
    const g = $(`.col.last [data-k=g${k}]`, stage);
    if (!g) return;
    g.classList.remove(cls);
    void g.getBBox();
    g.classList.add(cls);
    setTimeout(() => g.classList.remove(cls), ms);
  }

  /* ---------- sound: an optional Geiger-counter click ---------- */

  let ac = null, soundOn = false;
  function audio() {
    if (!ac) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      try { ac = new C(); } catch (e) { return null; }
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }
  function blip(freq, when = 0, dur = 0.07, vol = 0.12, type = 'triangle') {
    const a = soundOn && audio();
    if (!a) return;
    const t = a.currentTime + when, o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  const crackle = (n) => { for (let k = 0; k < n; k++) blip(1600 + Math.random() * 1400, Math.random() * 0.18, 0.012, 0.05, 'square'); };
  const fanfare = () => [523, 659, 784, 1047].forEach((f, k) => blip(f, k * 0.09, 0.16, 0.1));

  /* ---------- the mystery hunt ---------- */

  function confetti() {
    if (reduceMotion.matches) return;
    const colors = ['var(--up)', 'var(--down)', 'var(--pop)', 'var(--ink)'];
    const box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    let html = '';
    for (let k = 0; k < 80; k++) {
      const size = 6 + Math.random() * 7;
      html += `<i style="left:${(Math.random() * 100).toFixed(1)}%;width:${size.toFixed(1)}px;height:${(size * 0.55).toFixed(1)}px;background:${colors[k % 4]};--dx:${((Math.random() - 0.5) * 180).toFixed(0)}px;--rot:${(Math.random() * 900 - 450).toFixed(0)}deg;animation-delay:${(Math.random() * 0.3).toFixed(2)}s;animation-duration:${(1.2 + Math.random() * 0.9).toFixed(2)}s"></i>`;
    }
    box.innerHTML = html;
    plate.appendChild(box);
    setTimeout(() => box.remove(), 2600);
  }

  // Solved when the first device to measure the hidden state reads (nearly) all spin up.
  function checkMystery() {
    if (S.source.kind !== 'mystery' || S.solved || S.revealed) return false;
    let i = 0;
    while (i < S.devices.length - 1 && S.theory[i].recombined) i++;
    if (S.counts[i].in < 50 || S.theory[i].pUp < 0.9993) return false;
    S.solved = S.revealed = true;
    save();
    render();
    confetti();
    fanfare();
    return true;
  }

  function fire(count) {
    if (!S.devices.length) return;
    const r = P.simulate(S.devices, count, Math.random, S.source);
    r.forEach((t, i) => { S.counts[i].in += t.in; S.counts[i].up += t.up; S.counts[i].down += t.down; });
    S.fired += count;
    const end = r[r.length - 1];
    if (count === 1) {
      S.lastPath = describe(r);
      if (end.up) blip(880); else if (end.down) blip(523); else blip(150, 0, 0.06, 0.08, 'square');
    } else {
      S.lastPath = '';
      crackle(Math.min(10, 2 + Math.round(Math.log10(count) * 2)));
    }
    checkMystery();
    if (count === 1) {
      if (end.up) pulse('up', 'click', 260);
      if (end.down) pulse('dn', 'click', 260);
    } else {
      if (end.up) pulse('up', 'bump', 200);
      if (end.down) pulse('dn', 'bump', 200);
    }
    flow();
    kick();
  }

  /* ---------- changes ---------- */

  function snapCounts() {
    S.shown = S.counts.map((c) => ({ ...c }));
    S.shownFired = S.fired;
  }

  // The setup changed: old counts no longer describe the apparatus.
  function changed({ rebuild = true, focus = null } = {}) {
    resetCounts();
    snapCounts();
    save();
    syncHash();
    if (rebuild) render(); else drawDevices();
    if (focus) {
      const el = stage.querySelector(focus);
      if (el) el.focus();
    }
  }

  const colSel = (col) => (col.classList.contains('src') ? '.col.src' : `.col.dev[data-i="${col.dataset.i}"]`);

  stage.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || el.tagName === 'SELECT') return;
    const act = el.dataset.act, v = el.dataset.v;
    const col = el.closest('.col');
    const isSrc = !!(col && col.classList.contains('src'));
    const i = col && !isSrc ? Number(col.dataset.i) : -1;
    const target = isSrc ? S.source : S.devices[i];
    const inSvg = !!el.closest('svg');
    const refocus = (sel) => (inSvg ? null : `${colSel(col)} ${sel}`);

    if (act === 'add') {
      if (S.devices.length >= MAX) return;
      S.devices.push(mkDev());
      S.enter = S.devices.length - 1;
      changed();
      const btn = $('.addbtn', stage);
      (btn || $(`.col.dev[data-i="${S.devices.length - 1}"] [data-act=axis][aria-pressed=true]`, stage))?.focus();
      stage.scrollTo({ left: stage.scrollWidth, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      return;
    }
    if (act === 'reveal') {
      S.revealed = true;
      save();
      render();
      $('.col.src [data-act=newmystery]', stage)?.focus();
      return;
    }
    if (act === 'newmystery') {
      S.source.hidden = P.randomDirection();
      S.revealed = S.solved = false;
      changed({ focus: '.col.src [data-act=reveal]' });
      return;
    }
    if (!target) return;
    if (act === 'remove') {
      S.devices.splice(i, 1);
      const next = Math.min(i, S.devices.length - 1);
      changed({ focus: `.col.dev[data-i="${next}"] .x` });
      if (!stage.contains(document.activeElement)) $('.addbtn', stage)?.focus();
      return;
    }
    if (act === 'axis' && target.axis !== v) {
      target.axis = v;
      changed({ focus: refocus(`[data-act=axis][data-v="${v}"]`) });
      return;
    }
    if (act === 'sign' && target.sign !== v) {
      target.sign = v;
      changed({ focus: refocus(`[data-act=sign][data-v="${v}"]`) });
      return;
    }
    if (act === 'pass' && target.pass !== v) {
      target.pass = v;
      changed({ focus: refocus(`button[data-act=pass][data-v="${v}"]`) });
    }
  });

  stage.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.act !== 'kind') return;
    S.source.kind = el.value;
    if (el.value === 'mystery') { S.source.hidden = P.randomDirection(); S.revealed = S.solved = false; }
    changed({ focus: '.col.src select' });
  });

  stage.addEventListener('input', (e) => {
    const el = e.target;
    const act = el.dataset.act;
    if (act !== 'theta' && act !== 'phi') return;
    const col = el.closest('.col');
    const isSrc = col.classList.contains('src');
    const target = isSrc ? S.source : S.devices[Number(col.dataset.i)];
    target[act] = Number(el.value);
    $(`output[data-k=${act}]`, col).textContent = el.value + '°';
    if (isSrc) {
      const note = $('[data-k=srcnote]', col);
      if (note) note.innerHTML = preparedNote(S.source);
    }
    changed({ rebuild: false });
  });

  $('#shot').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S.perShot = Number(b.dataset.n);
    syncShots();
    save();
    if (S.streaming) { streamBtn.click(); streamBtn.click(); }
  });
  function syncShots() {
    document.querySelectorAll('#shot button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.n) === S.perShot)));
    $('#fire').textContent = S.perShot === 1 ? 'Fire one electron' : 'Fire beam';
  }

  const fireBtn = $('#fire');
  fireBtn.addEventListener('click', () => fire(S.perShot));

  const soundBtn = $('#sound');
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    if (soundOn) audio();
    soundBtn.setAttribute('aria-pressed', String(soundOn));
    soundBtn.textContent = soundOn ? 'Sound on' : 'Sound off';
    if (soundOn) blip(880);
  });

  // F fires (hold it down for a burst), S starts and stops the stream.
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'f') {
      e.preventDefault();
      fireBtn.classList.add('pressed');
      setTimeout(() => fireBtn.classList.remove('pressed'), 110);
      fire(S.perShot);
    } else if (k === 's' && !e.repeat) {
      e.preventDefault();
      streamBtn.click();
    }
  });

  const streamBtn = $('#stream');
  streamBtn.addEventListener('click', () => {
    S.streaming = !S.streaming;
    streamBtn.setAttribute('aria-pressed', String(S.streaming));
    streamBtn.textContent = S.streaming ? 'Stop' : 'Stream';
    clearInterval(S.timer);
    if (S.streaming) {
      stage.classList.add('flow');
      S.timer = setInterval(() => fire(Math.max(1, Math.round(S.perShot / 25))), S.perShot === 1 ? 160 : 80);
    } else {
      flow();
    }
  });

  $('#reset').addEventListener('click', () => { resetCounts(); updateCounts(); });

  function applySetup(setup) {
    const wasMystery = S.source.kind === 'mystery';
    S.source = setup.source;
    S.devices = setup.devices;
    if (S.source.kind === 'mystery' && !wasMystery) S.revealed = false;
  }

  presetSel.addEventListener('change', () => {
    const p = PRESETS[presetSel.value];
    if (!p) return;
    applySetup({ source: mkSource(p.source), devices: p.devices.map(mkDev) });
    if (S.source.kind === 'mystery') { S.source.hidden = P.randomDirection(); S.revealed = S.solved = false; }
    changed();
    if (S.perShot > 1) fire(S.perShot);
  });

  window.addEventListener('hashchange', () => {
    const c = location.hash.slice(1);
    if (c === currentCode()) return;
    const setup = decode(c);
    if (!setup) return;
    applySetup(setup);
    changed();
  });

  resetCounts();
  syncShots();
  render();
  syncHash();
  fire(S.perShot);
}
