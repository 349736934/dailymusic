'use strict';
// Daily Motion, the interface's animation engine: timing, easing and the style handling it needs.
const assert = require('node:assert/strict');
const test = require('node:test');
const motion = require('../public/js/motion.js');

function world() {
  let now = 0;
  let queue = [];
  const page = { styles: new Map() };
  const engine = motion.create({
    now: () => now,
    requestFrame: (work) => queue.push(work),
    computedStyle: (el) => ({ transform: el.css.transform || 'none', opacity: el.style.opacity || el.css.opacity || '1', visibility: el.style.visibility === 'hidden' ? 'hidden' : 'visible', boxShadow: el.css.boxShadow || 'none', filter: 'none', width: '40px' }),
  });
  const run = (seconds) => { for (const end = now + seconds * 1000; now < end - 0.001;) { now = Math.min(end, now + 16); const due = queue; queue = []; due.forEach((work) => work()); } };
  const element = (css = {}) => ({ nodeType: 1, style: { transform: '' }, css });
  return { engine, run, element, frames: () => queue.length, jump: (ms) => { now += ms; } };
}
const moveOf = (el) => (/translate\(([-\d.]+)px,([-\d.]+)px\)/.exec(el.style.transform) || []).slice(1).map(Number);

test('numbers on plain objects reach their end exactly, and the loop then stops', () => {
  const { engine, run, frames } = world();
  const target = { a: 10, b: 1 };
  let finished = 0;
  engine.to(target, { a: 0, b: 3, duration: 0.4, ease: 'power3.out', onComplete: () => { finished += 1; } });
  run(0.2);
  assert.ok(target.a > 0 && target.a < 2, `eased out: ${target.a}`);
  run(0.3);
  assert.deepEqual([target.a, target.b, finished], [0, 3, 1]);
  assert.equal(frames(), 0);
  assert.equal(engine.active(), 0);
});

test('every easing starts at 0 and ends at 1', () => {
  for (const name of ['none', 'power1.in', 'power2.out', 'power2.in', 'power2.inOut', 'power3.out', 'sine.out', 'sine.inOut', 'expo.out', 'back.out(1.8)', 'elastic.out(1,0.55)']) {
    const curve = motion.ease(name);
    assert.ok(Math.abs(curve(0)) < 1e-9 && Math.abs(curve(1) - 1) < 1e-9, name);
  }
  assert.ok(Math.max(...Array.from({ length: 99 }, (_, i) => motion.ease('back.out(1.8)')(i / 99))) > 1.05, 'back overshoots');
});

test('an element keeps the position its stylesheet gave it', () => {
  const { engine, run, element } = world();
  const el = element({ transform: 'matrix(1, 0, 0, 1, -120, 8)' });
  engine.to(el, { y: 0, scale: 1.1, duration: 0.2 });
  run(0.3);
  assert.deepEqual(moveOf(el), [-120, 0]);
  assert.match(el.style.transform, /scale\(1\.1\)/);
  engine.set(el, { clearProps: 'transform' });
  assert.equal(el.style.transform, '');
});

test('autoAlpha hides an element only when it has faded out', () => {
  const { engine, run, element } = world();
  const el = element();
  engine.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 });
  assert.equal(el.style.visibility, 'hidden', 'the first frame does not flash');
  run(0.1);
  assert.equal(el.style.visibility, 'inherit');
  run(0.2);
  assert.equal(el.style.opacity, '1');
  engine.to(el, { autoAlpha: 0, duration: 0.1 });
  run(0.2);
  assert.equal(el.style.visibility, 'hidden');
});

test('shadows and blurs change smoothly between different notations', () => {
  const { engine, run, element } = world();
  const el = element({ boxShadow: 'rgba(0, 0, 0, 0.4) 0px 10px 20px 0px' });
  engine.to(el, { boxShadow: '0 20px 40px rgba(0,0,0,.8)', duration: 1, ease: 'none' });
  run(0.5);
  const [, y, blur, , , , , alpha] = el.style.boxShadow.match(/-?[\d.]+/g).map(Number);
  assert.ok(Math.abs(y - 15) < 0.6 && Math.abs(blur - 30) < 1 && Math.abs(alpha - 0.6) < 0.02, el.style.boxShadow);
  engine.fromTo(el, { filter: 'blur(12px)' }, { filter: 'blur(0px)', duration: 1, ease: 'none' });
  run(0.5);
  assert.match(el.style.filter, /^blur\((5\.|6)/);
});

test('stagger, delay, repeat and yoyo', () => {
  const { engine, run } = world();
  const items = [{ v: 0 }, { v: 0 }, { v: 0 }];
  let finished = 0;
  engine.to(items, { v: 1, duration: 0.1, stagger: 0.2, ease: 'none', onComplete: () => { finished += 1; } });
  run(0.25);
  assert.deepEqual(items.map((item) => item.v > 0), [true, true, false]);
  run(0.4);
  assert.deepEqual([items.map((item) => item.v), finished], [[1, 1, 1], 1]);
  const swing = { v: 0 };
  engine.to(swing, { v: 1, duration: 0.2, repeat: 1, yoyo: true, delay: 0.2, ease: 'none' });
  run(0.19);
  assert.equal(swing.v, 0);
  run(0.2);
  assert.ok(swing.v > 0.7);
  run(0.3);
  assert.equal(swing.v, 0, 'ends where it started');
});

test('newer animations replace older ones as asked', () => {
  const { engine, run } = world();
  const target = { a: 0, b: 0 };
  engine.to(target, { a: 100, b: 100, duration: 1, ease: 'none' });
  run(0.1);
  engine.to(target, { a: -5, duration: 0.1, overwrite: 'auto' });
  run(0.2);
  assert.equal(target.a, -5);
  assert.ok(target.b > 20, 'the other value carries on');
  engine.to(target, { b: 0, duration: 0.1, overwrite: true });
  run(1.2);
  assert.deepEqual([target.a, target.b], [-5, 0]);
  engine.to(target, { a: 9, b: 9, duration: 0.1 });
  engine.killTweensOf(target, 'a');
  run(0.2);
  assert.deepEqual([target.a, target.b], [-5, 9]);
});

test('timeline steps run one after another; delayedCall waits', () => {
  const { engine, run, element } = world();
  const el = element();
  engine.timeline({ defaults: { overwrite: true } }).fromTo(el, { scale: 0.8 }, { scale: 1.2, duration: 0.2, ease: 'none' }).to(el, { scale: 1, duration: 0.2, ease: 'none' });
  run(0.19);
  assert.ok(Number(/scale\(([\d.]+)/.exec(el.style.transform)[1]) > 1.1);
  run(0.3);
  assert.doesNotMatch(el.style.transform, /scale/);
  let called = false;
  engine.delayedCall(0.2, () => { called = true; });
  run(0.1);
  assert.equal(called, false);
  run(0.2);
  assert.equal(called, true);
});

test('after the tab was hidden an animation carries on instead of jumping', () => {
  const { engine, run, jump } = world();
  const target = { v: 0 };
  engine.to(target, { v: 1, duration: 0.5, ease: 'none' });
  run(0.1);
  jump(60000);
  run(0.016);
  assert.ok(target.v < 0.4, String(target.v));
});
