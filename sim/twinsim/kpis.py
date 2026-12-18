"""The industrial KPIs of one shift, worked out from a shift log's events (sim/KPIS.md).

    kpis(log, params) -> dict       params: the twinsim.Params the shift ran on
    kpi_table(log, k) -> str        the KPIs as a table for the terminal

Everything is measured over the shift's working windows (the shift without its breaks; a warm-up
before the shift is not counted). The definitions, with a worked example, are in sim/KPIS.md;
in short:

- planned time      the working windows' total (shift − breaks)
- ideal cycle       a station's typical intake + work + output, ÷ its capacity; the line's
                    bottleneck is the station with the longest ideal cycle
- OEE               good units × the bottleneck's ideal cycle ÷ planned time
                    = availability × performance × quality, where availability is the
                    bottleneck's (planned − down) ÷ planned and quality good ÷ (good + scrap)
- losses            the bottleneck's planned time in units, split into breakdowns, starved,
                    blocked, speed (slower cycles, a unit unfinished at the end), and after the
                    bottleneck (scrap, units still on their way out); they add up exactly to the
                    good output
- bottleneck share  the share of working time each station was the bottleneck: at every moment
                    the station whose current active period (working or broken down, without a
                    pause) is the longest (the active-period method)
- money             contribution = good × margin − scrap × scrap cost; downtime cost = every
                    station's downtime hours × the cost per hour (the units breakdowns cost come
                    from comparing with a run without breakdowns: twinsim/experiment.py)
"""
from .params import PHASES

EPS = 1e-9


def _r(value, digits=4):
    return None if value is None else round(value, digits)


def _ratio(a, b):
    return a / b if b > EPS else None


def _overlap(intervals, windows):
    """Total length of the intervals inside the windows (both lists of (start, stop))."""
    total = 0.0
    for start, stop in intervals:
        for begin, end in windows:
            low, high = max(start, begin), min(stop, end)
            if high > low:
                total += high - low
    return total


def _inside(t, windows):
    return any(begin - EPS <= t <= end + EPS for begin, end in windows)


def _merge(intervals, gap=1e-6):
    merged = []
    for start, stop in sorted(intervals):
        if merged and start <= merged[-1][1] + gap:
            merged[-1][1] = max(merged[-1][1], stop)
        else:
            merged.append([start, stop])
    return merged


def ideal_cycle(station):
    """A station's ideal seconds per unit: its typical phases ÷ the capacity of its machine."""
    phases = [station['phases'][name] for name in PHASES if name in station.get('phases', {})]
    if not phases:
        return 0.0
    capacity = int(station['resources'][phases[0]['resource']]['capacity'])
    return round(sum(float(phase['typical']) for phase in phases) / max(capacity, 1), 6)


def _bottleneck_share(active, windows, end):
    """For each station, the share of working time it was the bottleneck (active-period method)."""
    stations = list(active)
    points = sorted({t for spans in active.values() for span in spans for t in span} | {t for w in windows for t in w})
    share = {s: 0.0 for s in stations}
    cursor = {s: 0 for s in stations}
    for a, b in zip(points, points[1:]):
        if b - a <= EPS or not _inside((a + b) / 2, windows):
            continue
        middle, best, longest = (a + b) / 2, None, 0.0
        for s in stations:
            spans = active[s]
            while cursor[s] < len(spans) and spans[cursor[s]][1] <= middle:
                cursor[s] += 1
            if cursor[s] < len(spans) and spans[cursor[s]][0] <= middle:
                length = spans[cursor[s]][1] - spans[cursor[s]][0]
                if length > longest:
                    best, longest = s, length
        if best is not None:
            share[best] += b - a
    total = sum(end - begin for begin, end in windows)
    return {s: _r(share[s] / total if total > 0 else 0.0) for s in stations}


