"""The run's KPIs, worked out from a twinlog's events alone (sim/FORMAT.md, "summary").

The same function serves the run command, the validator and the analyst, so every number they
show comes from one piece of code and can be traced back to the events. A 3D-recorded log
(source 'twin') gets the same summary as a SimPy one, which is what makes them comparable.

    summarize(log) -> dict

A shift log (header `shift`) is summarised over the whole run up to the shift's end; its
industrial KPIs over the shift itself come from twinsim/kpis.py.
"""


def _r(value, digits=4):
    return None if value is None else round(value, digits)


def _closed(intervals, end):
    """Sum of [start, stop) intervals cut at `end`; one still open counts until `end`."""
    return sum(max(0.0, min(stop if stop is not None else end, end) - start) for start, stop in intervals)


def summarize(log):
    events = log['events']
    station_ids = [station['id'] for station in log['stations']]
    run_size = int(log['runSize'])

    released = {}
    exits = []        # (t, unit)
    rejects = []      # (t, unit, station)
    busy = {s: 0.0 for s in station_ids}
    starts = {}       # (station, unit, phase) -> t
    waits = {s: [] for s in station_ids}
    blocks = {s: [] for s in station_ids}
    downs = {s: [] for s in station_ids}
    units_done = {s: 0 for s in station_ids}
    last_done = {s: 0.0 for s in station_ids}  # when the station last handed a unit on
    belt_now = {b['id']: 0 for b in log['belts']}
    belt_max = {b['id']: 0 for b in log['belts']}
    belt_capacity = {b['id']: int(b['capacity']) for b in log['belts']}
    belt_full = {b['id']: [] for b in log['belts']}  # intervals the belt had no room
    wip_changes = []  # (t, +1 / -1)

    for event in events:
        kind, t = event['kind'], event['t']
        station = event.get('station')
        if kind == 'release':
            released[event['unit']] = t
            wip_changes.append((t, 1))
        elif kind == 'wait':
            waits[station].append([t, None])
        elif kind == 'arrive':
            if waits[station] and waits[station][-1][1] is None:
                waits[station][-1][1] = t
            belt = event['source']
            if belt in belt_now:
                if belt_now[belt] == belt_capacity[belt] and belt_full[belt]:
                    belt_full[belt][-1][1] = t
                belt_now[belt] -= 1
        elif kind == 'start':
            starts[(station, event['unit'], event['phase'])] = t
        elif kind == 'finish':
            begun = starts.pop((station, event['unit'], event['phase']), None)
            if begun is not None:
                busy[station] += t - begun
        elif kind == 'block':
            blocks[station].append([t, None])
        elif kind == 'leave':
            if blocks[station] and blocks[station][-1][1] is None:
                blocks[station][-1][1] = t
            belt = event['belt']
            belt_now[belt] += 1
            belt_max[belt] = max(belt_max[belt], belt_now[belt])
            if belt_now[belt] == belt_capacity[belt]:
                belt_full[belt].append([t, None])
            units_done[station] += 1
            last_done[station] = t
        elif kind == 'reject':
            rejects.append((t, event['unit'], station))
            units_done[station] += 1
            last_done[station] = t
            wip_changes.append((t, -1))
        elif kind == 'exit':
            exits.append((t, event['unit']))
            units_done[station] += 1
            last_done[station] = t
            wip_changes.append((t, -1))
        elif kind == 'down':
            downs[station].append([t, None])
        elif kind == 'up':
            if downs[station] and downs[station][-1][1] is None:
                downs[station][-1][1] = t

    leaving = [t for t, _ in exits] + [t for t, _, _ in rejects]
    last_event = events[-1]['t'] if events else 0.0
    if log.get('shift'):
        # A shift ends by the clock: it ran to its end, with units still in the line.
        finished = True
        makespan = float(log['shift']['end'])
    else:
        finished = len(exits) + len(rejects) >= run_size
        makespan = max(leaving) if finished and leaving else last_event

    # Throughput: good units over the whole run, and once the line is full (takt between exits).
    exit_times = sorted(t for t, _ in exits)
    gaps = [b - a for a, b in zip(exit_times, exit_times[1:])]
    takt = sum(gaps) / len(gaps) if gaps else None

    # WIP: units in the line, time-weighted over the run.
    wip, area, peak, previous = 0, 0.0, 0, 0.0
    for t, change in sorted(wip_changes):
        t = min(t, makespan)
        area += wip * (t - previous)
        previous = t
        wip += change
        peak = max(peak, wip)
    area += wip * max(0.0, makespan - previous)

    lead = [t - released[unit] for t, unit in exits if unit in released]

    stations = {}
    for s in station_ids:
        # Starved: waiting for work before the station's last unit; after it the run is over for it.
        starved = _closed(waits[s], last_done[s] or makespan)
        blocked = _closed(blocks[s], makespan)
        down = _closed(downs[s], makespan)
        stations[s] = {
            'units': units_done[s],
            'busy': _r(busy[s]),
            'starved': _r(starved),
            'blocked': _r(blocked),
            'down': _r(down),
            'breakdowns': len(downs[s]),
            'utilisation': _r(busy[s] / makespan if makespan > 0 else 0.0),
        }
    # The bottleneck: what limits the line for the longest time. A station limits while it works
    # or is broken down (its active time); a belt limits while it is full, because then the
    # station before it can't hand on. The longest of these is named.
    limits = {('station', s): busy[s] + _closed(downs[s], makespan) for s in station_ids}
    limits.update({('belt', b): _closed(belt_full[b], makespan) for b in belt_full})
    bottleneck_kind, bottleneck = max(limits, key=limits.get) if limits else (None, None)

    return {
        'finished': finished,
        'makespan': _r(makespan),
        'released': len(released),
        'exited': len(exits),
        'rejected': len(rejects),
        'inProcess': len(released) - len(exits) - len(rejects),
        'throughputPerHour': _r(len(exits) / makespan * 3600 if makespan > 0 else 0.0),
        'taktSeconds': _r(takt),
        'steadyPerHour': _r(3600 / takt if takt else None),
        'leadTime': {
            'mean': _r(sum(lead) / len(lead) if lead else None),
            'min': _r(min(lead) if lead else None),
            'max': _r(max(lead) if lead else None),
        },
        'wip': {'mean': _r(area / makespan if makespan > 0 else 0.0), 'max': peak},
        'belts': {belt: {'maxUnits': belt_max[belt], 'fullSeconds': _r(_closed(belt_full[belt], makespan))} for belt in belt_max},
        'stations': stations,
        'bottleneck': bottleneck,
        'bottleneckKind': bottleneck_kind,
    }
