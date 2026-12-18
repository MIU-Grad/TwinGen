"""The event log: twinlog v1 (sim/FORMAT.md). The Recorder is the only way a model writes events.

Every method checks its fields, so a model can't write a log the 3D player, the validator or the
analyst can't read. Times are the SimPy clock (env.now), rounded to the microsecond.

    rec = Recorder(env, params, scenario='base', model_hash=...)
    rec.release(unit, station)            a unit enters the line at its first station
    rec.wait(station, reason)             the station has nothing to take (starved)
    rec.arrive(station, unit, source)     the station takes the unit (source: a belt id or 'source')
    rec.start(station, unit, phase)       a phase begins: intake, work or output
    rec.finish(station, unit, phase)      ...and ends
    rec.block(station, unit, belt)        done, but the next belt has no room (blocked)
    rec.leave(station, unit, belt)        the unit goes onto the belt to the next station
    rec.reject(station, unit, reason)     the unit leaves the line at this station (scrap)
    rec.exit(station, unit)               the unit leaves the line finished, after the last station
    rec.down(station, name, resource)     a breakdown starts
    rec.up(station, name, resource)       ...and is repaired
    rec.done                              a SimPy event: every unit of the run has left the line
                                          (never in shift mode: a shift ends by the clock)

In shift mode the log's header also carries `shift` (the measured shift and its breaks).
"""
import json

from .params import PHASES, canonical, sha256

FORMAT = 'twinlog'
FORMAT_VERSION = 1
KINDS = ('release', 'wait', 'arrive', 'start', 'finish', 'block', 'leave', 'reject', 'exit', 'down', 'up')


class Unit:
    """One product moving through the line: its serial (1, 2, 3... as in the 3D line) and what
    stations note about it (data['reject'] is decided when a station takes it)."""

    __slots__ = ('serial', 'data')

    def __init__(self, serial):
        self.serial = int(serial)
        self.data = {}

    def __repr__(self):
        return f'Unit({self.serial})'


class RecorderError(ValueError):
    """A model tried to write an event that is not twinlog v1."""


class Recorder:
    def __init__(self, env, params, scenario='base', model_hash=None, source='simpy'):
        self.env = env
        self.params = params
        self.scenario = scenario
        self.model_hash = model_hash
        self.source = source
        self.events = []
        self.station_ids = {station['id'] for station in params.stations}
        self.belt_ids = {belt['id'] for belt in params.belts}
        self.released = 0
        self.exited = 0
        self.rejected = 0
        self.done = env.event()

    # ---- checks --------------------------------------------------------------------------------

    def _station(self, station):
        if station not in self.station_ids:
            raise RecorderError(f"unknown station '{station}'")
        return station

    def _unit(self, unit):
        serial = unit.serial if isinstance(unit, Unit) else unit
        if not isinstance(serial, int) or serial < 1:
            raise RecorderError(f'a unit is a serial number from 1, not {unit!r}')
        return serial

    def _belt(self, belt):
        if belt not in self.belt_ids:
            raise RecorderError(f"unknown belt '{belt}'")
        return belt

    def _add(self, kind, **fields):
        self.events.append({'t': round(self.env.now, 6), 'kind': kind, **fields})

    def _left(self):
        if self.params.shift:
            return
        if self.exited + self.rejected >= self.params.run_size and not self.done.triggered:
            self.done.succeed()

    # ---- events --------------------------------------------------------------------------------

    def release(self, unit, station):
        self.released += 1
        self._add('release', station=self._station(station), unit=self._unit(unit))

    def wait(self, station, reason):
        self._add('wait', station=self._station(station), reason=str(reason))

    def arrive(self, station, unit, source):
        if source != 'source':
            self._belt(source)
        self._add('arrive', station=self._station(station), unit=self._unit(unit), source=source)

    def start(self, station, unit, phase):
        if phase not in PHASES:
            raise RecorderError(f"unknown phase '{phase}'")
        self._add('start', station=self._station(station), unit=self._unit(unit), phase=phase)

    def finish(self, station, unit, phase):
        if phase not in PHASES:
            raise RecorderError(f"unknown phase '{phase}'")
        self._add('finish', station=self._station(station), unit=self._unit(unit), phase=phase)

    def block(self, station, unit, belt):
        self._add('block', station=self._station(station), unit=self._unit(unit), belt=self._belt(belt))

    def leave(self, station, unit, belt):
        self._add('leave', station=self._station(station), unit=self._unit(unit), belt=self._belt(belt))

    def reject(self, station, unit, reason='scrap'):
        self.rejected += 1
        self._add('reject', station=self._station(station), unit=self._unit(unit), reason=str(reason))
        self._left()

    def exit(self, station, unit):
        self.exited += 1
        self._add('exit', station=self._station(station), unit=self._unit(unit))
        self._left()

    def down(self, station, name, resource):
        self._add('down', station=self._station(station), name=str(name), resource=str(resource))

    def up(self, station, name, resource):
        self._add('up', station=self._station(station), name=str(name), resource=str(resource))

    # ---- the log -------------------------------------------------------------------------------

    def log(self, summary=None):
        """The whole twinlog v1 document."""
        params = self.params
        log = {
            'format': FORMAT,
            'formatVersion': FORMAT_VERSION,
            'line': params.line,
            'name': params.name,
            'source': self.source,
            'scenario': self.scenario,
            'seed': params.seed,
            'options': dict(params.options),
            'paramsHash': params.hash,
            'modelHash': self.model_hash,
            'runSize': params.run_size,
            'horizon': params.horizon,
            'stations': [_station_entry(s) for s in params.stations],
            'belts': [{'id': b['id'], 'from': b['from'], 'to': b['to'], 'capacity': b['capacity']} for b in params.belts],
            'events': self.events,
            'summary': summary,
        }
        if params.shift:
            log['shift'] = params.calendar.header()
        return log

    def events_hash(self):
        """A hash of the events alone: the same seed must give the same hash (validator)."""
        return sha256(canonical(self.events))


def _station_entry(station):
    """A station in the log's header: what the 3D player needs to find it and read its steps."""
    entry = {'id': station['id'], 'code': station.get('code'), 'name': station.get('name')}
    if station.get('label'):
        entry['label'] = station['label']
    if station.get('stateToPhase'):
        entry['stateToPhase'] = dict(station['stateToPhase'])
    return entry


def write_log(log, path):
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump(log, handle, indent=1, ensure_ascii=False)
        handle.write('\n')
