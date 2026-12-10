/*
 * Spin-1/2 physics for a chain of Stern-Gerlach devices.
 *
 * A device measures spin along a unit vector n. A pure spin state is a unit
 * Bloch vector r; the probability of the + outcome is (1 + r·n) / 2, and after
 * the measurement the state is +n or -n. The oven's beam is unpolarized, so
 * the first device sees a 50/50 split whatever its axis.
 *
 * Device shape: { axis: 'x' | 'y' | 'z' | 'n', theta, phi, pass: '+' | '-' }
 *   theta, phi  polar and azimuthal angles in degrees (used when axis is 'n')
 *   pass        which output beam continues to the next device; the other is blocked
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

  /**
   * Exact predictions. For each device returns
   *   in     fraction of the source beam that reaches it
   *   pUp    probability that an electron entering it leaves through +
   *   pDown  probability that it leaves through -
   */
  function theory(devices) {
    const out = [];
    let flux = 1;
    let state = null;
    devices.forEach((d, i) => {
      const n = axisVector(d);
      const pUp = probUp(state, n);
      out.push({ in: flux, pUp, pDown: 1 - pUp });
      if (i < devices.length - 1) {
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
   * there; both ports of the last device lead to detectors.
   */
  function simulate(devices, count, rng = Math.random) {
    const tallies = devices.map(() => ({ in: 0, up: 0, down: 0 }));
    const plus = devices.map(axisVector);
    const minus = plus.map(neg);
    const passUp = devices.map((d) => d.pass !== '-');
    const last = devices.length - 1;
    for (let e = 0; e < count && last >= 0; e++) {
      let state = null;
      for (let i = 0; i <= last; i++) {
        const t = tallies[i];
        t.in++;
        const up = rng() < probUp(state, plus[i]);
        if (up) t.up++; else t.down++;
        if (i === last || up !== passUp[i]) break;
        state = up ? plus[i] : minus[i];
      }
    }
    return tallies;
  }

  return { axisVector, probUp, theory, simulate };
});
