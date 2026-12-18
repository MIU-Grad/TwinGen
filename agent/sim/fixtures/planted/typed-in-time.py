"""Planted defect: a time typed into the code instead of read from params."""
from twinsim import Belt, Sink, Source, Station


class FixedTimeStation(Station):
    def serve(self, unit, request):
        rec, env = self.rec, self.env
        rec.arrive(self.id, unit, self.inlet.id)
        rec.start(self.id, unit, 'work')
        yield env.timeout(5.2)
        rec.finish(self.id, unit, 'work')
        yield from self.outlet.put(self.id, unit)
        self.machine.release(request)


def build(env, params, rec):
    drill, axle, check = params.stations
    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    to_check = Belt(env, rec, params.belt_between(axle['id'], check['id']))
    FixedTimeStation(env, rec, params, drill, inlet=Source(env, rec, params), outlet=to_axle)
    Station(env, rec, params, axle, inlet=to_axle, outlet=to_check)
    Station(env, rec, params, check, inlet=to_check, outlet=Sink(env, rec))
