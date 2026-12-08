import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ScalableClock } from '@e-mobile-hub/shared/time';
import { applyClockSnapshot } from '../core/time/clock-sync.js';
import { systemClock } from '../core/time/system-clock.js';

test('peer clock state makes this backend run at the same speed and simulated time', () => {
  // Backend gốc: đổi sang 8x rồi chạy thêm 5 giây thật
  let realMs = 1_700_000_000_000;
  const origin = new ScalableClock({ speed: 1, anchorRealMs: realMs, realNow: () => realMs });
  realMs += 10_000;
  const state = origin.setSpeed(8);
  realMs += 5_000;

  try {
    assert.equal(applyClockSnapshot(state, realMs), true);
    assert.equal(systemClock.getSpeed(), 8);
    // Lệch vài ms do systemClock đọc Date.now() thật
    assert.ok(Math.abs(systemClock.nowMs() - origin.nowMs()) < 1_000);
  } finally {
    systemClock.reset();
  }
});

test('malformed or out-of-range clock state is rejected and leaves the clock unchanged', () => {
  systemClock.reset();
  assert.equal(applyClockSnapshot(null), false);
  assert.equal(applyClockSnapshot({ speed: 8 }), false);
  assert.equal(applyClockSnapshot({ speed: '8', anchorRealMs: 1, anchorSimMs: 1 }), false);
  assert.equal(applyClockSnapshot({ speed: 9_999, anchorRealMs: Date.now(), anchorSimMs: Date.now() }), false);
  assert.equal(systemClock.getSpeed(), 1);
});
