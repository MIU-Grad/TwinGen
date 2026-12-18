"""Planted defect: every phase at half its time (faster than the 3D line can move)."""
from twinsim import Belt, Sink, Source, Station


def halved(station):
    phases = {name: {**phase, 'min': phase['min'] / len('ab'), 'typical': phase['typical'] / len('ab'), 'max': phase['max'] / len('ab')}
              for name, phase in station['phases'].items()}
    return {**station, 'phases': phases}


def build(env, params, rec):
    drill, axle, check = (halved(station) for station in params.stations)
    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    to_check = Belt(env, rec, params.belt_between(axle['id'], check['id']))
    Station(env, rec, params, drill, inlet=Source(env, rec, params), outlet=to_axle)
    Station(env, rec, params, axle, inlet=to_axle, outlet=to_check)
    Station(env, rec, params, check, inlet=to_check, outlet=Sink(env, rec))
