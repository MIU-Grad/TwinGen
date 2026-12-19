"""Planted defect: a station of its own that keeps starting units during the shift's breaks."""
from twinsim import Belt, Sink, Source, Station


class NoBreaks(Station):
    """Takes and starts the next unit whenever its machine is free, break or not."""

    def run(self):
        # Station.serve also checks the calendar after repairs. This fixture
        # deliberately ignores breaks at both intake and the start of work.
        self.calendar = None
        while True:
            request = self.machine.request()
            yield request
            if not self.inlet.can_take():
                self.rec.wait(self.id, self.inlet.waiting)
            unit = yield from self.inlet.take(self.id)
            self.env.process(self.serve(unit, request))


def build(env, params, rec):
    drill, axle, check = params.stations
    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    to_check = Belt(env, rec, params.belt_between(axle['id'], check['id']))
    Station(env, rec, params, drill, inlet=Source(env, rec, params), outlet=to_axle)
    Station(env, rec, params, axle, inlet=to_axle, outlet=to_check)
    NoBreaks(env, rec, params, check, inlet=to_check, outlet=Sink(env, rec))
