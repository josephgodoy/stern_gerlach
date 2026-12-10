/*
 * Spin-1/2 physics for a chain of Stern-Gerlach devices.
 *
 * A device measures spin along a unit vector n. A pure spin state is a unit
 * Bloch vector r; the probability of the + outcome is (1 + r·n) / 2, and after
 * the measurement the state is +n or -n.
 *
 * Device shape: { axis: 'x' | 'y' | 'z' | 'n', theta, phi, pass: '+' | '-' | 'both' }
 *   theta, phi  polar and azimuthal angles in degrees (used when axis is 'n')
 *   pass        which output beam continues to the next device; the other is
 *               blocked. 'both' sends both beams on and recombines them without
 *               recording the path (Feynman's modified Stern-Gerlach device):
 *               nothing is measured and the spin state passes through unchanged.
 *               The last device always sends both beams to detectors.
 *
 * Source shape (optional; unpolarized when omitted):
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

  const recombines = (devices, i) => i < devices.length - 1 && devices[i].pass === 'both';

  /**
   * Exact predictions. For each device returns
   *   in          fraction of the source beam that reaches it
   *   pUp, pDown  probabilities of leaving through + and - if it measures
   *   recombined  true when both beams recombine, so nothing is measured
   */
  function theory(devices, source) {
    const out = [];
    let flux = 1;
    let state = initialState(source);
    devices.forEach((d, i) => {
      const n = axisVector(d);
      const pUp = probUp(state, n);
      const recombined = recombines(devices, i);
      out.push({ in: flux, pUp, pDown: 1 - pUp, recombined });
      if (i < devices.length - 1 && !recombined) {
        const up = d.pass !== '-';
        flux *= up ? pUp : 1 - pUp;
        state = up ? n : neg(n);
      }
    });
    return out;
  }

  /**
   * Fire `count` electrons one at a time. Returns per-device tallies
   * { in, up, down }. Electrons leaving through a device's blocked port stop
   * there; both ports of the last device lead to detectors. A recombining
   * device counts electrons in but records no outcome.
   */
  function simulate(devices, count, rng = Math.random, source) {
    const tallies = devices.map(() => ({ in: 0, up: 0, down: 0 }));
    const plus = devices.map(axisVector);
    const minus = plus.map(neg);
    const passUp = devices.map((d) => d.pass !== '-');
    const skip = devices.map((d, i) => recombines(devices, i));
    const start = initialState(source);
    const last = devices.length - 1;
    for (let e = 0; e < count && last >= 0; e++) {
      let state = start;
      for (let i = 0; i <= last; i++) {
        const t = tallies[i];
        t.in++;
        if (skip[i]) continue;
        const up = rng() < probUp(state, plus[i]);
        if (up) t.up++; else t.down++;
        if (i === last || up !== passUp[i]) break;
        state = up ? plus[i] : minus[i];
      }
    }
    return tallies;
  }

  return { axisVector, probUp, initialState, randomDirection, theory, simulate };
});
