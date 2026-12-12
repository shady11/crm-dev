import { computeNewPrice, roundToStep } from './units-repricing.service';

describe('repricing math', () => {
  it('rounds to the nearest step and keeps cents exact', () => {
    expect(roundToStep(52_549.99, 100)).toBe(52_500);
    expect(roundToStep(52_550, 100)).toBe(52_600);
    expect(roundToStep(0.1 + 0.2, 0.01)).toBe(0.3);
    expect(roundToStep(1_234, 1000)).toBe(1_000);
  });

  it('raises and lowers by a percentage', () => {
    expect(computeNewPrice(50_000, 50, 'PERCENT', 5, 1)).toBe(52_500);
    expect(computeNewPrice(50_000, 50, 'PERCENT', -10, 1)).toBe(45_000);
    expect(computeNewPrice(33_333, 50, 'PERCENT', 3, 0.01)).toBe(34_332.99);
  });

  it('adds a fixed amount per unit', () => {
    expect(computeNewPrice(50_000, 50, 'AMOUNT', 2_500, 1)).toBe(52_500);
    expect(computeNewPrice(50_000, 50, 'AMOUNT', -60_000, 1)).toBe(-10_000);
  });

  it('works per square metre', () => {
    expect(computeNewPrice(50_000, 62.4, 'PER_SQM_DELTA', 100, 1)).toBe(56_240);
    expect(computeNewPrice(50_000, 62.4, 'PER_SQM_SET', 1_150, 100)).toBe(
      71_800,
    );
  });
});
