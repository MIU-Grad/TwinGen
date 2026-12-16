"""Shifts, the industrial KPIs and experiments (sim/KPIS.md): the toy-car line's nominal shift
worked out by hand, the shift rules, the statistics on known samples, and common random numbers."""
import pytest

from conftest import TOY
from twinsim import Params, ParamsError
from twinsim.experiment import _read_scenarios, default_scenarios, experiment
from twinsim.kpis import ideal_cycle, kpis
from twinsim.run import simulate
from twinsim.shift import Calendar, CalendarError
from twinsim.stats import describe, paired, scale

MODEL = TOY / 'model.py'
NOMINAL = {'variability': False, 'breakdowns': False, 'scrap': False}


def shift_run(data, seed=7, **options):
    params = Params.from_data(data, seed=seed, options={'shift': True, **options})
    log = simulate(MODEL, params)
    return log, kpis(log, params), params


# ---- the calendar ------------------------------------------------------------------------------

def test_the_calendar_splits_the_shift_into_working_windows():
    calendar = Calendar({'shift': {'lengthHours': 8, 'breaks': [{'name': 'Lunch', 'afterHours': 4, 'minutes': 30}]}, 'start': 'empty'})
    assert (calendar.start, calendar.end) == (0, 28800)
    assert calendar.windows() == [(0, 14400), (16200, 28800)]
    assert calendar.planned == 27000
    assert calendar.break_at(15000) == (14400, 16200, 'Lunch') and calendar.break_at(16200) is None


def test_a_running_start_puts_a_warm_up_before_the_measured_shift():
    calendar = Calendar({'shift': {'lengthHours': 8, 'breaks': []}, 'start': 'running', 'warmupHours': 1})
    assert (calendar.start, calendar.end, calendar.planned) == (3600, 32400, 28800)


@pytest.mark.parametrize('operations', [
    {'shift': {'lengthHours': 0}},
    {'shift': {'lengthHours': 8, 'breaks': [{'name': 'Late', 'afterHours': 7.9, 'minutes': 30}]}},
    {'shift': {'lengthHours': 8, 'breaks': [{'name': 'A', 'afterHours': 2, 'minutes': 60}, {'name': 'B', 'afterHours': 2.5, 'minutes': 10}]}},
    {'shift': {'lengthHours': 8}, 'start': 'midweek'},
])
def test_the_calendar_refuses_a_shift_that_cannot_run(operations):
    with pytest.raises(CalendarError):
        Calendar(operations)


def test_params_reports_a_bad_shift_as_a_params_error(toy_params):
    toy_params['operations']['shift']['lengthHours'] = -1
    with pytest.raises(ParamsError):
        Params.from_data(toy_params)


# ---- one nominal shift, by hand --------------------------------------------------------------

def test_the_nominal_shift_matches_the_hand_calculation(toy_params):
    log, k, _ = shift_run(toy_params, **NOMINAL)
    # 8 h with a 30-minute break after 4 h: 27 000 s planned; ST3 (15 s) could make 1 800.
    assert k['shift']['plannedSeconds'] == 27000
    assert k['oee']['bottleneck'] == 'toy-car-line-check' and k['oee']['idealCycle'] == 15
    # The first car reaches ST3 at 12 + 37 + 10 + 35.5 = 94.5 s. ST3 then starts a car every 15 s;
    # the one started at 14 389.5 s finishes in the break (car 954), ST3 starts again at 16 200 s
    # with a full belt, and 12 600 / 15 = 840 cars later the shift ends with the last one just
    # finishing at 28 800 s, not yet out: 954 + 839 = 1 793.
    assert k['output']['good'] == 1793 and k['output']['scrap'] == 0
    assert k['losses']['capacity'] == 1800
    assert k['losses']['starved'] == pytest.approx(94.5 / 15)  # the empty line filling up
    assert k['losses']['breakdowns'] == 0 and k['losses']['blocked'] == 0
    assert k['oee']['oee'] == pytest.approx(1793 * 15 / 27000, abs=1e-4)
    assert k['oee']['availability'] == 1 and k['oee']['quality'] == 1
    assert k['downtime']['seconds'] == 0 and k['money']['downtimeCost'] == 0
    assert k['money']['contribution'] == 1793 * toy_params['economics']['marginPerUnit']


def test_the_losses_add_up_to_the_good_output_and_oee_is_its_three_factors(toy_params):
    for seed in (3, 7, 11):
        _, k, _ = shift_run(toy_params, seed=seed)
        losses = k['losses']
        rest = losses['capacity'] - losses['breakdowns'] - losses['starved'] - losses['blocked'] - losses['speed'] - losses['afterBottleneck']
        assert rest == pytest.approx(losses['good'], abs=1e-3)
        oee = k['oee']
        assert oee['oee'] == pytest.approx(oee['availability'] * oee['performance'] * oee['quality'], abs=1e-3)
        assert sum(k['bottleneckShare'].values()) == pytest.approx(1, abs=0.01)


def test_no_station_starts_a_unit_in_the_break_and_nothing_happens_after_the_shift(toy_params):
    log, _, params = shift_run(toy_params, seed=5)
    begin, end, _ = params.calendar.breaks[0]
    intakes = [e for e in log['events'] if e['kind'] == 'start' and e['phase'] == 'intake']
    assert not [e for e in intakes if begin < e['t'] < end]
    assert any(e['t'] == end for e in intakes)  # work starts again the moment the break ends
    assert log['events'][-1]['t'] <= 28800
    assert log['shift'] == {'start': 0, 'end': 28800, 'plannedSeconds': 27000, 'breaks': [{'name': 'Break', 'start': 14400, 'end': 16200}]}


