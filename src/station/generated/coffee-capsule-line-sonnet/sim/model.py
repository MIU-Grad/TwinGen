"""Coffee capsule line: ST1 fills capsules, ST2 places and seals the foil lid, ST3 inspects by
camera, packs good capsules in boxes and rejects defective ones. Belts join the stations; a full
belt holds the station before it. Every number comes from params.json."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    fill, seal, inspect = params.stations  # in line order: ST1, ST2, ST3

    supply = Source(env, rec, params)
    finished = Sink(env, rec)

    to_seal = Belt(env, rec, params.belt_between(fill['id'], seal['id']))
    to_inspect = Belt(env, rec, params.belt_between(seal['id'], inspect['id']))

    Station(env, rec, params, fill, inlet=supply, outlet=to_seal)
    Station(env, rec, params, seal, inlet=to_seal, outlet=to_inspect)
    Station(env, rec, params, inspect, inlet=to_inspect, outlet=finished)