def kpis(log, params):
    shift = log.get('shift')
    if not shift:
        raise ValueError('kpis() needs a shift log (run with --shift / options.shift)')
    start, end = float(shift['start']), float(shift['end'])
    windows = params.calendar.windows()
    planned = sum(b - a for a, b in windows)
    stations = params.stations
    ids = [station['id'] for station in stations]
    ideal = {station['id']: ideal_cycle(station) for station in stations}
    bottleneck = max(ids, key=lambda s: ideal[s])

    phases = {s: [] for s in ids}
    downs = {s: [] for s in ids}          # [start, stop, name]
    waits = {s: [] for s in ids}
    blocks = {s: [] for s in ids}
    handed = {s: 0 for s in ids}          # units handed on or rejected inside the shift
    scrapped = {s: 0 for s in ids}
    open_phase, released, exits, wip_changes = {}, {}, [], []

    for event in log['events']:
        kind, t, s = event['kind'], event['t'], event.get('station')
        in_shift = start - EPS <= t <= end + EPS
        if kind == 'release':
            released[event['unit']] = t
            wip_changes.append((t, 1))
        elif kind == 'start':
            open_phase[(s, event['unit'], event['phase'])] = t
        elif kind == 'finish':
            begun = open_phase.pop((s, event['unit'], event['phase']), None)
            if begun is not None:
                phases[s].append((begun, t))
        elif kind == 'down':
            downs[s].append([t, None, event['name']])
        elif kind == 'up':
            if downs[s] and downs[s][-1][1] is None:
                downs[s][-1][1] = t
        elif kind == 'wait':
            waits[s].append([t, None])
        elif kind == 'arrive':
            if waits[s] and waits[s][-1][1] is None:
                waits[s][-1][1] = t
        elif kind == 'block':
            blocks[s].append([t, None])
        elif kind in ('leave', 'exit', 'reject'):
            if kind == 'leave' and blocks[s] and blocks[s][-1][1] is None:
                blocks[s][-1][1] = t
            if in_shift:
                handed[s] += 1
                if kind == 'reject':
                    scrapped[s] += 1
            if kind == 'exit':
                exits.append((t, event['unit']))
            if kind != 'leave':
                wip_changes.append((t, -1))
    # Whatever is still open at the shift's end ends there.
    for (s, _, _), begun in open_phase.items():
        phases[s].append((begun, end))
    for table in (downs, waits, blocks):
        for spans in table.values():
            for span in spans:
                if span[1] is None:
                    span[1] = end

    good = sum(1 for t, _ in exits if start - EPS <= t <= end + EPS)
    scrap = sum(scrapped.values())
    target = params.operations['target'].get('perShift')

    per_station, raw = {}, {}
    for s in ids:
        busy = _overlap(phases[s], windows)
        down = _overlap([(a, b) for a, b, _ in downs[s]], windows)
        starved = _overlap(waits[s], windows)
        blocked = _overlap(blocks[s], windows)
        units, good_here = handed[s], handed[s] - scrapped[s]
        causes = {}
        for a, b, name in downs[s]:
            seconds = _overlap([(a, b)], windows)
            entry = causes.setdefault(name, {'seconds': 0.0, 'stops': 0})
            entry['seconds'] += seconds
            if start - EPS <= a <= end + EPS:
                entry['stops'] += 1
        raw[s] = {'down': down, 'starved': starved, 'blocked': blocked, 'units': units}
        available = planned - down
        availability = _ratio(available, planned)
        performance = _ratio(units * ideal[s], available)
        quality = _ratio(good_here, units)
        per_station[s] = {
            'idealCycle': _r(ideal[s]),
            'units': units,
            'scrap': scrapped[s],
            'busy': _r(busy),
            'down': _r(down),
            'starved': _r(starved),
            'blocked': _r(blocked),
            'utilisation': _r(_ratio(busy, planned * _capacity(params.station(s)))),
            'stops': sum(entry['stops'] for entry in causes.values()),
            'downtime': {name: {'seconds': _r(entry['seconds']), 'stops': entry['stops']} for name, entry in causes.items()},
            'availability': _r(availability),
            'performance': _r(performance),
            'quality': _r(quality),
            'oee': _r(_ratio(good_here * ideal[s], planned)),
        }

    # The line, measured at its bottleneck.
    b = raw[bottleneck]
    cycle = ideal[bottleneck]
    oee = _ratio(good * cycle, planned)
    availability = _ratio(planned - b['down'], planned)
    quality = _ratio(good, good + scrap)
    performance = oee / (availability * quality) if oee is not None and availability and quality else None

    capacity_units = planned / cycle if cycle > 0 else 0.0
    losses = {
        'capacity': capacity_units,
        'breakdowns': b['down'] / cycle if cycle > 0 else 0.0,
        'starved': b['starved'] / cycle if cycle > 0 else 0.0,
        'blocked': b['blocked'] / cycle if cycle > 0 else 0.0,
    }
    losses['speed'] = capacity_units - losses['breakdowns'] - losses['starved'] - losses['blocked'] - b['units']
    losses['afterBottleneck'] = b['units'] - good
    losses['good'] = good

    # WIP over the shift and lead times of the units that came out in it.
    wip, area, peak, previous = 0, 0.0, 0, start
    for t, change in sorted(wip_changes):
        if t > start:
            span = min(t, end) - previous
            if span > 0:
                area += wip * span
                previous = min(t, end)
        wip += change
        if start <= t <= end:
            peak = max(peak, wip)
    area += wip * max(0.0, end - previous)
    lead = sorted(t - released[unit] for t, unit in exits if start - EPS <= t <= end + EPS and unit in released)
    p95 = lead[min(len(lead) - 1, int(0.95 * len(lead)))] if lead else None

    active = {s: _merge(phases[s] + [(a, c) for a, c, _ in downs[s]]) for s in ids}
    share = _bottleneck_share(active, windows, end)

    economics = params.economics
    down_hours = sum(raw[s]['down'] for s in ids) / 3600
    contribution = good * economics['marginPerUnit'] - scrap * economics['scrapCostPerUnit']

    return {
        'shift': {'start': start, 'end': end, 'plannedSeconds': _r(planned), 'breaks': shift['breaks']},
        'output': {
            'good': good,
            'scrap': scrap,
            'target': target,
            'attainment': _r(_ratio(good, target)) if target else None,
            'hit': (good >= target) if target else None,
        },
        'throughputPerHour': _r(good / (planned / 3600) if planned > 0 else 0.0),
        'oee': {
            'oee': _r(oee), 'availability': _r(availability), 'performance': _r(performance), 'quality': _r(quality),
            'bottleneck': bottleneck, 'idealCycle': _r(cycle),
        },
        'losses': {key: _r(value) for key, value in losses.items()},
        'downtime': {'seconds': _r(down_hours * 3600), 'stops': sum(per_station[s]['stops'] for s in ids)},
        'bottleneckShare': share,
        'wip': {'mean': _r(area / (end - start) if end > start else 0.0), 'max': peak},
        'leadTime': {'mean': _r(sum(lead) / len(lead) if lead else None), 'p95': _r(p95), 'max': _r(lead[-1] if lead else None)},
        'quality': {'firstPassYield': _r(quality)},
        'money': {
            'currency': economics['currency'],
            'contribution': _r(contribution, 2),
            'scrapCost': _r(scrap * economics['scrapCostPerUnit'], 2),
            'downtimeCost': _r(down_hours * economics['downtimeCostPerHour'], 2),
            'assumed': bool(economics.get('assumed')),
        },
        'stations': per_station,
    }


