"""The building blocks of a line, as SimPy processes and resources, behaving like the 3D line.

Each block mirrors what the kit does in the 3D scene (src/station/kit/Line.js, Ports.js), so the
same params give the same timing in SimPy and in 3D:

    Source(env, rec, params)                 the line's supply: hands out units 1..runSize to the
                                             first station (kit: the line's first input port); in
                                             shift mode a unit is always ready (unlimited supply)
    Belt(env, rec, belt)                     the belt between two stations: holds `capacity` units,
                                             each rides `travelSeconds`, one enters every
                                             `spacingSeconds` (kit: ProductionLine's belts)
    Sink(env, rec, station_id)               where finished units leave the line (last output port)
    Station(env, rec, params, station, inlet, outlet)
                                             one station: a SimPy Resource (its machine) that takes
                                             a unit from its inlet, runs its phases (intake, work,
                                             output), may break down, may scrap the unit, and puts
                                             it on its outlet, waiting while the outlet is full

An inlet has can_take(), take() and waiting; an outlet has can_put(unit) and put(station, unit).
A model may write its own blocks with the same methods (sim/README.md, "Writing your own block").

In shift mode (params.shift) a Station takes no new unit during a break (params.calendar): it
finishes the unit it is on, then waits for the break to end.
"""
from collections import deque

import simpy

from .params import PHASES
from .recorder import Unit

EPS = 1e-9


class _Signal:
    """Wakes every process waiting on a block when its state changes."""

    def __init__(self, env):
        self.env = env
        self.event = env.event()

    def notify(self):
        event, self.event = self.event, self.env.event()
        event.succeed()

    def wait(self, until=None):
        """An event: the next change, or the time `until` (absolute), whichever is first."""
        if until is None:
            return self.event
        return self.env.any_of([self.event, self.env.timeout(max(0.0, until - self.env.now))])


class Source:
    """Units 1..runSize, released one at a time to the first station; in shift mode as many as
    the first station takes (the supply never runs out during a shift)."""

    id = 'source'

    def __init__(self, env, rec, params, waiting='Run complete: every unit released'):
        self.env = env
        self.rec = rec
        self.run_size = None if params.shift else params.run_size
        self.released = 0
        self.waiting = waiting

    def can_take(self):
        return self.run_size is None or self.released < self.run_size

    def take(self, station_id):
        if not self.can_take():
            yield self.env.event()  # never triggers: the run is over for this station
        self.released += 1
        unit = Unit(self.released)
        self.rec.release(unit, station_id)
        return unit


class Belt:
    """A belt conveyor between two stations, first in first out (kit ProductionLine belts).

    A unit put on the belt reaches its end `travelSeconds` later, but never sooner than
    `spacingSeconds` after the unit in front was taken (it queues one pitch behind it). The belt
    takes a new unit while it holds fewer than `capacity` and the last one has moved a pitch on.
    """

    def __init__(self, env, rec, belt, waiting=None):
        self.env = env
        self.rec = rec
        self.id = belt['id']
        self.capacity = int(belt['capacity'])
        self.travel = float(belt['travelSeconds'])
        self.spacing = float(belt['spacingSeconds'])
        self.items = deque()  # (unit, time it went on)
        self.last_put = float('-inf')
        self.last_take = float('-inf')
        self.waiting = waiting or belt.get('waiting') or f"Waiting for {belt['from']}"
        self.signal = _Signal(env)

    # outlet side --------------------------------------------------------------------------------

    def room_at(self):
        """When the next unit may go on (None while the belt is full)."""
        if len(self.items) >= self.capacity:
            return None
        return max(self.env.now, self.last_put + self.spacing)

    def can_put(self, unit=None):
        at = self.room_at()
        return at is not None and at <= self.env.now + EPS

    def put(self, station_id, unit):
        while not self.can_put(unit):
            yield self.signal.wait(self.room_at())
        self.items.append((unit, self.env.now))
        self.last_put = self.env.now
        self.rec.leave(station_id, unit, self.id)
        self.signal.notify()

    # inlet side ---------------------------------------------------------------------------------

    def ready_at(self):
        """When the front unit is at the end of the belt (None while the belt is empty)."""
        if not self.items:
            return None
        _, put_at = self.items[0]
        return max(put_at + self.travel, self.last_take + self.spacing)

    def can_take(self):
        at = self.ready_at()
        return at is not None and at <= self.env.now + EPS

    def take(self, station_id):
        while not self.can_take():
            yield self.signal.wait(self.ready_at())
        unit, _ = self.items.popleft()
        self.last_take = self.env.now
        self.signal.notify()
        return unit


class Sink:
    """The end of the line: a finished unit leaves (exit)."""

    id = 'sink'

    def __init__(self, env, rec, station_id=None):
        self.env = env
        self.rec = rec

    def can_put(self, unit=None):
        return True

    def put(self, station_id, unit):
        self.rec.exit(station_id, unit)
        return
        yield  # a generator, like Belt.put


