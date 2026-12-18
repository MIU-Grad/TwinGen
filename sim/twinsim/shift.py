"""The shift calendar: when the line works, from params.json's `operations` (sim/FORMAT.md).

A run in shift mode (`options.shift`, `--shift`) lasts one shift instead of one batch of runSize
units. Time 0 is when the run starts; with `start: "running"` a warm-up of `warmupHours` comes
first (the line fills up as in the middle of a week) and the measured shift begins after it.

    calendar = params.calendar
    calendar.start, calendar.end          the measured shift, in run seconds
    calendar.breaks                       [(start, end, name)], inside the shift
    calendar.windows()                    the working windows: the shift without its breaks
    calendar.planned                      planned production seconds (the windows' total)
    calendar.break_at(t)                  the break running at t, or None
    yield from calendar.hold(env)         waits until the line works again (a break ends)

Rule for every station (twinsim.Station does it; a model's own blocks must too): a station
finishes the unit it is working on, then takes no new unit until the break ends. Belts keep
moving the units already on them. Breakdowns count working seconds only, so none starts in a
break.
"""

HOUR = 3600.0
MINUTE = 60.0
STARTS = ('empty', 'running')

DEFAULT_OPERATIONS = {
    'shift': {'lengthHours': 8, 'breaks': [{'name': 'Break', 'afterHours': 4, 'minutes': 30}]},
    'shiftsPerWeek': 10,
    'start': 'empty',
    'warmupHours': 1,
    'target': {'perShift': None, 'assumed': True},
    'assumed': True,
}


class CalendarError(ValueError):
    """The operations section does not describe a shift a line can run."""


class Calendar:
    def __init__(self, operations):
        shift = operations.get('shift') or {}
        length = float(shift.get('lengthHours', 0)) * HOUR
        if length <= 0:
            raise CalendarError('operations.shift.lengthHours must be more than 0')
        start = operations.get('start', 'empty')
        if start not in STARTS:
            raise CalendarError(f"operations.start must be one of {', '.join(STARTS)}, not '{start}'")
        warmup = float(operations.get('warmupHours', 0)) * HOUR if start == 'running' else 0.0
        if warmup < 0:
            raise CalendarError('operations.warmupHours must not be negative')
        self.start = warmup
        self.end = warmup + length
        breaks = []
        for item in shift.get('breaks', []):
            begin = warmup + float(item['afterHours']) * HOUR
            stop = begin + float(item['minutes']) * MINUTE
            if item['minutes'] <= 0 or begin < self.start or stop > self.end:
                raise CalendarError(f"break '{item.get('name')}' must lie inside the shift and last more than 0 minutes")
            breaks.append((begin, stop, str(item.get('name') or 'Break')))
        breaks.sort()
        for (_, stop, name), (begin, _, other) in zip(breaks, breaks[1:]):
            if begin < stop:
                raise CalendarError(f"breaks '{name}' and '{other}' overlap")
        self.breaks = breaks

    def windows(self):
        """The working windows of the shift: [start, end] without the breaks."""
        windows, at = [], self.start
        for begin, stop, _ in self.breaks:
            if begin > at:
                windows.append((at, begin))
            at = stop
        if self.end > at:
            windows.append((at, self.end))
        return windows

    @property
    def planned(self):
        return sum(stop - begin for begin, stop in self.windows())

    def break_at(self, t):
        for begin, stop, name in self.breaks:
            if begin <= t < stop:
                return begin, stop, name
        return None

    def hold(self, env):
        """Waits while a break is running (a generator: `yield from calendar.hold(env)`)."""
        current = self.break_at(env.now)
        while current is not None:
            yield env.timeout(current[1] - env.now)
            current = self.break_at(env.now)

    def header(self):
        """The shift as the log's header carries it (twinlog `shift`)."""
        return {
            'start': round(self.start, 6),
            'end': round(self.end, 6),
            'plannedSeconds': round(self.planned, 6),
            'breaks': [{'name': name, 'start': round(begin, 6), 'end': round(stop, 6)} for begin, stop, name in self.breaks],
        }


def operations_of(data):
    """params.json's operations, with the defaults filled in for anything missing."""
    given = data.get('operations') or {}
    merged = {**DEFAULT_OPERATIONS, **given}
    merged['shift'] = {**DEFAULT_OPERATIONS['shift'], **(given.get('shift') or {})}
    merged['target'] = {**DEFAULT_OPERATIONS['target'], **(given.get('target') or {})}
    return merged
