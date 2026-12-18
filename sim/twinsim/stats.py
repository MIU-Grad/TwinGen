"""Statistics over replications (sim/KPIS.md, "Many runs and ranges").

    describe(values) -> {n, mean, sd, low, high, min, max}
        low..high is the 95 % confidence interval of the mean (Student t), the range the true
        long-run average lies in with 95 % confidence. With one value it is that value.
    paired(a, b) -> describe([b_i - a_i])
        the difference between two scenarios run on the same seeds (common random numbers): the
        difference a change makes, without the luck of the draw in it.
    scale(stats, factor)
        a description multiplied by a constant (per shift → per week).
"""
import math

# Two-sided 95 % critical values of Student's t, by degrees of freedom.
_T95 = {
    1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262,
    10: 2.228, 11: 2.201, 12: 2.179, 13: 2.160, 14: 2.145, 15: 2.131, 16: 2.120, 17: 2.110,
    18: 2.101, 19: 2.093, 20: 2.086, 21: 2.080, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.060,
    26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042, 40: 2.021, 60: 2.000, 120: 1.980,
}


def t95(df):
    if df < 1:
        return 0.0
    if df in _T95:
        return _T95[df]
    if df > 120:
        return 1.960
    return _T95[max(key for key in _T95 if key <= df)]  # the next smaller df: a slightly wider interval


def _r(value, digits=4):
    return None if value is None else round(value, digits)


def describe(values):
    values = [float(v) for v in values if v is not None]
    n = len(values)
    if n == 0:
        return {'n': 0, 'mean': None, 'sd': None, 'low': None, 'high': None, 'min': None, 'max': None}
    mean = sum(values) / n
    sd = math.sqrt(sum((v - mean) ** 2 for v in values) / (n - 1)) if n > 1 else 0.0
    half = t95(n - 1) * sd / math.sqrt(n) if n > 1 else 0.0
    return {'n': n, 'mean': _r(mean), 'sd': _r(sd), 'low': _r(mean - half), 'high': _r(mean + half), 'min': _r(min(values)), 'max': _r(max(values))}


def paired(a, b):
    """b − a, run by run (both lists in seed order)."""
    return describe([None if x is None or y is None else y - x for x, y in zip(a, b)])


def scale(stats, factor):
    out = dict(stats)
    for key in ('mean', 'low', 'high', 'min', 'max'):
        if out.get(key) is not None:
            out[key] = _r(out[key] * factor)
    if out.get('sd') is not None:
        out['sd'] = _r(out['sd'] * abs(factor))
    if factor < 0 and out.get('low') is not None:
        out['low'], out['high'] = out['high'], out['low']
        out['min'], out['max'] = out['max'], out['min']
    return out
