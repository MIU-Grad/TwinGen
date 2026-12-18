"""Planted defect: ST2 is left out; ST3 takes the cars straight off ST1's belt."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    drill, axle, check = params.stations
    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    Station(env, rec, params, drill, inlet=Source(env, rec, params), outlet=to_axle)
    Station(env, rec, params, check, inlet=to_axle, outlet=Sink(env, rec))
