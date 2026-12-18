"""Planted defect: a belt of its own that never fills up (its capacity is ignored)."""
from twinsim import Belt, Sink, Source, Station


class EndlessBelt(Belt):
    def room_at(self):
        return max(self.env.now, self.last_put + self.spacing)


def build(env, params, rec):
    drill, axle, check = params.stations
    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    to_check = EndlessBelt(env, rec, params.belt_between(axle['id'], check['id']))
    Station(env, rec, params, drill, inlet=Source(env, rec, params), outlet=to_axle)
    Station(env, rec, params, axle, inlet=to_axle, outlet=to_check)
    Station(env, rec, params, check, inlet=to_check, outlet=Sink(env, rec))