def test_the_supply_never_runs_out_in_a_shift(toy_params):
    log, _, _ = shift_run(toy_params)
    assert sum(1 for e in log['events'] if e['kind'] == 'release') > toy_params['runSize'] * 50


def test_breakdowns_and_scrap_show_up_where_params_has_them(toy_params):
    _, k, _ = shift_run(toy_params, seed=7)
    axle = k['stations']['toy-car-line-axle']
    assert axle['stops'] > 10 and set(axle['downtime']) == {'Jammed insertion'}
    assert k['stations']['toy-car-line-check']['scrap'] == k['output']['scrap'] > 0
    assert k['stations']['toy-car-line-drill']['scrap'] == 0


def test_ideal_cycle_divides_by_the_machines_capacity(toy_params):
    check = toy_params['stations'][2]
    assert ideal_cycle(check) == 15
    assert ideal_cycle({**check, 'resources': {'cell': {**check['resources']['cell'], 'capacity': 2}}}) == 7.5


# ---- statistics --------------------------------------------------------------------------------

def test_describe_gives_the_95_percent_interval_of_the_mean():
    stats = describe([1, 2, 3, 4, 5])
    # sd = 1.5811; t(4) = 2.776; half-width = 2.776 × 1.5811 / √5 = 1.9629
    assert stats['mean'] == 3 and stats['sd'] == pytest.approx(1.5811, abs=1e-4)
    assert (stats['low'], stats['high']) == (pytest.approx(1.0371, abs=1e-3), pytest.approx(4.9629, abs=1e-3))
    assert describe([4])['low'] == 4 and describe([])['mean'] is None


def test_paired_differences_and_scaling():
    assert paired([10, 20, 30], [11, 22, 33])['mean'] == 2
    week = scale(describe([1, 2, 3]), 10)
    assert week['mean'] == 20 and week['low'] < 20 < week['high']
    flipped = scale(describe([1, 2, 3]), -1)
    assert flipped['low'] < flipped['mean'] < flipped['high'] and flipped['sd'] > 0


# ---- experiments ---------------------------------------------------------------------------------

def test_a_scenario_that_changes_nothing_differs_by_exactly_zero(toy_params):
    same = {'id': 'same', 'name': 'Same', 'set': {'/stations/0/scrapRate': 0}}
    results = experiment(MODEL, toy_params, scenarios=[same], runs=3, reference=False, workers=1)
    vs = results['scenarios'][1]['vsBase']
    assert vs['output'] == {'n': 3, 'mean': 0, 'sd': 0, 'low': 0, 'high': 0, 'min': 0, 'max': 0}
    assert results['seeds'] == [1, 2, 3]


def test_an_experiment_prices_an_investment_and_the_breakdowns(toy_params):
    scenarios = default_scenarios(toy_params, ['all'])
    assert [s['id'] for s in scenarios] == ['second-st3']
    results = experiment(MODEL, toy_params, scenarios=scenarios, runs=4, workers=1)
    assert results['format'] == 'twinsim-results' and results['bottleneck'] == 'toy-car-line-check'
    assert results['shift']['start'] == 0 and results['shift']['startState'] == 'empty'
    assert [s['id'] for s in results['scenarios']] == ['base', 'second-st3', 'no-breakdowns']
    second = results['scenarios'][1]
    assert second['vsBase']['output']['low'] > 300  # a second ST3: ST1 (12 s) is the limit then
    gain = second['vsBase']['contribution']['mean']
    assert second['payback']['shifts'] == pytest.approx(20000 / gain, abs=0.1)
    cost = results['breakdownCost']
    assert cost['unitsPerShift']['mean'] >= 0
    assert cost['moneyPerWeek'] == pytest.approx(cost['moneyPerShift'] * 10, abs=0.1)
    base = results['scenarios'][0]
    assert base['stations']['toy-car-line-axle']['observed']['mttr'] == pytest.approx(30, rel=0.5)


def test_an_unknown_investment_is_refused(toy_params):
    with pytest.raises(ParamsError):
        default_scenarios(toy_params, ['gold-plated-belt'])


def test_a_scenarios_file_brings_its_own_kind_and_price(tmp_path):
    """The Analyst's plan reaches the runner as a file (experiment.py --scenarios); a price means a payback."""
    file = tmp_path / 'scenarios.json'
    file.write_text('[{"id": "second-st3", "name": "Second ST3", "kind": "investment", "set": {"/stations/2/resources/cell/capacity": 2}, "price": 20000},'
                    ' {"id": "faster_st2", "set": {"/stations/1/breakdowns/0/mttr": 15}}]')
    assert _read_scenarios(str(file)) == [
        {'id': 'second-st3', 'name': 'Second ST3', 'kind': 'investment', 'set': {'/stations/2/resources/cell/capacity': 2}, 'price': 20000},
        {'id': 'faster_st2', 'name': 'faster_st2', 'kind': 'custom', 'set': {'/stations/1/breakdowns/0/mttr': 15}},
    ]
    for bad in ('[{"id": "base", "set": {}}]', '[{"id": "two words", "set": {}}]', '{"id": "x"}', '[{"id": "x", "set": [1]}]'):
        file.write_text(bad)
        with pytest.raises(SystemExit):
            _read_scenarios(str(file))
