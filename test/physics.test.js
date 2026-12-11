const test = require('node:test');
const assert = require('node:assert/strict');
const { axisVector, theory, simulate, randomDirection, walk, chain } = require('../src/physics.js');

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
const DET = { kind: 'detector' }, BLK = { kind: 'block' };
const M = (axis, up = DET, down = DET, extra = {}) => ({ axis, mode: 'measure', up, down, out: DET, ...extra });
const R = (axis, out = DET) => ({ axis, mode: 'recombine', up: DET, down: DET, out });
const dev = (node) => ({ kind: 'device', node });
const nodes = (root) => { const a = []; walk(root, (n) => a.push(n)); return a; };
const th = (root, source) => { const t = theory(root, source); return nodes(root).map((n) => t.get(n)); };
const sim = (root, count, seed, source) => { const t = simulate(root, count, mulberry32(seed), source); return nodes(root).map((n) => t.get(n)); };

test('axis vectors are unit vectors in the expected directions', () => {
  assert.deepEqual(axisVector({ axis: 'z' }), [0, 0, 1]);
  assert.deepEqual(axisVector({ axis: 'x' }), [1, 0, 0]);
  assert.deepEqual(axisVector({ axis: 'y' }), [0, 1, 0]);
  const n = axisVector({ axis: 'n', theta: 90, phi: 90 });
  close(n[0], 0); close(n[1], 1); close(n[2], 0);
});

test('an unpolarized beam splits 50/50 on any axis', () => {
  for (const axis of ['z', 'x', 'y']) {
    const [t] = th(M(axis));
    assert.equal(t.in, 1); close(t.pUp, 0.5);
  }
  close(th(M('n', DET, DET, { theta: 37, phi: 200 }))[0].pUp, 0.5);
});

test('repeating the same measurement gives the same answer', () => {
  const t = th(M('z', dev(M('z')), BLK));
  close(t[1].in, 0.5); close(t[1].pUp, 1);
  const m = th(M('z', BLK, dev(M('z'))));
  close(m[1].pUp, 0);
});

test('Z then X is 50/50, and Z X Z brings back spin down', () => {
  close(th(M('z', dev(M('x'))))[1].pUp, 0.5);
  const zxz = th(M('z', dev(M('x', dev(M('z')), BLK)), BLK));
  close(zxz[2].in, 0.25); close(zxz[2].pUp, 0.5);
});

test('tilted axis follows cos^2(alpha/2)', () => {
  const t = th(M('z', dev(M('n', DET, DET, { theta: 60, phi: 0 }))));
  close(t[1].pUp, Math.cos(Math.PI / 6) ** 2);
});

test('both beams can be analyzed at once', () => {
  // Z, then X on each output: four detectors at 25% each.
  const root = M('z', dev(M('x')), dev(M('x')));
  const t = th(root);
  close(t[1].in, 0.5); close(t[2].in, 0.5);
  close(t[1].pUp, 0.5); close(t[2].pUp, 0.5);
  const r = sim(root, 4000, 2);
  assert.equal(r[1].in + r[2].in, 4000);
  assert.equal(r[1].in, r[0].up);
  assert.equal(r[2].in, r[0].down);
});

test('simulation conserves electrons through the tree', () => {
  const root = M('z', dev(M('x', BLK, dev(M('z')))), dev(R('y', dev(M('n', DET, DET, { theta: 20, phi: 40 })))));
  const r = sim(root, 5000, 1);
  assert.equal(r[0].in, 5000);
  for (const t of r) if (t.up + t.down) assert.equal(t.up + t.down, t.in);
  assert.equal(r[1].in, r[0].up);
  assert.equal(r[2].in, r[1].down);
  assert.equal(r[3].in, r[0].down);
  assert.equal(r[3].up + r[3].down, 0);
  assert.equal(r[4].in, r[3].in);
});

test('simulated counts agree with theory within 4 standard deviations', () => {
  const root = M('z', dev(M('n', dev(M('y')), DET, { theta: 60, phi: 30 })), dev(M('x')));
  const N = 200000;
  const r = sim(root, N, 42);
  const t = th(root);
  r.forEach((tally, i) => {
    const p = t[i].pUp;
    const sd = Math.sqrt(tally.in * p * (1 - p)) || 1;
    assert.ok(Math.abs(tally.up - tally.in * p) < 4 * sd, `device ${i}: ${tally.up} vs ${tally.in * p}`);
    const inSd = Math.sqrt(N * t[i].in * (1 - t[i].in)) || 1;
    assert.ok(Math.abs(tally.in - N * t[i].in) < 4 * inSd);
  });
});

test('certain outcomes are exact', () => {
  const r = sim(M('x', dev(M('x')), BLK), 10000, 7);
  assert.equal(r[1].down, 0);
});

test('a prepared source sets the incoming state', () => {
  close(th(M('z'), { kind: 'prepared', axis: 'z', sign: '+' })[0].pUp, 1);
  close(th(M('z'), { kind: 'prepared', axis: 'z', sign: '-' })[0].pUp, 0);
  close(th(M('z'), { kind: 'prepared', axis: 'x', sign: '+' })[0].pUp, 0.5);
  close(th(M('x'), { kind: 'prepared', axis: 'n', theta: 90, phi: 0, sign: '+' })[0].pUp, 1);
});

test('a mystery source is found by aligning a device with it', () => {
  const source = { kind: 'mystery', hidden: { theta: 63, phi: 211 } };
  const root = M('n', DET, DET, { theta: 63, phi: 211 });
  close(th(root, source)[0].pUp, 1);
  assert.equal(sim(root, 2000, 3, source)[0].down, 0);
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
  const root = M('z', dev(R('x', dev(M('z')))), BLK);
  const t = th(root);
  assert.equal(t[1].recombined, true);
  close(t[2].in, 0.5); close(t[2].pUp, 1);
  const r = sim(root, 5000, 5);
  assert.equal(r[1].up + r[1].down, 0);
  assert.equal(r[2].in, r[0].up);
  assert.equal(r[2].down, 0);
});

test('the older chain form converts to the same tree', () => {
  const root = chain([{ axis: 'z', pass: '+' }, { axis: 'x', pass: 'both' }, { axis: 'z', pass: '-' }]);
  assert.equal(root.up.kind, 'device');
  assert.equal(root.down.kind, 'block');
  assert.equal(root.up.node.mode, 'recombine');
  const last = root.up.node.out.node;
  assert.equal(last.up.kind, 'detector');
  assert.equal(last.down.kind, 'detector');
  close(th(root)[2].pUp, 1);
});