class _Breakdown:
    def __init__(self, entry, params, rng):
        self.name = entry['name']
        self.resource = entry['resource']
        self.mtbf = float(entry['mtbf'])
        self.mttr = float(entry['mttr'])
        self.params = params
        self.rng = rng
        self.busy = 0.0
        self.next = params.expovariate(self.mtbf, rng)


class Station:
    """One station of the line.

    Its machine is a SimPy Resource with the capacity of the resource its intake phase uses: the
    station takes a unit only when a place on the machine is free, and keeps it until the unit is
    on the outlet (a finished unit that can't leave blocks the station, as in 3D).

    Before each phase the station checks its breakdowns: each counts the seconds its resource has
    worked, and fails once that passes an exponential draw with mean `mtbf`; the repair takes an
    exponential draw with mean `mttr`. A breakdown stops the whole station.

    When the station takes a unit it decides, with chance `scrapRate`, that the unit is scrap: it
    still runs every phase (the output phase is the reject path) and then leaves the line.
    """

    def __init__(self, env, rec, params, station, inlet, outlet):
        self.env = env
        self.rec = rec
        self.params = params
        self.spec = station
        self.id = station['id']
        self.inlet = inlet
        self.outlet = outlet
        self.phases = [(name, station['phases'][name]) for name in PHASES if name in station.get('phases', {})]
        if not self.phases:
            raise ValueError(f'{self.id}: a station needs at least one phase')
        capacity = int(station['resources'][self.phases[0][1]['resource']]['capacity'])
        self.machine = simpy.Resource(env, capacity=capacity)
        self.times = params.rng(f'{self.id}/times')
        self.scrap_rng = params.rng(f'{self.id}/scrap')
        self.scrap_rate = float(station.get('scrapRate', 0) or 0)
        stops = station.get('breakdowns', [])
        self.changeovers = [entry for entry in stops if entry.get('everyGoodUnits')]
        self.good_units = 0
        self.breakdowns = [_Breakdown(entry, params, params.rng(f"{self.id}/breakdown/{entry['name']}"))
                           for entry in stops if not entry.get('everyGoodUnits')]
        self.repaired = None  # an event while the station is down
        self.calendar = params.calendar if params.shift else None
        self.process = env.process(self.run())

    def run(self):
        """Takes the next unit whenever the machine has room (and, in a shift, no break is on),
        and works on it."""
        while True:
            request = self.machine.request()
            yield request
            if self.calendar:
                yield from self.calendar.hold(self.env)
            if not self.inlet.can_take():
                self.rec.wait(self.id, self.inlet.waiting)
            unit = yield from self.inlet.take(self.id)
            if self.calendar:  # the unit came during a break: it is started after it
                yield from self.calendar.hold(self.env)
            self.env.process(self.serve(unit, request))

    def serve(self, unit, request):
        rec, env = self.rec, self.env
        rec.arrive(self.id, unit, self.inlet.id)
        if self.params.options['scrap'] and self.scrap_rate > 0:
            unit.data['reject'] = self.scrap_rng.random() < self.scrap_rate
        for name, phase in self.phases:
            yield from self.check_breakdowns(phase['resource'])
            # A repair before intake can finish in the middle of a break.
            if self.calendar and name == self.phases[0][0]:
                yield from self.calendar.hold(env)
            rec.start(self.id, unit, name)
            seconds = self.params.sample(phase, self.times)
            yield env.timeout(seconds)
            for breakdown in self.breakdowns:
                if breakdown.resource == phase['resource']:
                    breakdown.busy += seconds
            rec.finish(self.id, unit, name)
        if unit.data.get('reject'):
            rec.reject(self.id, unit, 'scrap')
        else:
            if not self.outlet.can_put(unit):
                rec.block(self.id, unit, self.outlet.id)
            yield from self.outlet.put(self.id, unit)
            # The full box has left, but its machine is occupied until the
            # next box is ready, even in nominal and no-breakdown runs.
            self.good_units += 1
            for change in self.changeovers:
                if self.good_units % change['everyGoodUnits'] == 0:
                    yield env.timeout(change['mttr'])
        self.machine.release(request)

    def check_breakdowns(self, resource):
        """Waits out a breakdown in progress, or starts one that is due."""
        if self.repaired is not None:
            yield self.repaired
            return
        if not self.params.options['breakdowns']:
            return
        for breakdown in self.breakdowns:
            if breakdown.resource != resource or breakdown.busy < breakdown.next:
                continue
            self.repaired = self.env.event()
            self.rec.down(self.id, breakdown.name, breakdown.resource)
            yield self.env.timeout(self.params.expovariate(breakdown.mttr, breakdown.rng))
            self.rec.up(self.id, breakdown.name, breakdown.resource)
            breakdown.busy = 0.0
            breakdown.next = self.params.expovariate(breakdown.mtbf, breakdown.rng)
            repaired, self.repaired = self.repaired, None
            repaired.succeed()
