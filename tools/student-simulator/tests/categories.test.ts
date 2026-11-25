import assert from 'node:assert/strict';
import test from 'node:test';
import {parseMixedConfig} from '../src/journeys/mixed-config.ts';
import {categoryWeights, chooseCategory, parseRideConfig} from '../src/journeys/ride-config.ts';

test('vehicle category weights reject missing, unknown, negative and all-zero categories', () => {
  const good = {E_BIKE: 30, E_MOPED: 30, E_MOTORCYCLE: 40};
  for (const bad of [{E_BIKE: 1}, {...good, EXTRA: 1}, {...good, E_BIKE: -1},
    {...good, E_BIKE: NaN}, {E_BIKE: 0, E_MOPED: 0, E_MOTORCYCLE: 0}]) {
    assert.throws(() => categoryWeights(bad, 'test'));
    assert.throws(() => parseMixedConfig({vehicleCategoryWeights: bad}));
    assert.throws(() => parseRideConfig({vehicleCategoryWeights: bad}));
  }
  assert.deepEqual(parseMixedConfig(undefined).vehicleCategoryWeights, good);
  assert.deepEqual(parseRideConfig(undefined).vehicleCategoryWeights, good);
  assert.deepEqual(parseMixedConfig({vehicleCategory: 'E_MOPED'}).vehicleCategoryWeights,
    {E_BIKE: 0, E_MOPED: 1, E_MOTORCYCLE: 0});
  assert.throws(() => parseMixedConfig({vehicleCategory: 'E_MOPED', vehicleCategoryWeights: good}));
});

test('weighted choice covers all categories and never chooses a disabled category', (t) => {
  const weights = {E_BIKE: 30, E_MOPED: 30, E_MOTORCYCLE: 40};
  let draw = 0;
  t.mock.method(Math, 'random', () => draw);
  assert.equal(chooseCategory(weights), 'E_BIKE');
  draw = 0.3;
  assert.equal(chooseCategory(weights), 'E_MOPED');
  draw = 0.6;
  assert.equal(chooseCategory(weights), 'E_MOTORCYCLE');
  draw = 0.9999;
  assert.equal(chooseCategory({E_BIKE: 0, E_MOPED: 1, E_MOTORCYCLE: 0}), 'E_MOPED');
});
