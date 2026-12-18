"""Wooden toy car line (src/station/generated/toy-car-line-sonnet): the reference SimPy model.

Hand-written by the team (not by the Sim modeller), so it is known to be right. It is
- the worked example the Sim modeller's handbook shows,
- the answer Mock mode replays,
- the fixture the twinsim tests, the validator and the 3D log player are tested on.

The line: ST1 drills two axle holes, ST2 pushes in the axles with wheels, ST3 checks the wheels
and pushes cars with a missing wheel into a bin (scrapRate). Belts join them; a full belt holds
the station before it. Every number comes from params.json (agent/sim/params.mjs builds it from
the line's line.json and its stations' approved specs).
"""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    drill, axle, check = params.stations  # in line order: ST1, ST2, ST3

    # The supply of plain car bodies, and the end of the line.
    supply = Source(env, rec, params)
    finished = Sink(env, rec)

    # The belts between the stations: capacity, travel time and spacing from params.
    to_axle = Belt(env, rec, params.belt_between(drill['id'], axle['id']))
    to_check = Belt(env, rec, params.belt_between(axle['id'], check['id']))

    # Each station runs its intake, work and output phases on its machine, breaks down by its
    # MTBF / MTTR, and (ST3) scraps a share of the cars into its bin.
    Station(env, rec, params, drill, inlet=supply, outlet=to_axle)
    Station(env, rec, params, axle, inlet=to_axle, outlet=to_check)
    Station(env, rec, params, check, inlet=to_check, outlet=finished)
