import { calculatePercentageTargetPounds, deriveFixedTargetPercentage } from '../src/models/workout';

test.each([
  [80, 120.0625, 96.1],
  [70, 0.5, 0.4],
  [100, 1.2499999999999998, 1.2],
  [1, 0.1, 0],
  [1, 5, 0.1],
  [100, Number.MAX_VALUE, Number.MAX_VALUE],
])('rounds %s percent of %s pounds to %s pounds', (percentage, maximum, expected) => {
  expect(calculatePercentageTargetPounds(percentage, maximum)).toBe(expected);
});

test('a fixed weight can derive zero or a fractional percentage and has no percentage above its maximum', () => {
  expect(deriveFixedTargetPercentage(0, 200)).toBe(0);
  expect(deriveFixedTargetPercentage(100.5, 200)).toBe(50.3);
  expect(deriveFixedTargetPercentage(100.49999999999999, 200)).toBe(50.2);
  expect(deriveFixedTargetPercentage(200, 200)).toBe(100);
  expect(deriveFixedTargetPercentage(200.1, 200)).toBeUndefined();
});
