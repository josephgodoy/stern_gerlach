const test = require('node:test');
const assert = require('node:assert/strict');
const { axisVector, theory, simulate, randomDirection } = require('../src/physics.js');

// Small seeded generator so statistical tests are repeatable.
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('axis vectors are unit vectors in the expected directions', () => {
  assert.deepEqual(axisVector({ axis: 'z' }), [0, 0, 1]);
  assert.deepEqual(axisVector({ axis: 'x' }), [1, 0, 0]);
  assert.deepEqual(axisVector({ axis: 'y' }), [0, 1, 0]);
  const n = axisVector({ axis: 'n', theta: 90, phi: 90 });
  close(n[0], 0); close(n[1], 1); close(n[2], 0);
});

test('an unpolarized beam splits 50/50 on any axis', () => {
  for (const d of [{ axis: 'z' }, { axis: 'x' }, { axis: 'n', theta: 37, phi: 200 }]) {
    const [t] = theory([d]);
    assert.equal(t.in, 1); close(t.pUp, 0.5);
  }
});

test('repeating the same measurement gives the same answer', () => {
  const t = theory([{ axis: 'z', pass: '+' }, { axis: 'z' }]);
  close(t[1].in, 0.5); close(t[1].pUp, 1);
  const m = theory([{ axis: 'z', pass: '-' }, { axis: 'z' }]);
  close(m[1].pUp, 0);
});

test('Z then X is 50/50, and Z X Z brings back spin down', () => {
  const zx = theory([{ axis: 'z', pass: '+' }, { axis: 'x' }]);
  close(zx[1].pUp, 0.5);
  const zxz = theory([{ axis: 'z', pass: '+' }, { axis: 'x', pass: '+' }, { axis: 'z' }]);
  close(zxz[2].in, 0.25); close(zxz[2].pUp, 0.5);
});

test('tilted axis follows cos^2(alpha/2)', () => {
  const t = theory([{ axis: 'z', pass: '+' }, { axis: 'n', theta: 60, phi: 0 }]);
  close(t[1].pUp, Math.cos(Math.PI / 6) ** 2);
});

test('simulation conserves electrons through the chain', () => {
  const devices = [{ axis: 'z', pass: '+' }, { axis: 'x', pass: '-' }, { axis: 'z' }];
  const r = simulate(devices, 5000, mulberry32(1));
  assert.equal(r[0].in, 5000);
  r.forEach((t) => assert.equal(t.up + t.down, t.in));
  assert.equal(r[1].in, r[0].up);
  assert.equal(r[2].in, r[1].down);
});

test('simulated counts agree with theory within 4 standard deviations', () => {
  const devices = [{ axis: 'z', pass: '+' }, { axis: 'n', theta: 60, phi: 30, pass: '+' }, { axis: 'y' }];
  const N = 200000;
  const r = simulate(devices, N, mulberry32(42));
  const th = theory(devices);
  r.forEach((t, i) => {
    const p = th[i].pUp;
    const sd = Math.sqrt(t.in * p * (1 - p)) || 1;
    assert.ok(Math.abs(t.up - t.in * p) < 4 * sd, `device ${i}: ${t.up} vs ${t.in * p}`);
    const inSd = Math.sqrt(N * th[i].in * (1 - th[i].in)) || 1;
    assert.ok(Math.abs(t.in - N * th[i].in) < 4 * inSd);
  });
});

test('certain outcomes are exact', () => {
  const r = simulate([{ axis: 'x', pass: '+' }, { axis: 'x' }], 10000, mulberry32(7));
  assert.equal(r[1].down, 0);
});

test('a prepared source sets the incoming state', () => {
  close(theory([{ axis: 'z' }], { kind: 'prepared', axis: 'z', sign: '+' })[0].pUp, 1);
  close(theory([{ axis: 'z' }], { kind: 'prepared', axis: 'z', sign: '-' })[0].pUp, 0);
  close(theory([{ axis: 'z' }], { kind: 'prepared', axis: 'x', sign: '+' })[0].pUp, 0.5);
  close(theory([{ axis: 'x' }], { kind: 'prepared', axis: 'n', theta: 90, phi: 0, sign: '+' })[0].pUp, 1);
});

test('a mystery source is found by aligning a device with it', () => {
  const source = { kind: 'mystery', hidden: { theta: 63, phi: 211 } };
  close(theory([{ axis: 'n', theta: 63, phi: 211 }], source)[0].pUp, 1);
  const r = simulate([{ axis: 'n', theta: 63, phi: 211 }], 2000, mulberry32(3), source);
  assert.equal(r[0].down, 0);
});

test('random directions are whole degrees in range', () => {
  const rng = mulberry32(9);
  for (let k = 0; k < 500; k++) {
    const { theta, phi } = randomDirection(rng);
    assert.ok(Number.isInteger(theta) && theta >= 0 && theta <= 180);
    assert.ok(Number.isInteger(phi) && phi >= 0 && phi < 360);
  }
});

test('recombining both beams leaves the state unchanged', () => {
  const devices = [{ axis: 'z', pass: '+' }, { axis: 'x', pass: 'both' }, { axis: 'z' }];
  const t = theory(devices);
  assert.equal(t[1].recombined, true);
  close(t[2].in, 0.5); close(t[2].pUp, 1);
  const r = simulate(devices, 5000, mulberry32(5));
  assert.equal(r[1].up + r[1].down, 0);
  assert.equal(r[2].in, r[0].up);
  assert.equal(r[2].down, 0);
});

test('the last device measures even if marked both', () => {
  const t = theory([{ axis: 'z', pass: 'both' }]);
  assert.equal(t[0].recombined, false);
  const r = simulate([{ axis: 'z', pass: 'both' }], 1000, mulberry32(6));
  assert.equal(r[0].up + r[0].down, 1000);
});
