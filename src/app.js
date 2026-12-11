{
  const P = window.SGPhysics;
  const MAX = 12;
  const SHOTS = [1, 100, 1000, 10000, 100000];
  const AXES = [['z', 'Z'], ['x', 'X'], ['y', 'Y'], ['n', 'n̂']];
  const CARDINAL = { z: { theta: 0, phi: 0 }, x: { theta: 90, phi: 0 }, y: { theta: 90, phi: 90 } };
  const STORE = 'stern-gerlach-v3';
  const DONE_KEY = 'stern-gerlach-challenges';
  const MINUS = '−';
  const DEG = Math.PI / 180;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const pct = (p) => +(p * 100).toFixed(1) + '%';
  const sw = (f) => (0.9 + 3.6 * f).toFixed(2);
  const dw = (f) => (2.6 + 4.4 * f).toFixed(2);
  const near = (a, b, eps = 0.0005) => Math.abs(a - b) < eps;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- the apparatus as a tree ---------- */

  const DET = () => ({ kind: 'detector' });
  const BLK = () => ({ kind: 'block' });
  const dev = (node) => ({ kind: 'device', node });
  const M = (axis, up, down, extra = {}) => ({ axis, mode: 'measure', up: up || DET(), down: down || DET(), ...extra });
  const R = (axis, out) => ({ axis, mode: 'recombine', out: out || DET() });
  const UNPOL = { kind: 'unpolarized' };
  const PRESETS = {
    z: () => ({ source: UNPOL, root: M('z') }),
    zz: () => ({ source: UNPOL, root: M('z', dev(M('z')), BLK()) }),
    zmz: () => ({ source: UNPOL, root: M('z', BLK(), dev(M('z'))) }),
    zx: () => ({ source: UNPOL, root: M('z', dev(M('x')), BLK()) }),
    zy: () => ({ source: UNPOL, root: M('z', dev(M('y')), BLK()) }),
    zxz: () => ({ source: UNPOL, root: M('z', dev(M('x', dev(M('z')), BLK())), BLK()) }),
    zxbz: () => ({ source: UNPOL, root: M('z', dev(R('x', dev(M('z')))), BLK()) }),
    zxx: () => ({ source: UNPOL, root: M('z', dev(M('x')), dev(M('x'))) }),
    zzz: () => ({ source: UNPOL, root: M('z', dev(M('z')), dev(M('z'))) }),
    zn: () => ({ source: UNPOL, root: M('z', dev(M('n', null, null, { theta: 60, phi: 0 })), BLK()) }),
    px: () => ({ source: { kind: 'prepared', axis: 'x', sign: '+' }, root: M('z') }),
    mystery: () => ({ source: { kind: 'mystery' }, root: M('n', null, null, { theta: 90, phi: 0 }) }),
  };

  let uid = 0;
  const clampInt = (v, lo, hi, dflt) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const okAxis = (a) => (AXES.some(([k]) => k === a) ? a : 'z');
  function mkNode(n = {}, keepIds = false, depth = 0) {
    const axis = okAxis(n.axis);
    const id = keepIds && Number.isInteger(n.id) && n.id > 0 ? n.id : ++uid;
    uid = Math.max(uid, id);
    const node = {
      id, axis,
      theta: axis === 'n' ? clampInt(n.theta, 0, 180, 45) : CARDINAL[axis].theta,
      phi: axis === 'n' ? clampInt(n.phi, 0, 359, 0) : CARDINAL[axis].phi,
      mode: n.mode === 'recombine' ? 'recombine' : 'measure',
    };
    const port = (p) => (p && p.kind === 'device' && p.node && depth < 40 ? dev(mkNode(p.node, keepIds, depth + 1))
      : p && p.kind === 'block' ? BLK() : DET());
    if (node.mode === 'recombine') { node.out = port(n.out); node.up = DET(); node.down = DET(); }
    else { node.up = port(n.up); node.down = port(n.down); node.out = DET(); }
    return node;
  }
  function mkSource(s = {}, keep) {
    const kind = ['unpolarized', 'prepared', 'mystery'].includes(s.kind) ? s.kind : 'unpolarized';
    const axis = okAxis(s.axis);
    const h = s.hidden || (keep && keep.hidden);
    return {
      kind, axis,
      theta: axis === 'n' ? clampInt(s.theta, 0, 180, 45) : CARDINAL[axis].theta,
      phi: axis === 'n' ? clampInt(s.phi, 0, 359, 0) : CARDINAL[axis].phi,
      sign: s.sign === '-' ? '-' : '+',
      hidden: h ? { theta: clampInt(h.theta, 0, 180, 90), phi: clampInt(h.phi, 0, 359, 0) } : P.randomDirection(),
    };
  }
  const devices = (root = S.root) => { const a = []; P.walk(root, (n) => a.push(n)); return a; };

  const S = {
    source: mkSource(UNPOL),
    root: mkNode(PRESETS.zx().root),
    sel: null,
    perShot: 1000,
    revealed: false, solved: false,
    counts: new Map(), shown: new Map(), hist: new Map(),
    fired: 0, shownFired: 0, streaming: false, timer: 0,
    th: new Map(), index: new Map(), inputs: new Map(),
    lastPath: '', enter: null,
    earned: false, booting: true,
    view: { yaw: -32, pitch: 18 },
  };

  /* ---------- links: the setup lives in the URL hash ---------- */
  // Source token, then the tree in preorder. A device is its axis plus s (splits and
  // measures) or r (recombines); its ports follow: d detector, k block, or a device.
  //   #u-zs-xs-d-d-k   unpolarized oven; Z sends spin up to an X device, blocks spin down
  // Older chain links (#u-zp-xp-zp) still load.
  const axCode = (d) => (d.axis === 'n' ? `n${d.theta}a${d.phi}` : d.axis);
  const AX = '(z|x|y|n(\\d{1,3})a(\\d{1,3}))';
  const DEV_TOKEN = new RegExp(`^${AX}(s|r)$`);
  const OLD_TOKEN = new RegExp(`^${AX}(p|m|b)$`);
  const SRC_TOKEN = new RegExp(`^s${AX}(p|m)$`);
  const axOf = (m) => (m[1][0] === 'n' ? { axis: 'n', theta: +m[2], phi: +m[3] } : { axis: m[1] });

  function encode(source, root) {
    const toks = [source.kind === 'prepared' ? `s${axCode(source)}${source.sign === '-' ? 'm' : 'p'}`
      : source.kind === 'mystery' ? 'q' : 'u'];
    (function enc(port) {
      if (port.kind !== 'device') { toks.push(port.kind === 'block' ? 'k' : 'd'); return; }
      const n = port.node;
      toks.push(axCode(n) + (n.mode === 'recombine' ? 'r' : 's'));
      if (n.mode === 'recombine') enc(n.out); else { enc(n.up); enc(n.down); }
    })(dev(root));
    return toks.join('-');
  }
  function decode(str) {
    const parts = String(str).split('-');
    if (parts.length < 2 || parts.length > 4 * MAX + 2) return null;
    let source;
    if (parts[0] === 'u') source = UNPOL;
    else if (parts[0] === 'q') source = { kind: 'mystery' };
    else {
      const m = SRC_TOKEN.exec(parts[0]);
      if (!m) return null;
      source = { kind: 'prepared', ...axOf(m), sign: m[4] === 'm' ? '-' : '+' };
    }
    const rest = parts.slice(1);
    let root;
    if (rest.every((t) => OLD_TOKEN.test(t))) {
      if (rest.length > MAX) return null;
      root = P.chain(rest.map((t) => { const m = OLD_TOKEN.exec(t); return { ...axOf(m), pass: { p: '+', m: '-', b: 'both' }[m[4]] }; }));
    } else {
      let i = 0, count = 0;
      const port = () => {
        const t = rest[i++];
        if (t === 'd') return DET();
        if (t === 'k') return BLK();
        const m = t && DEV_TOKEN.exec(t);
        if (!m || ++count > MAX) throw new Error('bad link');
        const node = { ...axOf(m), mode: m[4] === 'r' ? 'recombine' : 'measure' };
        if (node.mode === 'recombine') node.out = port(); else { node.up = port(); node.down = port(); }
        return dev(node);
      };
      try {
        const p = port();
        if (i !== rest.length || p.kind !== 'device') return null;
        root = p.node;
      } catch (e) { return null; }
    }
    return { source: mkSource(source, S.source.kind === 'mystery' ? S.source : null), root: mkNode(root) };
  }
  const currentCode = () => encode(S.source, S.root);
  const presetMatch = () => {
    const code = currentCode();
    return Object.keys(PRESETS).find((k) => { const p = PRESETS[k](); return encode(mkSource(p.source), mkNode(p.root)) === code; });
  };
  function syncHash() {
    const c = currentCode();
    if (location.hash.slice(1) === c) return;
    try { location.replace('#' + c); } catch (e) { /* hash unavailable in this viewer */ }
  }

  /* ---------- restore: link, then this browser's last setup, then the default ---------- */

  try {
    const o = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (o && o.root) {
      S.source = mkSource(o.source);
      S.root = mkNode(o.root);
      S.revealed = !!o.revealed;
      if (SHOTS.includes(o.perShot)) S.perShot = o.perShot;
      if (o.view) S.view = { yaw: Number(o.view.yaw) || -32, pitch: Math.max(-80, Math.min(80, Number(o.view.pitch) || 18)) };
    } else {
      const v2 = JSON.parse(localStorage.getItem('stern-gerlach-v2') || 'null');
      if (v2 && Array.isArray(v2.devices) && v2.devices.length) {
        S.root = mkNode(P.chain(v2.devices.slice(0, MAX)));
        if (v2.source) S.source = mkSource(v2.source);
        S.revealed = !!v2.revealed;
        if (SHOTS.includes(v2.perShot)) S.perShot = v2.perShot;
      }
    }
  } catch (e) { /* storage unavailable: start from defaults */ }
  const fromLink = decode(location.hash.slice(1));
  if (fromLink) {
    if (fromLink.source.kind === 'mystery' && S.source.kind !== 'mystery') S.revealed = false;
    S.source = fromLink.source;
    S.root = fromLink.root;
  }

  const save = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ source: S.source, root: S.root, perShot: S.perShot, revealed: S.revealed, view: S.view }));
    } catch (e) { /* ignore */ }
  };

  const stage = $('#stage');
  const plate = stage.closest('.plate');
  const total = $('#total');
  const pathEl = $('#path');
  const presetSel = $('#preset');
  const insp = $('#inspector');

  /* ---------- derived state ---------- */

  const axisName = (d) => (d.axis === 'n' ? 'n' : d.axis);
  const ket = (d, sign) => `|${sign === '-' ? MINUS : '+'}${axisName(d)}⟩`;
  const sourceKet = () => (S.source.kind === 'prepared' ? ket(S.source, S.source.sign) : S.source.kind === 'mystery' ? '|?⟩' : 'unpolarized');
  const sourceTone = () => (S.source.kind === 'prepared' ? (S.source.sign === '-' ? 'dn' : 'up') : 'mix');
  const portInfo = (n, via) => (via === 'up' ? { tone: 'up', ket: ket(n, '+') } : via === 'down' ? { tone: 'dn', ket: ket(n, '-') } : S.inputs.get(n.id));
  const vec = (d) => P.axisVector(d);

  // Number the devices, remember parents, and work out the predictions.
  function reindex() {
    S.index = new Map();
    S.inputs = new Map();
    let k = 0;
    P.walk(S.root, (n, parent, via, depth) => {
      S.index.set(n.id, { node: n, parent, via, depth, num: ++k });
      S.inputs.set(n.id, parent ? portInfo(parent, via) : { tone: sourceTone(), ket: sourceKet() });
    });
    S.th = new Map();
    P.theory(S.root, S.source).forEach((v, n) => S.th.set(n.id, v));
    if (S.sel !== 'src' && !S.index.has(S.sel)) S.sel = S.root.id;
  }
  const nodeById = (id) => S.index.get(id)?.node;
  const target = () => (S.sel === 'src' ? S.source : nodeById(S.sel));

  function resetCounts() {
    S.counts = new Map(); S.shown = new Map(); S.hist = new Map();
    for (const id of S.index.keys()) {
      S.counts.set(id, { in: 0, up: 0, down: 0 });
      S.shown.set(id, { in: 0, up: 0, down: 0 });
      S.hist.set(id, []);
    }
    S.fired = S.shownFired = 0;
    S.lastPath = '';
  }

  /* ---------- layout ---------- */

  const BW = 96, BH = 80, COL = 236, SRC_W = 232, PAD = 24, PDY = 20, GAP = 14;
  // Vertical reach of each kind of thing about its centre line: a box with its readout, a detector, a block.
  const EXT = { node: [-54, 86], detector: [-38, 26], block: [-26, 26] };

  // A tidy tree: measure each subtree's outline column by column, then pack siblings as
  // close as the outlines allow. A beam that feeds a device runs straight on; a detector
  // or block beside it tucks in above or below.
  function layout() {
    const L = { nodes: new Map(), terms: new Map(), width: 0, height: 0 };
    function measure(port) {
      if (port.kind !== 'device') return { port, cont: [EXT[port.kind]], kids: [] };
      const n = port.node;
      const kids = (n.mode === 'recombine' ? [['out', n.out]] : [['up', n.up], ['down', n.down]])
        .map(([via, p]) => ({ via, m: measure(p), dy: 0 }));
      if (kids.length === 2) {
        const [a, b] = kids;
        const ad = a.m.port.kind === 'device', bd = b.m.port.kind === 'device';
        if (ad && !bd) b.dy = a.m.cont[0][1] - b.m.cont[0][0] + GAP;
        else if (!ad && bd) a.dy = b.m.cont[0][0] - a.m.cont[0][1] - GAP;
        else {
          let sep = ad ? 0 : 92;
          for (let k = 0; k < Math.min(a.m.cont.length, b.m.cont.length); k++) sep = Math.max(sep, a.m.cont[k][1] - b.m.cont[k][0] + GAP);
          a.dy = -sep / 2; b.dy = sep / 2;
        }
      }
      const cont = [EXT.node];
      for (const { m, dy } of kids) {
        m.cont.forEach(([t, b], k) => {
          const c = cont[k + 1];
          cont[k + 1] = c ? [Math.min(c[0], t + dy), Math.max(c[1], b + dy)] : [t + dy, b + dy];
        });
      }
      return { port, cont, kids };
    }
    const root = measure(dev(S.root));
    let top = -54, bottom = 54; // the source
    for (const [t, b] of root.cont) { top = Math.min(top, t); bottom = Math.max(bottom, b); }
    (function place(m, depth, y, parent, via) {
      const x = PAD + SRC_W + depth * COL;
      if (m.port.kind === 'device') {
        L.nodes.set(m.port.node.id, { x, y });
        for (const k of m.kids) place(k.m, depth + 1, y + k.dy, m.port.node, k.via);
      } else {
        L.terms.set(`${parent.id}:${via}`, { x, y, kind: m.port.kind, parent, via });
      }
    })(root, 0, PAD - top, null, null);
    L.width = PAD + SRC_W + (root.cont.length - 1) * COL + 96 + PAD;
    L.height = bottom - top + 2 * PAD;
    return L;
  }

  /* ---------- drawing the apparatus ---------- */

  function beam(d, flux, tone, arrow, seg) {
    const m = arrow ? ` marker-end="url(#arrow-${tone})"` : '';
    const inner = flux <= 1e-9
      ? `<path class="beam none ${tone}" d="${d}" stroke-width="1"${m}/>`
      : `<path class="beam ${tone}" d="${d}" stroke-width="${sw(flux)}"${m}/><path class="dots ${tone}" d="${d}" stroke-width="${dw(flux)}"/>`;
    return `<g class="seg" data-seg="${seg}">${inner}</g>`;
  }
  const curve = (x1, y1, x2, y2) => `M${x1} ${y1} C${x1 + 52} ${y1} ${x2 - 52} ${y2} ${x2} ${y2}`;

  function axisLabel(n, x, y) {
    const cx = x + BW / 2 - 4;
    if (n.axis !== 'n') return `<text class="axis" x="${cx}" y="${y + 12}" text-anchor="middle">${n.axis.toUpperCase()}</text>`;
    return `<text class="axis" x="${cx}" y="${y + 6}" text-anchor="middle">n̂</text>
      <text class="small" x="${cx}" y="${y + 29}" text-anchor="middle">${n.theta}°, ${n.phi}°</text>`;
  }

  function drawDiagram() {
    const L = layout();
    const full = devices().length >= MAX;
    const rootPos = L.nodes.get(S.root.id);
    const sy = rootPos.y;
    let s = `<svg viewBox="0 0 ${L.width} ${L.height}" width="${L.width}" height="${L.height}" role="group" aria-label="Apparatus">`;

    // Source
    const st = sourceTone();
    const label = { unpolarized: 'oven', prepared: 'prepared', mystery: 'mystery' }[S.source.kind];
    s += `<g class="node src${S.sel === 'src' ? ' sel' : ''}" data-sel="src" role="button" tabindex="0" aria-label="Source: ${S.source.kind} beam. Select to change it.">
      <rect class="halo" x="${PAD - 6}" y="${sy - 46}" width="86" height="96" rx="12"/>
      <rect class="shade" x="${PAD + 11}" y="${sy - 31}" width="62" height="72" rx="4"/>
      <rect class="oven-body" x="${PAD + 6}" y="${sy - 36}" width="62" height="72" rx="4"/>
      <path class="line coil" d="M${PAD + 16} ${sy + 22} l6 -8 l6 8 l6 -8 l6 8 l6 -8 l6 8"/>
      <text class="tiny" x="${PAD + 37}" y="${sy - 8}" text-anchor="middle">${label}</text>
    </g>
    <rect class="shade" x="${PAD + 68}" y="${sy - 5}" width="8" height="10"/>
    <rect class="shade" x="${PAD + 104}" y="${sy - 36}" width="4" height="32"/>
    <rect class="shade" x="${PAD + 104}" y="${sy + 4}" width="4" height="32"/>
    ${beam(`M${PAD + 76} ${sy} H${rootPos.x}`, 1, st, true, 'src')}
    <text class="ket ${st}" x="${(PAD + 108 + rootPos.x) / 2}" y="${sy - 12}" text-anchor="middle">${sourceKet()}</text>`;

    // Beams and terminals first, boxes on top.
    let boxes = '';
    for (const [id, pos] of L.nodes) {
      const n = nodeById(id), info = S.index.get(id), th = S.th.get(id);
      const { x, y } = pos;
      const outs = n.mode === 'recombine'
        ? [['out', y, th.in, S.inputs.get(id).tone]]
        : [['up', y - PDY, th.in * th.pUp, 'up'], ['down', y + PDY, th.in * th.pDown, 'dn']];
      for (const [via, py, flux, tone] of outs) {
        const port = n[via];
        const seg = `${id}:${via}`;
        if (port.kind === 'device') {
          const c = L.nodes.get(port.node.id);
          s += beam(curve(x + BW, py, c.x, c.y), flux, tone, true, seg);
        } else {
          const t = L.terms.get(seg);
          const ex = port.kind === 'detector' ? t.x - 26 : t.x - 44;
          s += beam(curve(x + BW, py, ex, t.y), flux, tone, port.kind === 'detector', seg);
        }
      }
      // Counts beside each port (detectors carry their own).
      if (n.mode === 'measure') {
        if (n.up.kind !== 'detector') s += `<text class="pc up" x="${x + BW + 16}" y="${y - PDY - 9}" data-c="${id}u">0</text>`;
        if (n.down.kind !== 'detector') s += `<text class="pc dn" x="${x + BW + 16}" y="${y + PDY + 19}" data-c="${id}d">0</text>`;
      }
      // State label on the incoming beam.
      // State label on the incoming beam, on whichever side the beam leaves clear.
      if (info.parent) {
        const inp = S.inputs.get(id);
        const from = L.nodes.get(info.parent.id).y + (info.via === 'up' ? -PDY : info.via === 'down' ? PDY : 0);
        s += `<text class="ket ${inp.tone}" x="${x - 8}" y="${from < y - 2 ? y + 20 : y - 10}" text-anchor="end">${inp.ket}</text>`;
      }
      // The box, with a readout underneath.
      const sel = S.sel === id ? ' sel' : '';
      const enter = S.enter === id ? ' enter' : '';
      const name = n.axis === 'n' ? `tilted axis theta ${n.theta} phi ${n.phi}` : `${n.axis.toUpperCase()} axis`;
      boxes += `<g class="node${sel}${enter}" data-sel="${id}" role="button" tabindex="0" aria-label="Device ${info.num}, ${name}${n.mode === 'recombine' ? ', recombining' : ''}. Select to inspect.">
        <rect class="halo" x="${x - 9}" y="${y - 49}" width="${BW + 18}" height="${BH + 18}" rx="12"/>
        <rect class="shade" x="${x + 6}" y="${y - 34}" width="${BW}" height="${BH}"/>
        <rect class="box" x="${x}" y="${y - 40}" width="${BW}" height="${BH}"/>
        <text class="tiny" x="${x + 7}" y="${y - 27}">SG ${info.num}</text>
        ${axisLabel(n, x, y)}
        ${n.mode === 'recombine'
          ? `<path class="merge up" d="M${x + BW - 30} ${y - 15} C${x + BW - 14} ${y - 15} ${x + BW - 12} ${y} ${x + BW - 2} ${y}"/>
             <path class="merge dn" d="M${x + BW - 30} ${y + 15} C${x + BW - 14} ${y + 15} ${x + BW - 12} ${y} ${x + BW - 2} ${y}"/>`
          : `<text class="port up" x="${x + BW - 8}" y="${y - PDY + 6}" text-anchor="end">+</text>
             <text class="port dn" x="${x + BW - 8}" y="${y + PDY + 6}" text-anchor="end">${MINUS}</text>`}
      </g>`;
      if (n.mode === 'measure') {
        boxes += `<rect class="mbar" x="${x}" y="${y + 50}" width="${BW}" height="8" rx="2"/>
          <rect class="mbar-up" data-bar="${id}" x="${x}" y="${y + 50}" width="0" height="8" rx="2"/>
          <rect class="mtick" x="${(x + th.pUp * BW - 1.5).toFixed(1)}" y="${y + 46}" width="3" height="16"/>
          <text class="small" x="${x + BW / 2}" y="${y + 77}" text-anchor="middle">n = <tspan data-c="${id}n">0</tspan></text>`;
      } else {
        boxes += `<text class="small" x="${x + BW / 2}" y="${y + 60}" text-anchor="middle">recombines</text>
          <text class="small" x="${x + BW / 2}" y="${y + 77}" text-anchor="middle">n = <tspan data-c="${id}n">0</tspan></text>`;
      }
    }

    // Detectors, blocks and the + chips that add a device.
    for (const [key, t] of L.terms) {
      const { tone, ket: k } = portInfo(t.parent, t.via);
      const cKey = `${t.parent.id}${t.via === 'up' ? 'u' : t.via === 'down' ? 'd' : 'n'}`;
      if (t.kind === 'detector') {
        s += `<text class="tiny ${tone}" x="${t.x + 14}" y="${t.y - 25}" text-anchor="middle">${k}</text>
          <g class="term det-t ${tone}" data-term="${key}" role="button" tabindex="0" aria-label="Detector for ${k}. Activate to block this beam instead.">
            <rect class="shade" x="${t.x - 22}" y="${t.y - 13}" width="76" height="34" rx="4"/>
            <rect class="det" x="${t.x - 26}" y="${t.y - 17}" width="76" height="34" rx="4"/>
            <text class="detn" data-c="${cKey}" x="${t.x + 12}" y="${t.y + 6}" text-anchor="middle">0</text>
            <title>Detector. Click to block this beam instead.</title>
          </g>`;
        if (!full) s += chip(key, t.x + 70, t.y);
      } else {
        s += `<g class="term blk-t" data-term="${key}" role="button" tabindex="0" aria-label="Blocked beam. Activate to put a detector here.">
            <rect class="hitpad" x="${t.x - 54}" y="${t.y - 22}" width="30" height="44"/>
            <rect class="shade stopper" x="${t.x - 44}" y="${t.y - 14}" width="9" height="28" rx="1"/>
            <title>Blocked. Click to put a detector here.</title>
          </g>`;
        if (!full) s += chip(key, t.x - 10, t.y);
      }
    }
    s += boxes + '</svg>';
    stage.innerHTML = s;
    S.enter = null;
    edge();
    updateCounts();
  }
  const chip = (key, cx, cy) => `<g class="chip" data-add="${key}" role="button" tabindex="0" aria-label="Add a device on this beam">
      <circle cx="${cx}" cy="${cy}" r="11"/><path d="M${cx - 5} ${cy} H${cx + 5} M${cx} ${cy - 5} V${cy + 5}"/><title>Add a device on this beam</title></g>`;

  // Fade the right edge while more of the apparatus is off to the side.
  function edge() {
    stage.parentNode.classList.toggle('more', stage.scrollLeft + stage.clientWidth < stage.scrollWidth - 4);
  }
  stage.addEventListener('scroll', edge, { passive: true });
  window.addEventListener('resize', edge);

  /* ---------- the Bloch sphere ---------- */

  const RS = 96, CS = 130;
  function project(v) {
    const ps = S.view.yaw * DEG, pc = S.view.pitch * DEG;
    const a = v[0] * Math.cos(ps) - v[1] * Math.sin(ps);
    const b = v[0] * Math.sin(ps) + v[1] * Math.cos(ps);
    const c = v[2];
    const up = c * Math.cos(pc) - a * Math.sin(pc);
    const depth = c * Math.sin(pc) + a * Math.cos(pc);
    return { x: CS + RS * b, y: CS - RS * up, d: depth };
  }
  function unproject(px, py) {
    let b = (px - CS) / RS, up = (CS - py) / RS;
    const r = Math.hypot(b, up);
    if (r > 1) { b /= r; up /= r; }
    const depth = Math.sqrt(Math.max(0, 1 - b * b - up * up));
    const ps = S.view.yaw * DEG, pc = S.view.pitch * DEG;
    const c = up * Math.cos(pc) + depth * Math.sin(pc);
    const a = -up * Math.sin(pc) + depth * Math.cos(pc);
    return [a * Math.cos(ps) + b * Math.sin(ps), -a * Math.sin(ps) + b * Math.cos(ps), c];
  }
  function circlePath(f) {
    let front = '', back = '', prev = null;
    for (let k = 0; k <= 96; k++) {
      const t = (k / 96) * 2 * Math.PI;
      const p = project(f(t));
      const side = p.d >= 0 ? 'f' : 'b';
      const cmd = prev === side ? 'L' : 'M';
      if (side === 'f') front += `${cmd}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; else back += `${cmd}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      prev = side;
    }
    return `<path class="gc back" d="${back}"/><path class="gc" d="${front}"/>`;
  }
  function arrow(v, cls) {
    const p = project(v);
    const dx = p.x - CS, dy = p.y - CS, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, h = 9;
    const bx = p.x - ux * h, by = p.y - uy * h;
    const back = p.d < 0 ? ' back' : '';
    return `<line class="vec ${cls}${back}" x1="${CS}" y1="${CS}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}"/>
      <path class="vhead ${cls}${back}" d="M${p.x.toFixed(1)} ${p.y.toFixed(1)} L${(bx - uy * 5).toFixed(1)} ${(by + ux * 5).toFixed(1)} L${(bx + uy * 5).toFixed(1)} ${(by - ux * 5).toFixed(1)}Z"/>`;
  }
  // opts: { axis, handle, state, stateTone, center }
  function blochSVG(o) {
    let s = `<svg viewBox="0 0 260 260" role="img" aria-label="Bloch sphere">
      <circle class="ball" cx="${CS}" cy="${CS}" r="${RS}"/>`;
    s += circlePath((t) => [Math.cos(t), Math.sin(t), 0]);
    s += circlePath((t) => [Math.cos(t), 0, Math.sin(t)]);
    s += circlePath((t) => [0, Math.cos(t), Math.sin(t)]);
    for (const [v, l] of [[[1, 0, 0], 'x'], [[0, 1, 0], 'y'], [[0, 0, 1], 'z']]) {
      const p = project(v), q = project(v.map((c) => -c)), lp = project(v.map((c) => c * 1.3));
      s += `<line class="ax${p.d < 0 ? ' back' : ''}" x1="${q.x.toFixed(1)}" y1="${q.y.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}"/>
        <text class="axl" x="${lp.x.toFixed(1)}" y="${(lp.y + 5).toFixed(1)}" text-anchor="middle">${l}</text>`;
    }
    if (o.center) s += `<circle class="mixdot" cx="${CS}" cy="${CS}" r="5"/><text class="axl note" x="${CS}" y="${CS + RS + 28}" text-anchor="middle">${o.center}</text>`;
    if (o.state) s += arrow(o.state, `st ${o.stateTone || 'mix'}`);
    if (o.axis) {
      const p = project(o.axis), q = project(o.axis.map((c) => -c));
      s += `<line class="vec axisline" x1="${q.x.toFixed(1)}" y1="${q.y.toFixed(1)}" x2="${CS}" y2="${CS}"/>`;
      s += arrow(o.axis, 'axv');
      s += `<circle class="pole dn" cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="5"/>`;
      if (o.handle) s += `<circle class="handle" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="11"><title>Drag to aim</title></circle>`;
      else s += `<circle class="pole up" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5"/>`;
    } else if (o.handle && o.state) {
      const p = project(o.state);
      s += `<circle class="handle" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="11"><title>Drag to aim</title></circle>`;
    }
    return s + '</svg>';
  }

  // Drag the yellow handle to aim; drag anywhere else to turn the sphere.
  function bindBloch(box) {
    let mode = null;
    const local = (e) => {
      const r = box.getBoundingClientRect();
      return [(e.clientX - r.left) * 260 / r.width, (e.clientY - r.top) * 260 / r.height];
    };
    let last = null;
    box.addEventListener('pointerdown', (e) => {
      mode = e.target.closest('.handle') ? 'aim' : 'turn';
      last = [e.clientX, e.clientY];
      box.setPointerCapture(e.pointerId);
      box.classList.add('dragging');
      e.preventDefault();
    });
    box.addEventListener('pointermove', (e) => {
      if (!mode) return;
      if (mode === 'turn') {
        S.view.yaw += (e.clientX - last[0]) * 0.6;
        S.view.pitch = Math.max(-80, Math.min(80, S.view.pitch + (e.clientY - last[1]) * 0.5));
        last = [e.clientX, e.clientY];
        updateBloch();
        return;
      }
      const [px, py] = local(e);
      const v = unproject(px, py);
      aimAt(v, false);
    });
    const end = () => {
      if (mode === 'aim') aimAt(null, true);
      if (mode === 'turn') save();
      mode = null;
      box.classList.remove('dragging');
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
  }

  // Point the selected device (or prepared source) along v. On release, snap to X, Y or Z.
  function aimAt(v, release) {
    const t = target();
    if (!t) return;
    if (release) {
      if (t.axis !== 'n') return;
      const w = vec(t);
      for (const k of ['x', 'y', 'z']) {
        const c = vec({ axis: k }), d = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
        const flip = S.sel === 'src' && d < -0.9999;
        if (d > 0.9999 || flip) {
          Object.assign(t, { axis: k }, CARDINAL[k]);
          if (S.sel === 'src') t.sign = flip ? '-' : '+';
          changed({ structure: S.sel === 'src', tag: 'aim' });
          return;
        }
      }
      return;
    }
    let theta = Math.round(Math.acos(Math.max(-1, Math.min(1, v[2]))) / DEG);
    let phi = Math.round(((Math.atan2(v[1], v[0]) / DEG) + 360) % 360) % 360;
    // Snap within 4° of a principal axis.
    for (const [tt, pp] of [[0, null], [180, null], [90, 0], [90, 90], [90, 180], [90, 270]]) {
      const w = P.axisVector({ axis: 'n', theta: tt, phi: pp || 0 });
      if (v[0] * w[0] + v[1] * w[1] + v[2] * w[2] > Math.cos(4 * DEG)) { theta = tt; phi = pp === null ? 0 : pp; }
    }
    if (theta === 0 || theta === 180) phi = 0;
    if (t.axis === 'n' && t.theta === theta && t.phi === phi) return;
    t.axis = 'n'; t.theta = theta; t.phi = phi;
    if (S.sel === 'src') t.sign = '+';
    changed({ structure: false, tag: 'aim' });
  }

  function updateBloch() {
    const box = $('[data-k=bloch]', insp);
    if (!box) return;
    if (S.sel === 'src') {
      const s = S.source;
      if (s.kind === 'prepared') box.innerHTML = blochSVG({ state: vec(s).map((c) => (s.sign === '-' ? -c : c)), stateTone: s.sign === '-' ? 'dn' : 'up', handle: true });
      else if (s.kind === 'mystery') box.innerHTML = blochSVG(S.revealed ? { state: vec({ axis: 'n', ...s.hidden }), stateTone: 'up' } : { center: 'hidden direction' });
      else box.innerHTML = blochSVG({ center: 'no net spin' });
      return;
    }
    const n = target(), th = S.th.get(n.id), inp = S.inputs.get(n.id);
    box.innerHTML = blochSVG({ axis: vec(n), handle: true, state: th.state, stateTone: inp.tone });
  }

  /* ---------- convergence chart ---------- */

  function chartSVG(h, p) {
    const W = 320, H = 170, x0 = 40, x1 = 308, y0 = 14, y1 = 136;
    const nmax = Math.max(10, h.length ? h[h.length - 1][0] : 10);
    const lmax = Math.log10(nmax);
    const X = (n) => x0 + (x1 - x0) * Math.log10(Math.max(1, n)) / lmax;
    const Y = (f) => y1 - (y1 - y0) * f;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Measured spin-up fraction against electrons, with the prediction and its 95% range">`;
    let up = '', lo = '';
    for (let k = 0; k <= 48; k++) {
      const n = Math.pow(10, (lmax * k) / 48);
      const sd = 2 * Math.sqrt(p * (1 - p) / n);
      up += `${k ? 'L' : 'M'}${X(n).toFixed(1)} ${Y(Math.min(1, p + sd)).toFixed(1)}`;
      lo = `L${X(n).toFixed(1)} ${Y(Math.max(0, p - sd)).toFixed(1)}` + lo;
    }
    s += `<path class="funnel" d="${up}${lo}Z"/>`;
    for (const f of [0, 0.5, 1]) s += `<line class="grid" x1="${x0}" y1="${Y(f)}" x2="${x1}" y2="${Y(f)}"/><text class="tickl" x="${x0 - 6}" y="${Y(f) + 4}" text-anchor="end">${f * 100}%</text>`;
    for (let e = 0; e <= Math.floor(lmax); e++) {
      const n = Math.pow(10, e);
      s += `<line class="grid" x1="${X(n)}" y1="${y0}" x2="${X(n)}" y2="${y1}"/><text class="tickl" x="${X(n)}" y="${y1 + 16}" text-anchor="middle">${['1', '10', '100', '1k', '10k', '100k', '1M', '10M'][e] || ''}</text>`;
    }
    s += `<line class="theory" x1="${x0}" y1="${Y(p)}" x2="${x1}" y2="${Y(p)}"/>`;
    if (h.length) {
      const pts = h.map(([n, u]) => `${X(n).toFixed(1)},${Y(u / n).toFixed(1)}`).join(' ');
      const [ln, lu] = h[h.length - 1];
      s += `<polyline class="meas" points="${pts}"/><circle class="meas-dot" cx="${X(ln).toFixed(1)}" cy="${Y(lu / ln).toFixed(1)}" r="3.5"/>`;
    } else {
      s += `<text class="tickl" x="${(x0 + x1) / 2}" y="${Y(0.5) - 10}" text-anchor="middle">Fire some electrons to watch the fraction settle.</text>`;
    }
    s += `<text class="tickl" x="${(x0 + x1) / 2}" y="${H - 2}" text-anchor="middle">electrons through this device (log scale)</text>`;
    return s + '</svg>';
  }

  /* ---------- the inspector ---------- */

  function axisControls(t, what) {
    const btns = AXES.map(([k, l]) =>
      `<button data-act="axis" data-v="${k}" aria-pressed="${t.axis === k}" aria-label="${k === 'n' ? 'Tilted axis' : l + ' axis'}">${l}</button>`).join('');
    return `<div class="seg" role="group" aria-label="Axis of ${what}">${btns}</div>
      <div class="angles">
        <label>θ<input type="range" min="0" max="180" value="${t.theta}" data-act="theta" aria-label="${what}: polar angle theta"><output data-k="theta">${t.theta}°</output></label>
        <label>φ<input type="range" min="0" max="359" value="${t.phi}" data-act="phi" aria-label="${what}: azimuthal angle phi"><output data-k="phi">${t.phi}°</output></label>
      </div>`;
  }
  const portSeg = (n, via, label, full) => {
    const p = n[via];
    const b = (v, l) => `<button data-act="port" data-port="${via}" data-v="${v}" aria-pressed="${p.kind === v}"${v === 'device' && full && p.kind !== 'device' ? ' disabled' : ''}>${l}</button>`;
    return `<div class="outrow"><span class="lbl">${label}</span><div class="seg small" role="group" aria-label="${label}">${b('detector', 'Detector')}${b('block', 'Block')}${b('device', 'Device')}</div></div>`;
  };
  function crumbs(id) {
    const steps = [];
    let info = S.index.get(id);
    while (info && info.parent) {
      const p = S.index.get(info.parent.id);
      const arrowHtml = info.via === 'up' ? '<span class="up">↑</span>' : info.via === 'down' ? '<span class="dn">↓</span>' : '<span>⇉</span>';
      steps.unshift(`${p.num} ${info.parent.axis === 'n' ? 'n̂' : info.parent.axis.toUpperCase()} ${arrowHtml}`);
      info = p;
    }
    return `Source → ${steps.map((x) => x + ' → ').join('')}here`;
  }

  function renderInspector() {
    if (S.sel === 'src') { renderSourceInspector(); return; }
    const n = target(), info = S.index.get(n.id);
    const full = devices().length >= MAX;
    const outputs = n.mode === 'recombine'
      ? portSeg(n, 'out', 'Combined beam goes to', full)
      : portSeg(n, 'up', '↑ Spin-up beam goes to', full) + portSeg(n, 'down', '↓ Spin-down beam goes to', full);
    const results = n.mode === 'recombine'
      ? `<table class="tally"><tbody><tr><th scope="row">Entered</th><td class="big-n" data-k="in">0</td></tr></tbody></table>
         <p class="pred">Not measured. Both beams merge again with no record of the path, so the spin state passes through unchanged.</p>`
      : `<table class="tally"><tbody>
          <tr><th scope="row">Entered</th><td class="big-n" data-k="in">0</td><td class="pct"></td></tr>
          <tr class="up"><th scope="row"><span class="arw">↑</span> Spin up</th><td data-k="up">0</td><td class="pct" data-k="uppct">—</td></tr>
          <tr class="dn"><th scope="row"><span class="arw">↓</span> Spin down</th><td data-k="down">0</td><td class="pct" data-k="dnpct">—</td></tr>
        </tbody></table>
        <div class="split" data-k="split" aria-hidden="true"><i data-k="bar"></i><b data-k="tick"></b></div>
        <div class="range" aria-hidden="true"><u data-k="range"></u></div>
        <p class="pred" data-k="pred"></p>
        <div class="chart" data-k="chart"></div>`;
    insp.innerHTML = `<div class="insp-head">
        <div><h2>Device ${info.num}</h2><p class="crumbs">${crumbs(n.id)}</p></div>
        ${info.parent ? '<button class="quiet" data-act="remove">Remove device</button>' : ''}
      </div>
      <div class="insp-grid">
        <section class="panel"><h3>Measure along</h3>${axisControls(n, `device ${info.num}`)}
          <div class="bloch" data-k="bloch" title="Drag the yellow handle to aim; drag elsewhere to turn the sphere"></div>
          <p class="pred" data-k="alpha"></p></section>
        <section class="panel"><h3>Results</h3>${results}</section>
        <section class="panel"><h3>Beams out</h3>
          <div class="outrow"><span class="lbl">This device</span><div class="seg small" role="group" aria-label="Mode">
            <button data-act="mode" data-v="measure" aria-pressed="${n.mode === 'measure'}">Measures</button><button data-act="mode" data-v="recombine" aria-pressed="${n.mode === 'recombine'}">Recombines</button>
          </div></div>
          ${outputs}
          <p class="pred">${n.mode === 'recombine'
            ? 'Recombining sends both beams on together without recording which path an electron took.'
            : 'Choose Device to analyze a beam further, or click a + on the drawing.'}${full ? ` You’ve reached the limit of ${MAX} devices.` : ''}</p>
        </section>
      </div>`;
    bindBloch($('[data-k=bloch]', insp));
    updateInspector();
  }

  function renderSourceInspector() {
    const s = S.source;
    const opt = (v, l) => `<option value="${v}"${s.kind === v ? ' selected' : ''}>${l}</option>`;
    let body = '';
    if (s.kind === 'prepared') {
      body = `<span class="lbl">Spin along</span>${axisControls(s, 'the source')}
        <div class="seg small sign" role="group" aria-label="Prepared spin">
          <button class="t-up" data-act="sign" data-v="+" aria-pressed="${s.sign !== '-'}">↑ Up</button><button class="t-dn" data-act="sign" data-v="-" aria-pressed="${s.sign === '-'}">↓ Down</button>
        </div>`;
    } else if (s.kind === 'mystery') {
      body = `<p class="pred">Every electron has the same hidden spin direction. Aim a device until it reads 100% spin up.</p>
        ${S.solved ? '<p class="found">Found it!</p>' : ''}
        ${S.revealed ? `<p class="reveal">Hidden: θ ${s.hidden.theta}°, φ ${s.hidden.phi}°</p>` : ''}
        <div class="btnrow">${S.revealed ? '' : '<button data-act="reveal">Reveal</button>'}<button data-act="newmystery">New mystery</button></div>`;
    } else {
      body = '<p class="pred">Hot atoms leave with random spin directions, so the first device splits the beam 50/50 whatever its axis.</p>';
    }
    insp.innerHTML = `<div class="insp-head"><div><h2>Source</h2><p class="crumbs">What enters device 1</p></div></div>
      <div class="insp-grid">
        <section class="panel"><h3>Beam</h3>
          <select data-act="kind" aria-label="Kind of beam">${opt('unpolarized', 'Unpolarized oven')}${opt('prepared', 'Prepared state')}${opt('mystery', 'Mystery state')}</select>
          ${body}</section>
        <section class="panel"><h3>Spin direction</h3>
          <div class="bloch" data-k="bloch" title="${s.kind === 'prepared' ? 'Drag the yellow handle to aim; d' : 'D'}rag to turn the sphere"></div>
          <p class="pred" data-k="srcnote"></p></section>
      </div>`;
    bindBloch($('[data-k=bloch]', insp));
    updateInspector();
  }

  // Refresh values in place (no rebuild), so sliders and drags keep working.
  function updateInspector() {
    const t = target();
    if (!t) return;
    $$('[data-act=axis]', insp).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === t.axis)));
    for (const k of ['theta', 'phi']) {
      const inp = $(`input[data-act=${k}]`, insp);
      if (inp && document.activeElement !== inp) inp.value = t[k];
      const o = $(`output[data-k=${k}]`, insp);
      if (o) o.textContent = t[k] + '°';
    }
    updateBloch();
    if (S.sel === 'src') {
      const note = $('[data-k=srcnote]', insp);
      const s = S.source;
      if (note) note.innerHTML = s.kind === 'prepared' ? `Every electron starts in <span class="nw">${ket(s, s.sign)}</span>${s.axis === 'n' ? ` (θ ${s.theta}°, φ ${s.phi}°)` : ''}.`
        : s.kind === 'mystery' ? (S.revealed ? 'The arrow shows the hidden spin.' : 'The direction is hidden until you find it or reveal it.')
        : 'An unpolarized beam is an even mix of every direction: no arrow to draw.';
      return;
    }
    const th = S.th.get(t.id);
    const tick = $('[data-k=tick]', insp);
    if (tick) tick.style.left = (th.pUp * 100).toFixed(2) + '%';
    const pred = $('[data-k=pred]', insp);
    if (pred) pred.textContent = th.in > 1e-9 ? `Theory: ${pct(th.pUp)} up, ${pct(th.pDown)} down. Gets ${pct(th.in)} of the source beam.` : 'No electrons can reach this device.';
    const alpha = $('[data-k=alpha]', insp);
    if (alpha) {
      if (th.in <= 1e-9) alpha.textContent = 'No electrons reach this device.';
      else if (t.mode === 'recombine') alpha.textContent = 'Recombining leaves the incoming spin untouched.';
      else if (!th.state) alpha.textContent = 'The incoming beam is unpolarized, so this device splits it 50/50 whatever its axis.';
      else {
        const v = vec(t), c = Math.max(-1, Math.min(1, th.state[0] * v[0] + th.state[1] * v[1] + th.state[2] * v[2]));
        const a = Math.acos(c) / DEG;
        alpha.innerHTML = `Angle from the incoming spin: α = ${a.toFixed(0)}°. <span class="nw">P(↑) = cos²(α/2) = ${pct(th.pUp)}</span>.`;
      }
    }
    updateInspectorCounts();
    updateChart();
  }

  function updateInspectorCounts() {
    if (S.sel === 'src') return;
    const id = S.sel, c = S.shown.get(id), th = S.th.get(id);
    if (!c || !th) return;
    const set = (k, v) => { const el = $(`[data-k=${k}]`, insp); if (el) el.textContent = v; };
    set('in', fmt(c.in)); set('up', fmt(c.up)); set('down', fmt(c.down));
    const sum = c.up + c.down;
    set('uppct', sum ? pct(c.up / sum) : '—');
    set('dnpct', sum ? pct(c.down / sum) : '—');
    const bar = $('[data-k=bar]', insp);
    if (bar) bar.style.width = sum ? (c.up / sum * 100).toFixed(2) + '%' : '0';
    $('[data-k=split]', insp)?.classList.toggle('has', sum > 0);
    const range = $('[data-k=range]', insp);
    if (range) {
      const sd = sum ? Math.sqrt(th.pUp * th.pDown / sum) : 0;
      const lo = Math.max(0, th.pUp - 2 * sd), hi = Math.min(1, th.pUp + 2 * sd);
      range.style.left = (lo * 100).toFixed(2) + '%';
      range.style.width = ((hi - lo) * 100).toFixed(2) + '%';
      range.style.visibility = hi - lo > 0.004 ? 'visible' : 'hidden';
    }
  }
  function updateChart() {
    const box = $('[data-k=chart]', insp);
    if (!box || S.sel === 'src') return;
    box.innerHTML = chartSVG(S.hist.get(S.sel) || [], S.th.get(S.sel).pUp);
  }

  /* ---------- counts ---------- */

  function updateCounts() {
    for (const [id, c] of S.shown) {
      for (const [k, v] of [['n', c.in], ['u', c.up], ['d', c.down]]) {
        for (const el of $$(`[data-c="${id}${k}"]`, stage)) el.textContent = fmt(v);
      }
      const bar = $(`[data-bar="${id}"]`, stage);
      const sum = c.up + c.down;
      if (bar) {
        bar.setAttribute('width', sum ? (BW * c.up / sum).toFixed(1) : 0);
        bar.previousElementSibling.classList.toggle('has', sum > 0);
      }
    }
    total.textContent = S.fired
      ? `${fmt(S.shownFired)} electron${Math.round(S.shownFired) === 1 ? '' : 's'} fired`
      : 'No electrons fired yet. Press Fire to start.';
    pathEl.innerHTML = S.lastPath;
    pathEl.hidden = !S.lastPath;
    updateInspectorCounts();
  }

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
    for (const [id, c] of S.counts) {
      const sh = S.shown.get(id);
      for (const key of ['in', 'up', 'down']) {
        sh[key] = ease(sh[key], c[key], k);
        if (sh[key] !== c[key]) moving = true;
      }
    }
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

  /* ---------- celebration and messages ---------- */

  function confetti(pieces = 80) {
    if (reduceMotion.matches) return;
    const colors = ['var(--up)', 'var(--down)', 'var(--pop)', 'var(--ink)'];
    const box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    let html = '';
    for (let k = 0; k < pieces; k++) {
      const size = 6 + Math.random() * 7;
      html += `<i style="left:${(Math.random() * 100).toFixed(1)}%;width:${size.toFixed(1)}px;height:${(size * 0.55).toFixed(1)}px;background:${colors[k % 4]};--dx:${((Math.random() - 0.5) * 180).toFixed(0)}px;--rot:${(Math.random() * 900 - 450).toFixed(0)}deg;animation-delay:${(Math.random() * 0.3).toFixed(2)}s;animation-duration:${(1.2 + Math.random() * 0.9).toFixed(2)}s"></i>`;
    }
    box.innerHTML = html;
    plate.appendChild(box);
    setTimeout(() => box.remove(), 2600);
  }

  const toastEl = $('#toast');
  let toastTimer = 0;
  function toast(html, action) {
    toastEl.innerHTML = `<span>${html}</span>${action ? `<button data-toast-act>${action.label}</button>` : ''}`;
    toastEl.hidden = false;
    toastEl.classList.remove('show');
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
    const btn = $('[data-toast-act]', toastEl);
    if (btn) btn.addEventListener('click', () => { action.fn(); hideToast(); }, { once: true });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, action ? 6000 : 3200);
  }
  function hideToast() { toastEl.classList.remove('show'); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 250); }

  /* ---------- the mystery hunt ---------- */

  // Solved when the first device to measure the hidden state reads (nearly) all spin up.
  function checkMystery() {
    if (S.source.kind !== 'mystery' || S.solved || S.revealed) return;
    let n = S.root;
    while (n.mode === 'recombine' && n.out.kind === 'device') n = n.out.node;
    if (n.mode === 'recombine' || S.counts.get(n.id).in < 50 || S.th.get(n.id).pUp < 0.9993) return;
    S.solved = S.revealed = true;
    save();
    if (S.sel === 'src') renderInspector();
    confetti();
    fanfare();
    const msg = `<b>Found it!</b> Device ${S.index.get(n.id).num} points along the hidden spin.`;
    if (!evaluate('solved', msg)) toast(msg);
  }

  /* ---------- challenges ---------- */

  const isZ = (n) => n.axis === 'z' || (n.axis === 'n' && n.theta === 0);
  const CHALLENGES = [
    { id: 'silent', title: 'Silent detector', text: 'With no blocked beams anywhere, build a setup where a detector never clicks.',
      hint: 'Measure the same axis twice.', check: (c) => c.silent },
    { id: 'four', title: 'Four-way split', text: 'From the unpolarized oven, give four detectors 25% each.',
      hint: 'Send both beams of the first device into devices of their own.', check: (c) => c.unpol && c.dets.filter((d) => near(d, 0.25)).length >= 4 },
    { id: 'eighth', title: 'One in eight', text: 'From the unpolarized oven, send 12.5% of the beam to one detector.',
      hint: 'Three measurements in a row, each along a new axis.', check: (c) => c.unpol && c.dets.some((d) => near(d, 0.125)) },
    { id: 'through', title: 'All the way through', text: 'Send 100% of the source beam into a single detector.',
      hint: 'An unpolarized oven always splits 50/50 first. Try a prepared source.', check: (c) => c.dets.some((d) => d > 0.9999) },
    { id: 'three', title: 'Three to one', text: 'Make a device measure spin up exactly 75% of the time.',
      hint: 'Tilt a device 60° away from the incoming spin.', check: (c) => c.measured.some((t) => t.in > 1e-9 && near(t.pUp, 0.75, 0.0025)) },
    { id: 'revive', title: 'Bring back spin down', text: 'Keep only spin up along Z, then still get spin down out of a later Z device.',
      hint: 'Measure something else in between.', check: (c) => c.revived },
    { id: 'erase', title: 'Unmeasure it', text: 'Send a spin-up Z beam through an X device and still find it 100% spin up along Z afterwards.',
      hint: 'Let the X device recombine its beams.', check: (c) => c.erased },
    { id: 'solved', title: 'Spin detective', text: 'Find the direction of a mystery state without revealing it.',
      hint: 'Pick “Mystery state” for the source, then drag the Bloch sphere handle.', check: (c) => c.event === 'solved' },
    { id: 'single', title: 'One at a time', text: 'Fire a single electron and follow its path.',
      hint: 'Choose 1 electron per shot.', check: (c) => c.event === 'single' },
    { id: 'large', title: 'Law of large numbers', text: 'Fire 100,000 electrons through one setup and watch the chart settle.',
      hint: 'Press F a few times with 10,000 or 100,000 per shot.', check: (c) => c.fired >= 100000 },
  ];
  let done = new Set();
  try { done = new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]')); } catch (e) { /* ignore */ }

  function challengeContext(event) {
    const dets = [], measured = [];
    let revived = false, erased = false, blocked = false, quiet = false;
    for (const [id, info] of S.index) {
      const n = info.node, t = S.th.get(id);
      if (n.mode === 'recombine') {
        if (n.out.kind === 'detector') dets.push(t.in);
        if (n.out.kind === 'block') blocked = true;
        if (t.state && t.in > 1e-9 && n.out.kind === 'device') {
          const v = vec(n), c = Math.abs(t.state[0] * v[0] + t.state[1] * v[1] + t.state[2] * v[2]);
          const nx = S.th.get(n.out.node.id);
          if (c < 0.99 && n.out.node.mode === 'measure' && Math.max(nx.pUp, nx.pDown) > 0.9999) erased = true;
        }
        continue;
      }
      measured.push(t);
      if (n.up.kind === 'block' || n.down.kind === 'block') blocked = true;
      if (n.up.kind === 'detector') dets.push(t.in * t.pUp);
      if (n.down.kind === 'detector') dets.push(t.in * t.pDown);
      if (t.in > 1e-9 && ((n.up.kind === 'detector' && t.pUp < 1e-6) || (n.down.kind === 'detector' && t.pDown < 1e-6))) quiet = true;
      if (isZ(n) && t.in > 1e-9 && t.pDown > 0.01) {
        let child = info;
        while (child.parent) {
          if (isZ(child.parent) && child.parent.mode === 'measure' && child.via === 'up' && child.parent.down.kind !== 'device') { revived = true; break; }
          child = S.index.get(child.parent.id);
        }
      }
    }
    return { dets, measured, revived, erased, silent: quiet && !blocked, event, fired: S.fired, unpol: S.source.kind === 'unpolarized' };
  }

  // Challenges about the apparatus count once the setup is the user's own work,
  // not a preset, a shared link or what was on screen at load.
  const BUILT = new Set(['silent', 'four', 'eighth', 'through', 'three', 'revive', 'erase']);
  function evaluate(event = null, lead = '') {
    if (S.booting) return false;
    const c = challengeContext(event);
    const fresh = CHALLENGES.filter((ch) => !done.has(ch.id) && (S.earned || !BUILT.has(ch.id)) && ch.check(c));
    if (!fresh.length) return false;
    for (const ch of fresh) done.add(ch.id);
    try { localStorage.setItem(DONE_KEY, JSON.stringify([...done])); } catch (e) { /* ignore */ }
    renderChallenges(fresh.map((ch) => ch.id));
    if (!lead) { confetti(40); fanfare(); }
    toast(`${lead ? lead + ' ' : ''}<b>Challenge complete:</b> ${fresh.map((ch) => ch.title).join(', ')}`);
    return true;
  }

  function renderChallenges(justDone = []) {
    const list = $('#ch-list');
    list.innerHTML = CHALLENGES.map((ch, i) => {
      const ok = done.has(ch.id);
      return `<li class="${ok ? 'done' : ''}${justDone.includes(ch.id) ? ' fresh' : ''}">
        <span class="badge" aria-hidden="true">${ok ? '✓' : i + 1}</span>
        <div><h3>${ch.title}<span class="sr">${ok ? ' (done)' : ''}</span></h3><p>${ch.text}</p>
        ${ok ? '' : `<details><summary>Hint</summary><p>${ch.hint}</p></details>`}</div></li>`;
    }).join('');
    $('#ch-count').textContent = `${done.size} of ${CHALLENGES.length} done`;
    $('#ch-bar').style.width = (done.size / CHALLENGES.length * 100).toFixed(1) + '%';
  }
  $('#ch-reset').addEventListener('click', () => {
    done = new Set();
    try { localStorage.removeItem(DONE_KEY); } catch (e) { /* ignore */ }
    renderChallenges();
  });

  /* ---------- undo and redo ---------- */

  const H = { stack: [], at: -1, tag: '', time: 0 };
  const snapshot = () => JSON.stringify({ source: S.source, root: S.root, sel: S.sel });
  function commit(tag) {
    const snap = snapshot();
    if (H.stack[H.at] === snap) return;
    const now = Date.now();
    if (tag && tag === H.tag && now - H.time < 900 && H.at > 0) {
      H.stack[H.at] = snap;
    } else {
      H.stack.splice(H.at + 1);
      H.stack.push(snap);
      if (H.stack.length > 120) H.stack.shift();
      H.at = H.stack.length - 1;
    }
    H.tag = tag; H.time = now;
    syncUndo();
  }
  function restore(snap) {
    const o = JSON.parse(snap);
    S.source = mkSource(o.source);
    S.root = mkNode(o.root, true);
    S.sel = o.sel;
    H.tag = '';
    changed({ record: false, earn: S.earned });
  }
  const undo = () => { if (H.at > 0) { H.at--; restore(H.stack[H.at]); syncUndo(); } };
  const redo = () => { if (H.at < H.stack.length - 1) { H.at++; restore(H.stack[H.at]); syncUndo(); } };
  function syncUndo() {
    $('#undo').disabled = H.at <= 0;
    $('#redo').disabled = H.at >= H.stack.length - 1;
  }
  $('#undo').addEventListener('click', undo);
  $('#redo').addEventListener('click', redo);

  /* ---------- firing ---------- */

  function tracePath(r) {
    const steps = [];
    let n = S.root, end = 'detector';
    while (n) {
      const t = r.get(n);
      const via = n.mode === 'recombine' ? 'out' : t.up ? 'up' : 'down';
      steps.push({ n, via });
      const port = n[via];
      if (port.kind === 'device') n = port.node; else { end = port.kind; n = null; }
    }
    return { steps, end };
  }
  function describe({ steps, end }) {
    const parts = steps.map(({ n, via }) => {
      const num = S.index.get(n.id).num;
      return via === 'out' ? `passed device ${num}` : via === 'up' ? `<span class="up">↑ up</span> at device ${num}` : `<span class="dn">↓ down</span> at device ${num}`;
    });
    return `Electron ${fmt(S.fired)}: ${parts.join(', ')}, ${end === 'block' ? 'then blocked' : 'then detected'}.`;
  }
  function pulse(el, cls, ms) {
    if (!el) return;
    el.classList.remove(cls);
    void el.getBBox();
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms);
  }

  function fire(count) {
    const r = P.simulate(S.root, count, Math.random, S.source);
    r.forEach((t, node) => {
      const c = S.counts.get(node.id);
      if (!c) return;
      c.in += t.in; c.up += t.up; c.down += t.down;
      if (t.in) {
        const h = S.hist.get(node.id);
        h.push([c.in, c.up]);
        if (h.length > 400) S.hist.set(node.id, h.filter((_, k) => k % 2 || k === h.length - 1));
      }
    });
    S.fired += count;
    if (count === 1) {
      const path = tracePath(r);
      S.lastPath = describe(path);
      const last = path.steps[path.steps.length - 1];
      const key = `${last.n.id}:${last.via}`;
      if (path.end === 'block') blip(150, 0, 0.06, 0.08, 'square'); else blip(last.via === 'down' ? 523 : 880);
      if (!reduceMotion.matches) {
        const segs = ['src', ...path.steps.map(({ n, via }) => `${n.id}:${via}`)];
        segs.forEach((sg, k) => setTimeout(() => pulse($(`[data-seg="${sg}"]`, stage), 'trail', 700), k * 70));
        setTimeout(() => pulse($(`[data-term="${key}"]`, stage), 'click', 320), segs.length * 70);
      }
    } else {
      S.lastPath = '';
      crackle(Math.min(10, 2 + Math.round(Math.log10(count) * 2)));
      r.forEach((t, node) => {
        for (const [via, v] of [['up', t.up], ['down', t.down], ['out', node.mode === 'recombine' ? t.in : 0]]) {
          if (v && node[via].kind === 'detector') pulse($(`[data-term="${node.id}:${via}"]`, stage), 'bump', 200);
        }
      });
    }
    checkMystery();
    evaluate(count === 1 ? 'single' : 'fired');
    flow();
    kick();
    updateChart();
  }

  /* ---------- changes ---------- */

  // The setup changed: old counts no longer describe the apparatus.
  function changed({ structure = true, tag = '', record = true, earn = true } = {}) {
    S.earned = earn;
    reindex();
    resetCounts();
    save();
    syncHash();
    if (record) commit(tag);
    drawDiagram();
    if (structure) renderInspector(); else updateInspector();
    presetSel.value = presetMatch() || 'custom';
    evaluate();
  }

  function select(id) {
    if (S.sel === id) return;
    S.sel = id;
    $$('.node.sel', stage).forEach((el) => el.classList.remove('sel'));
    stage.querySelector(`[data-sel="${id}"]`)?.classList.add('sel');
    renderInspector();
    if (window.matchMedia('(max-width: 900px)').matches) insp.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'nearest' });
  }

  function addAt(key) {
    if (devices().length >= MAX) return;
    const [pid, via] = key.split(':');
    const parent = nodeById(Number(pid));
    if (!parent) return;
    const child = mkNode({ axis: 'z' });
    parent[via] = dev(child);
    S.sel = child.id;
    S.enter = child.id;
    changed();
    stage.querySelector(`[data-sel="${child.id}"]`)?.focus({ preventScroll: true });
  }
  function toggleTerm(key) {
    const [pid, via] = key.split(':');
    const parent = nodeById(Number(pid));
    if (!parent) return;
    parent[via] = parent[via].kind === 'block' ? DET() : BLK();
    changed({ structure: S.sel === parent.id });
    stage.querySelector(`[data-term="${key}"]`)?.focus({ preventScroll: true });
  }
  function removeSubtree(n, via) {
    const lost = devices(n[via].node).length;
    n[via] = DET();
    return lost;
  }

  // Diagram: select boxes, add devices, flip detectors and blocks.
  function onStage(e) {
    const el = e.target.closest('[data-sel],[data-add],[data-term]');
    if (!el) return;
    if (el.dataset.add) addAt(el.dataset.add);
    else if (el.dataset.term) toggleTerm(el.dataset.term);
    else select(el.dataset.sel === 'src' ? 'src' : Number(el.dataset.sel));
  }
  stage.addEventListener('click', onStage);
  stage.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[role=button]')) { e.preventDefault(); onStage(e); }
  });

  // Inspector controls.
  insp.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || el.tagName === 'SELECT') return;
    const act = el.dataset.act, v = el.dataset.v, t = target();
    if (!t) return;
    if (act === 'axis' && t.axis !== v) {
      t.axis = v;
      if (v !== 'n') Object.assign(t, CARDINAL[v]);
      changed({ structure: false });
    } else if (act === 'sign' && t.sign !== v) {
      t.sign = v;
      changed();
    } else if (act === 'mode' && t.mode !== v) {
      if (v === 'recombine') {
        const keep = t.up.kind === 'device' ? t.up : t.down.kind === 'device' ? t.down : DET();
        const lost = (t.up.kind === 'device' && t.down.kind === 'device') ? devices(t.down.node).length : 0;
        t.out = keep; t.up = DET(); t.down = DET();
        t.mode = 'recombine';
        changed();
        if (lost) toast(`Removed ${lost} device${lost > 1 ? 's' : ''} on the spin-down beam.`, { label: 'Undo', fn: undo });
      } else {
        t.up = t.out; t.down = DET(); t.out = DET();
        t.mode = 'measure';
        changed();
      }
    } else if (act === 'port') {
      const via = el.dataset.port;
      if (t[via].kind === v) return;
      if (v === 'device') {
        if (devices().length >= MAX) return;
        const child = mkNode({ axis: 'z' });
        t[via] = dev(child);
        S.enter = child.id;
        changed();
      } else {
        const lost = t[via].kind === 'device' ? removeSubtree(t, via) : 0;
        t[via] = v === 'block' ? BLK() : DET();
        changed();
        if (lost) toast(`Removed ${lost} device${lost > 1 ? 's' : ''}.`, { label: 'Undo', fn: undo });
      }
      $(`[data-act=port][data-port="${via}"][data-v="${v}"]`, insp)?.focus();
    } else if (act === 'remove') {
      const info = S.index.get(t.id);
      if (!info.parent) return;
      const lost = devices(t).length;
      info.parent[info.via] = DET();
      S.sel = info.parent.id;
      changed();
      toast(`Removed ${lost} device${lost > 1 ? 's' : ''}.`, { label: 'Undo', fn: undo });
    } else if (act === 'reveal') {
      S.revealed = true;
      save();
      renderInspector();
    } else if (act === 'newmystery') {
      S.source.hidden = P.randomDirection();
      S.revealed = S.solved = false;
      changed();
    }
  });
  insp.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.act !== 'kind') return;
    S.source.kind = el.value;
    if (el.value === 'mystery') { S.source.hidden = P.randomDirection(); S.revealed = S.solved = false; }
    changed();
    $('select[data-act=kind]', insp)?.focus();
  });
  insp.addEventListener('input', (e) => {
    const el = e.target, act = el.dataset.act;
    if (act !== 'theta' && act !== 'phi') return;
    const t = target();
    t[act] = Number(el.value);
    t.axis = 'n';
    changed({ structure: false, tag: 'angle' });
  });

  /* ---------- toolbar ---------- */

  $('#shot').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S.perShot = Number(b.dataset.n);
    syncShots();
    save();
    if (S.streaming) { streamBtn.click(); streamBtn.click(); }
  });
  function syncShots() {
    $$('#shot button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.n) === S.perShot)));
    $('#fire').textContent = S.perShot === 1 ? 'Fire one electron' : 'Fire beam';
  }

  const fireBtn = $('#fire');
  fireBtn.addEventListener('click', () => fire(S.perShot));

  const streamBtn = $('#stream');
  streamBtn.addEventListener('click', () => {
    S.streaming = !S.streaming;
    streamBtn.setAttribute('aria-pressed', String(S.streaming));
    streamBtn.textContent = S.streaming ? 'Stop' : 'Stream';
    clearInterval(S.timer);
    if (S.streaming) {
      stage.classList.add('flow');
      S.timer = setInterval(() => fire(Math.max(1, Math.round(S.perShot / 25))), S.perShot === 1 ? 180 : 80);
    } else {
      flow();
    }
  });

  $('#reset').addEventListener('click', () => { resetCounts(); updateCounts(); updateChart(); });

  const soundBtn = $('#sound');
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    if (soundOn) audio();
    soundBtn.setAttribute('aria-pressed', String(soundOn));
    soundBtn.textContent = soundOn ? 'Sound on' : 'Sound off';
    if (soundOn) blip(880);
  });

  // F fires (hold for a burst), S streams, Ctrl/Cmd+Z undoes, Delete removes the selected device.
  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest && e.target.closest('input, select, textarea');
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (k === 'z' || k === 'y')) {
      if (typing && e.target.type !== 'range') return;
      e.preventDefault();
      if (k === 'y' || e.shiftKey) redo(); else undo();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || typing) return;
    if (k === 'f') {
      e.preventDefault();
      fireBtn.classList.add('pressed');
      setTimeout(() => fireBtn.classList.remove('pressed'), 110);
      fire(S.perShot);
    } else if (k === 's' && !e.repeat) {
      e.preventDefault();
      streamBtn.click();
    } else if ((k === 'delete' || k === 'backspace') && S.sel !== 'src' && S.index.get(S.sel)?.parent) {
      e.preventDefault();
      $('[data-act=remove]', insp)?.click();
    }
  });

  presetSel.addEventListener('change', () => {
    const make = PRESETS[presetSel.value];
    if (!make) return;
    const p = make();
    S.source = mkSource(p.source);
    S.root = mkNode(p.root);
    if (S.source.kind === 'mystery') S.revealed = S.solved = false;
    S.sel = S.root.id;
    changed({ earn: false });
    if (S.perShot > 1) fire(S.perShot);
  });

  window.addEventListener('hashchange', () => {
    const c = location.hash.slice(1);
    if (c === currentCode()) return;
    const setup = decode(c);
    if (!setup) { syncHash(); return; }
    S.source = setup.source;
    S.root = setup.root;
    S.sel = S.root.id;
    changed({ earn: false });
  });

  /* ---------- start ---------- */

  S.sel = S.root.id;
  reindex();
  resetCounts();
  syncShots();
  renderChallenges();
  commit('');
  syncHash();
  drawDiagram();
  renderInspector();
  presetSel.value = presetMatch() || 'custom';
  fire(S.perShot === 1 ? 1000 : Math.min(S.perShot, 10000));
  S.booting = false;
}
