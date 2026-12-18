import pytest

from conftest import line, station
from twinsim import Params, ParamsError


def test_loads_the_toy_car_params(toy_params):
    params = Params(toy_params, seed=7)
    assert [s['code'] for s in params.stations] == ['ST1', 'ST2', 'ST3']
    assert params.run_size == 20
    assert params.belt_between(params.stations[0]['id'], params.stations[1]['id'])['id'] == 'belt-1'
    assert params.options == {'variability': True, 'breakdowns': True, 'scrap': True}


def test_overrides_change_a_copy_and_the_hash():
    data = line([station('a'), station('b')])
    base = Params.from_data(data)
    changed = Params.from_data(data, overrides={'/belts/0/capacity': 1, '/stations/1/phases/work/typical': 2.0})
    assert changed.belts[0]['capacity'] == 1
    assert data['belts'][0]['capacity'] == 3  # the original is untouched
    assert changed.hash != base.hash
    with pytest.raises(ParamsError):
        Params.from_data(data, overrides={'/belts/0/nothing': 1})


def test_options_can_be_switched_off():
    params = Params.from_data(line([station('a')]), options={'variability': False})
    assert params.options['variability'] is False
    assert params.options['breakdowns'] is True


@pytest.mark.parametrize('change, message', [
    (lambda d: d.update(format='other'), 'format'),
    (lambda d: d['stations'].append(dict(d['stations'][0])), 'unique'),
    (lambda d: d['stations'][0]['phases']['work'].update(min=5), 'min <= typical'),
    (lambda d: d['stations'][0]['phases']['work'].update(distribution='normal'), 'distribution'),
    (lambda d: d['stations'][0]['phases']['work'].update(resource='x'), "no resource 'x'"),
    (lambda d: d['belts'][0].update(to='nowhere'), 'not in the line'),
    (lambda d: d.update(runSize=0), 'runSize'),
])
def test_rejects_params_a_model_cannot_run_on(change, message):
    data = line([station('a'), station('b')])
    change(data)
    with pytest.raises(ParamsError, match=message):
        Params(data)


def test_random_streams_are_fixed_by_seed_and_name():
    data = line([station('a')])
    one, two, other = Params(data, seed=1), Params(data, seed=1), Params(data, seed=2)
    assert one.rng('a/times').random() == two.rng('a/times').random()
    assert one.rng('a/times').random() != one.rng('a/scrap').random()
    assert one.rng('a/times').random() != other.rng('a/times').random()


def test_samples_stay_within_min_and_max():
    params = Params(line([station('a')]))
    rng = params.rng('x')
    triangular = {'resource': 'm', 'distribution': 'triangular', 'min': 2.0, 'typical': 2.5, 'max': 4.0}
    uniform = {'resource': 'm', 'distribution': 'uniform', 'min': 1.0, 'typical': 1.5, 'max': 2.0}
    draws = [params.sample(triangular, rng) for _ in range(500)]
    assert 2.0 <= min(draws) and max(draws) <= 4.0 and len(set(draws)) > 1
    assert all(1.0 <= params.sample(uniform, rng) <= 2.0 for _ in range(500))
    steady = Params.from_data(line([station('a')]), options={'variability': False})
    assert steady.sample(triangular, rng) == 2.5
