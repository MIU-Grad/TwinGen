"""Bluetooth speaker assembly line: ST1 places driver and battery, ST2 fits the end cap and
drives 4 screws, ST3 runs the sound test and sorts good speakers from rejects. Belts join the
stations; a full belt holds the station before it. Every number comes from params.json."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    placing, screwing, testing = params.stations  # in line order: ST1, ST2, ST3

    supply = Source(env, rec, params)
    finished = Sink(env, rec)

    to_screwing = Belt(env, rec, params.belt_between(placing['id'], screwing['id']))
    to_testing = Belt(env, rec, params.belt_between(screwing['id'], testing['id']))

    Station(env, rec, params, placing, inlet=supply, outlet=to_screwing)
    Station(env, rec, params, screwing, inlet=to_screwing, outlet=to_testing)
    Station(env, rec, params, testing, inlet=to_testing, outlet=finished)
