"""The reference model of the wooden toy car line: the numbers worked out by hand, and the rules
every model must keep (the validator, batch 3, checks the same rules on agent-written models)."""
from collections import defaultdict

from conftest import TOY
from twinsim import Params
from twinsim.params import canonical
from twinsim.run import simulate

MODEL = TOY / 'model.py'


def run(seed=7, **options):
    return simulate(MODEL, Params.load(TOY / 'params.json', seed=seed, options=options or None))


def test_without_randomness_the_run_matches_the_hand_calculation():
    log = run(variability=False, breakdowns=False, scrap=False)
    s = log['summary']
    # First car: ST1 12 s + belt 37 s + ST2 10 s + belt 35.5 s + ST3 15 s = 109.5 s.
    # ST3 (15 s) is the slowest, so the other 19 follow every 15 s: 109.5 + 19 * 15 = 394.5 s.
    assert s['finished'] and s['exited'] == 20 and s['rejected'] == 0
    assert s['makespan'] == 394.5
    assert s['leadTime']['min'] == 109.5
    assert s['taktSeconds'] == 15.0 and s['steadyPerHour'] == 240.0
    assert s['bottleneck'] == 'toy-car-line-check'
    assert s['stations']['toy-car-line-axle']['starved'] == 87.0  # 49 s to the first car, then 2 s a car


def test_the_same_seed_gives_the_same_log_and_another_seed_another():
    one, two, other = run(seed=7), run(seed=7), run(seed=8)
    assert canonical(one['events']) == canonical(two['events'])
    assert canonical(one['events']) != canonical(other['events'])


def test_every_car_is_accounted_for():
    for seed in range(1, 6):
        s = run(seed=seed)['summary']
        assert s['finished']
        assert s['released'] == s['exited'] + s['rejected'] + s['inProcess'] == 20


def test_cars_visit_the_stations_in_line_order_and_phases_keep_their_times():
    params = Params.load(TOY / 'params.json', seed=3)
    log = run(seed=3)
    order = [st['id'] for st in params.stations]
    visits = defaultdict(list)
    started = {}
    for e in log['events']:
        if e['kind'] == 'arrive':
            visits[e['unit']].append(e['station'])
        elif e['kind'] == 'start':
            started[(e['station'], e['unit'], e['phase'])] = e['t']
        elif e['kind'] == 'finish':
            took = e['t'] - started.pop((e['station'], e['unit'], e['phase']))
            phase = params.station(e['station'])['phases'][e['phase']]
            assert phase['min'] - 1e-6 <= took <= phase['max'] + 1e-6
    for stations in visits.values():
        assert stations == order[:len(stations)]


def test_no_belt_holds_more_than_its_capacity():
    params = Params.load(TOY / 'params.json')
    for seed in range(1, 4):
        log = run(seed=seed)
        for belt in params.belts:
            assert log['summary']['belts'][belt['id']]['maxUnits'] <= belt['capacity']


def test_the_log_is_twinlog_v1():
    log = run()
    assert (log['format'], log['formatVersion'], log['source']) == ('twinlog', 1, 'simpy')
    assert [st['code'] for st in log['stations']] == ['ST1', 'ST2', 'ST3']
    assert all(a['t'] <= b['t'] for a, b in zip(log['events'], log['events'][1:]))
    assert log['modelHash'] and log['paramsHash']
