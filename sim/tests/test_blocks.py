"""The blocks behave like the 3D line: timing, belts, back-pressure, breakdowns, scrap."""
import pytest
import simpy

from conftest import line, station
from twinsim import Params, Recorder, RecorderError
from twinsim.run import simulate


def run(flow_model, data, seed=7, **options):
    return simulate(flow_model, Params.from_data(data, seed=seed, options=options or None))


def times(log, kind, **match):
    return [e['t'] for e in log['events'] if e['kind'] == kind and all(e.get(k) == v for k, v in match.items())]


def test_a_single_station_makes_one_unit_per_cycle(flow_model):
    log = run(flow_model, line([station('a', 1, 2, 1)], run_size=4))
    assert times(log, 'exit') == [4.0, 8.0, 12.0, 16.0]
    assert log['summary']['finished'] and log['summary']['makespan'] == 16.0
    assert [e['kind'] for e in log['events'][:3]] == ['release', 'arrive', 'start']


def test_box_change_is_scheduled_even_without_failures(flow_model):
    pack = station('pack', breakdowns=[{'name': 'Box change', 'resource': 'm', 'mtbf': 40, 'mttr': 10}])
    pack['stateToPhase'] = {'BOX_CHANGE': 'output'}
    data = line([pack], run_size=11)
    for failures in (False, True):
        log = run(flow_model, data, breakdowns=failures)
        assert times(log, 'exit')[-2:] == [40, 54]
        assert not times(log, 'down')


def test_repair_cannot_start_intake_during_break(flow_model):
    from twinsim import Source, Sink, Station
    data = line([station('a', breakdowns=[{'name': 'Jam', 'resource': 'm', 'mtbf': 100, 'mttr': 5}])])
    data['operations'] = {'shift': {'lengthHours': 1, 'breaks': [
        {'afterHours': 1 / 3600, 'minutes': 1, 'name': 'Pause'}]}}
    params = Params.from_data(data, options={'shift': True})
    env = simpy.Environment()
    rec = Recorder(env, params)
    machine = Station(env, rec, params, params.stations[0], Source(env, rec, params), Sink(env, rec))
    machine.breakdowns[0].next = 0
    params.expovariate = lambda mean, rng: mean
    env.run(until=62)
    assert times({'events': rec.events}, 'start', phase='intake') == [61]


def test_belt_travel_and_the_slowest_station_set_the_pace(flow_model):
    # a: 4 s, belt 4 s, b: 6 s -> first exit at 4 + 4 + 6, then one every 6 s.
    log = run(flow_model, line([station('a', 1, 2, 1), station('b', 1, 4, 1)], run_size=3))
    assert times(log, 'exit') == [14.0, 20.0, 26.0]
    assert log['summary']['bottleneck'] == 'b'
    assert log['summary']['stations']['b']['starved'] == 8.0  # waits for the first unit only


def test_a_full_belt_blocks_the_station_before_it(flow_model):
    data = line([station('a', 0.5, 0.5, 0.5), station('b', 1, 8, 1)], run_size=4)
    data['belts'][0]['capacity'] = 1
    log = run(flow_model, data)
    assert times(log, 'block', station='a')
    assert log['summary']['stations']['a']['blocked'] > 0
    assert log['summary']['belts']['belt-1']['maxUnits'] == 1


def test_units_go_on_a_belt_no_closer_than_its_spacing(flow_model):
    data = line([station('a', 0.1, 0.1, 0.1), station('b', 0.1, 0.1, 0.1)], run_size=5)
    data['belts'][0]['spacingSeconds'] = 2.0
    log = run(flow_model, data)
    puts = times(log, 'leave', station='a')
    assert all(b - a >= 2.0 - 1e-9 for a, b in zip(puts, puts[1:]))


def test_breakdowns_stop_the_station_and_are_repaired(flow_model):
    broken = station('a', 1, 2, 1, breakdowns=[{'resource': 'm', 'name': 'Jam', 'mtbf': 5, 'mttr': 3}])
    log = run(flow_model, line([broken], run_size=10))
    downs, ups = times(log, 'down'), times(log, 'up')
    assert downs and len(downs) == len(ups)
    assert all(d < u for d, u in zip(downs, ups))
    assert log['summary']['stations']['a']['down'] > 0
    calm = run(flow_model, line([broken], run_size=10), breakdowns=False)
    assert not times(calm, 'down') and calm['summary']['makespan'] == 40.0


def test_scrap_leaves_the_line_at_the_station(flow_model):
    log = run(flow_model, line([station('a'), station('b', scrap=1.0)], run_size=3))
    summary = log['summary']
    assert summary['rejected'] == 3 and summary['exited'] == 0 and summary['finished']
    assert {e['station'] for e in log['events'] if e['kind'] == 'reject'} == {'b'}
    kept = run(flow_model, line([station('a'), station('b', scrap=1.0)], run_size=3), scrap=False)
    assert kept['summary']['exited'] == 3


def test_a_station_with_capacity_two_works_on_two_units_at_once(flow_model):
    log = run(flow_model, line([station('a', 1, 2, 1, capacity=2)], run_size=4))
    assert times(log, 'exit') == [4.0, 4.0, 8.0, 8.0]


def test_the_recorder_refuses_events_that_are_not_twinlog():
    data = line([station('a')])
    env = simpy.Environment()
    rec = Recorder(env, Params(data))
    with pytest.raises(RecorderError):
        rec.start('nowhere', 1, 'work')
    with pytest.raises(RecorderError):
        rec.start('a', 1, 'polish')
    with pytest.raises(RecorderError):
        rec.leave('a', 1, 'belt-9')
    with pytest.raises(RecorderError):
        rec.arrive('a', 0, 'source')


def test_the_run_ends_at_the_horizon_when_units_never_leave(tmp_path):
    model = tmp_path / 'model.py'
    model.write_text('from twinsim import Source\n\ndef build(env, params, rec):\n    Source(env, rec, params)\n', encoding='utf-8')
    log = simulate(model, Params(line([station('a')], horizon=50)))
    assert log['summary']['finished'] is False
