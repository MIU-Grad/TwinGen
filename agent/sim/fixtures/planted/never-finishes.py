"""Planted defect: the last station puts its cars on a belt nobody takes them from."""
from twinsim import Belt, Source, Station


def build(env, params, rec):
    drill, axle, check = params.stations
    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    to_check = Belt(env, rec, params.belt_between(axle['id'], check['id']))
    Station(env, rec, params, drill, inlet=Source(env, rec, params), outlet=to_axle)
    Station(env, rec, params, axle, inlet=to_axle, outlet=to_check)
    Station(env, rec, params, check, inlet=to_check, outlet=to_axle)
