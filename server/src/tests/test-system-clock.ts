import assert from 'node:assert/strict';
import { ScalableClock } from '@e-mobile-hub/shared/time';
import { systemClock } from '../core/time/system-clock.js';

function testScalableClockMath() {
  let fakeRealMs = 1_700_000_000_000;
  const clock = new ScalableClock({ speed: 1, anchorRealMs: fakeRealMs, realNow: () => fakeRealMs });

  assert.equal(clock.nowMs(), 1_700_000_000_000);
  assert.equal(clock.getSpeed(), 1);

  // Advance 10 real seconds at 1x -> +10s sim
  fakeRealMs += 10_000;
  assert.equal(clock.nowMs(), 1_700_000_010_000);

  // Switch to 8x smoothly without backward jump
  const after8x = clock.setSpeed(8);
  assert.equal(after8x.speed, 8);
  assert.equal(after8x.nowMs, 1_700_000_010_000);

  // Advance 10 real seconds at 8x -> +80s sim
  fakeRealMs += 10_000;
  assert.equal(clock.nowMs(), 1_700_000_090_000);

  // Switch to 16x smoothly
  clock.setSpeed(16);
  fakeRealMs += 5_000; // +80s sim
  assert.equal(clock.nowMs(), 1_700_000_170_000);
  assert.equal(clock.toRealMs(160_000), 10_000);

  // Advance by explicit 5 simulated minutes
  clock.advanceBy(300_000);
  assert.equal(clock.nowMs(), 1_700_000_470_000);

  // Reset back to 1x real time
  const reset = clock.reset();
  assert.equal(reset.speed, 1);
  assert.equal(reset.nowMs, fakeRealMs);

  // Reject invalid speed
  assert.throws(() => clock.setSpeed(0), RangeError);
  assert.throws(() => clock.setSpeed(-2), RangeError);
  assert.throws(() => clock.setSpeed(100), RangeError);

  // Sync remote snapshot
  const mirror = new ScalableClock({ realNow: () => fakeRealMs });
  mirror.syncFromState({ speed: 16, nowMs: 1_700_005_000_000 });
  fakeRealMs += 2_000;
  assert.equal(mirror.nowMs(), 1_700_005_032_000);

  // Sync compensates one-way latency: 100ms real at 16x = +1600ms sim
  const lagged = new ScalableClock({ realNow: () => fakeRealMs });
  lagged.syncFromState({ speed: 16, nowMs: 1_700_005_000_000, latencyMs: 100 });
  assert.equal(lagged.nowMs(), 1_700_005_001_600);

  console.log('✓ ScalableClock unit assertions passed');
}

function testSystemClockSingleton() {
  const initial = systemClock.reset();
  assert.equal(initial.speed, 1);
  const s16 = systemClock.setSpeed(16);
  assert.equal(s16.speed, 16);
  systemClock.reset();
  assert.equal(systemClock.getSpeed(), 1);
  console.log('✓ systemClock singleton assertions passed');
}

testScalableClockMath();
testSystemClockSingleton();
console.log('ALL SYSTEM CLOCK TESTS PASSED!');