def _capacity(station):
    phases = [station['phases'][name] for name in PHASES if name in station.get('phases', {})]
    return max(1, int(station['resources'][phases[0]['resource']]['capacity'])) if phases else 1


def _pct(value):
    return '—' if value is None else f'{value * 100:.1f} %'


def kpi_table(log, k):
    names = {station['id']: f"{station.get('code') or ''} {station.get('name') or station['id']}".strip() for station in log['stations']}
    out, oee, losses, money = k['output'], k['oee'], k['losses'], k['money']
    hours = k['shift']['plannedSeconds'] / 3600
    target = f" · target {out['target']} ({_pct(out['attainment'])}, {'hit' if out['hit'] else 'missed'})" if out['target'] else ''
    lines = [
        f"{log['name']} · one shift ({hours:g} h working) · scenario {log['scenario']} · seed {log['seed']}",
        f"output {out['good']} good, {out['scrap']} scrap{target}",
        f"throughput {k['throughputPerHour']}/h · WIP mean {k['wip']['mean']}, max {k['wip']['max']} · lead time mean {k['leadTime']['mean']} s, p95 {k['leadTime']['p95']} s",
        f"OEE {_pct(oee['oee'])} = availability {_pct(oee['availability'])} × performance {_pct(oee['performance'])} × quality {_pct(oee['quality'])} (at {names[oee['bottleneck']]}, ideal {oee['idealCycle']} s)",
        f"losses (units): capacity {losses['capacity']:.1f} − breakdowns {losses['breakdowns']:.1f} − starved {losses['starved']:.1f} − blocked {losses['blocked']:.1f} − speed {losses['speed']:.1f} − after bottleneck {losses['afterBottleneck']:.1f} = {losses['good']} good",
        f"money ({money['currency']}{', rates assumed' if money['assumed'] else ''}): contribution {money['contribution']:.2f} · scrap cost {money['scrapCost']:.2f} · downtime cost {money['downtimeCost']:.2f}",
        '',
        f"{'station':<28}{'units':>6}{'OEE':>8}{'avail':>8}{'util':>7}{'starv %':>8}{'block %':>8}{'down min':>9}{'stops':>6}{'bneck %':>8}",
    ]
    planned = k['shift']['plannedSeconds']
    for s, st in k['stations'].items():
        lines.append(
            f"{names[s][:27]:<28}{st['units']:>6}{_pct(st['oee']):>8}{_pct(st['availability']):>8}{st['utilisation']:>7.2f}"
            f"{st['starved'] / planned * 100:>7.1f}%{st['blocked'] / planned * 100:>7.1f}%{st['down'] / 60:>9.1f}{st['stops']:>6}{k['bottleneckShare'][s] * 100:>7.1f}%"
        )
    causes = [(names[s], name, entry) for s, st in k['stations'].items() for name, entry in st['downtime'].items()]
    if causes:
        lines.append('downtime: ' + ' · '.join(f"{who} {name} {entry['seconds'] / 60:.1f} min ({entry['stops']} stops)" for who, name, entry in sorted(causes, key=lambda c: -c[2]['seconds'])))
    return '\n'.join(lines)
