/*
 * Spin-1/2 physics for a branching network of Stern-Gerlach devices.
 *
 * A device measures spin along a unit vector n. A pure spin state is a unit
 * Bloch vector r; the probability of the + outcome is (1 + r·n) / 2, and after
 * the measurement the state is +n or -n.
 *
 * The apparatus is a tree. Each device node is
 *   { axis: 'x' | 'y' | 'z' | 'n', theta, phi, mode, up, down, out }
 *   theta, phi  polar and azimuthal angles in degrees (used when axis is 'n')
 *   mode        'measure': the + beam leaves by `up`, the - beam by `down`.
 *               'recombine': both beams merge again with no record of the path
 *               (Feynman's modified Stern-Gerlach device). Nothing is measured,
 *               the spin state passes through unchanged and leaves by `out`.
 * and each port is { kind: 'detector' } | { kind: 'block' } | { kind: 'device', node }.
 *
 * Source (optional; unpolarized when omitted):
 *   { kind: 'unpolarized' }
 *   { kind: 'prepared', axis, theta, phi, sign: '+' | '-' }   every electron in |±n>
 *   { kind: 'mystery', hidden: { theta, phi } }               every electron in a hidden |+n>
 *
 * Works as a browser script (window.SGPhysics) and as a CommonJS module.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SGPhysics = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DEG = Math.PI / 180;

  function axisVector(d) {
    switch (d.axis) {
      case 'x': return [1, 0, 0];
      case 'y': return [0, 1, 0];
      case 'z': return [0, 0, 1];
      case 'n': {
        const t = (d.theta || 0) * DEG;
        const p = (d.phi || 0) * DEG;
        return [Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p), Math.cos(t)];
      }
      default: throw new Error('Unknown axis: ' + d.axis);
    }
  }

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const neg = (a) => [-a[0], -a[1], -a[2]];
  const clamp01 = (x) => Math.min(1, Math.max(0, x));

  /** Probability of the + outcome along n for state r (null means unpolarized). */
  function probUp(r, n) {
    return r ? clamp01((1 + dot(r, n)) / 2) : 0.5;
  }

  /** Bloch vector of the source's electrons, or null for an unpolarized beam. */
  function initialState(source) {
    if (!source || source.kind === 'unpolarized') return null;
    if (source.kind === 'prepared') {
      const n = axisVector(source);
      return source.sign === '-' ? neg(n) : n;
    }
    if (source.kind === 'mystery') return axisVector({ axis: 'n', ...source.hidden });
    throw new Error('Unknown source: ' + source.kind);
  }

  /** A random direction, uniform over the sphere, in whole degrees. */
  function randomDirection(rng = Math.random) {
    return {
      theta: Math.round(Math.acos(1 - 2 * rng()) / DEG),
      phi: Math.floor(rng() * 360) % 360,
    };
  }

  const isDevice = (port) => !!port && port.kind === 'device' && !!port.node;
  const recombines = (node) => node.mode === 'recombine';

  /** Visit every device node, parents before children. */
  function walk(root, fn, parent = null, via = null, depth = 0) {
    if (!root) return;
    fn(root, parent, via, depth);
    const ports = recombines(root) ? [['out', root.out]] : [['up', root.up], ['down', root.down]];
    for (const [name, port] of ports) if (isDevice(port)) walk(port.node, fn, root, name, depth + 1);
  }

  /**
   * Exact predictions. Returns a Map from each device node to
   *   in          fraction of the source beam that reaches it
   *   pUp, pDown  probabilities of leaving through + and - if it measures
   *   recombined  true when both beams recombine, so nothing is measured
   *   state       Bloch vector of the incoming electrons (null if unpolarized)
   */
  function theory(root, source) {
    const out = new Map();
    (function visit(node, flux, state) {
      const n = axisVector(node);
      const pUp = probUp(state, n);
      const recombined = recombines(node);
      out.set(node, { in: flux, pUp, pDown: 1 - pUp, recombined, state });
      if (recombined) {
        if (isDevice(node.out)) visit(node.out.node, flux, state);
      } else {
        if (isDevice(node.up)) visit(node.up.node, flux * pUp, n);
        if (isDevice(node.down)) visit(node.down.node, flux * (1 - pUp), neg(n));
      }
    })(root, 1, initialState(source));
    return out;
  }

  /**
   * Fire `count` electrons one at a time. Returns a Map from each device node
   * to its tally { in, up, down }. An electron stops at a detector or a block;
   * a recombining device counts electrons in but records no outcome.
   */
  function simulate(root, count, rng = Math.random, source) {
    const tallies = new Map();
    const info = new Map();
    walk(root, (node) => {
      tallies.set(node, { in: 0, up: 0, down: 0 });
      const n = axisVector(node);
      info.set(node, { plus: n, minus: neg(n) });
    });
    const start = initialState(source);
    for (let e = 0; e < count; e++) {
      let node = root, state = start;
      while (node) {
        const t = tallies.get(node);
        t.in++;
        let port;
        if (recombines(node)) {
          port = node.out;
        } else {
          const { plus, minus } = info.get(node);
          const up = rng() < probUp(state, plus);
          if (up) { t.up++; port = node.up; state = plus; } else { t.down++; port = node.down; state = minus; }
        }
        node = isDevice(port) ? port.node : null;
      }
    }
    return tallies;
  }

  /**
   * Build a tree from the older chain form: [{ axis, theta, phi, pass }], where
   * pass '+' or '-' sends that beam on and blocks the other, and 'both'
   * recombines. The last device sends both beams to detectors.
   */
  function chain(devices) {
    let next = null;
    for (let i = devices.length - 1; i >= 0; i--) {
      const d = devices[i];
      const node = { axis: d.axis, theta: d.theta, phi: d.phi, mode: 'measure',
        up: { kind: 'detector' }, down: { kind: 'detector' }, out: { kind: 'detector' } };
      if (next) {
        const on = { kind: 'device', node: next };
        if (d.pass === 'both') { node.mode = 'recombine'; node.out = on; }
        else if (d.pass === '-') { node.up = { kind: 'block' }; node.down = on; }
        else { node.up = on; node.down = { kind: 'block' }; }
      }
      next = node;
    }
    return next;
  }

  return { axisVector, probUp, initialState, randomDirection, walk, theory, simulate, chain };
});
