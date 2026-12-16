import json
from pathlib import Path

import pytest

SIM = Path(__file__).resolve().parents[1]
TOY = SIM / 'models' / 'toy-car-line-sonnet'


def phase(typical, resource='m', distribution='fixed', low=None, high=None):
    return {
        'resource': resource,
        'distribution': distribution,
        'min': typical if low is None else low,
        'typical': typical,
        'max': typical if high is None else high,
    }


def station(station_id, intake=1.0, work=2.0, output=1.0, capacity=1, breakdowns=None, scrap=0.0):
    return {
        'id': station_id,
        'code': station_id.upper(),
        'name': station_id,
        'label': station_id.upper(),
        'resources': {'m': {'capacity': capacity, 'equipment': ['M']}},
        'phases': {'intake': phase(intake), 'work': phase(work), 'output': phase(output)},
        'breakdowns': breakdowns or [],
        'scrapRate': scrap,
    }


def line(stations, belts=None, run_size=5, horizon=10000):
    """A small twinsim-params v1 document for the block tests."""
    belts = belts if belts is not None else [
        {'id': f'belt-{i + 1}', 'from': a['id'], 'to': b['id'], 'length': 1.0, 'capacity': 3,
         'travelSeconds': 4.0, 'spacingSeconds': 0.5, 'waiting': f"Waiting for {a['label']}"}
        for i, (a, b) in enumerate(zip(stations, stations[1:]))
    ]
    return {
        'format': 'twinsim-params', 'formatVersion': 1, 'line': 'test-line', 'name': 'Test line',
        'runSize': run_size, 'horizon': horizon,
        'options': {'variability': True, 'breakdowns': True, 'scrap': True},
        'stations': stations, 'belts': belts,
    }


FLOW_MODEL = '''
from twinsim import Belt, Sink, Source, Station

def build(env, params, rec):
    stations = params.stations
    inlet = Source(env, rec, params)
    for index, spec in enumerate(stations):
        last = index == len(stations) - 1
        outlet = Sink(env, rec) if last else Belt(env, rec, params.belt_between(spec['id'], stations[index + 1]['id']))
        Station(env, rec, params, spec, inlet=inlet, outlet=outlet)
        inlet = outlet
'''


@pytest.fixture
def flow_model(tmp_path):
    """A generic flow-line model file: every station in order, belts between them."""
    path = tmp_path / 'model.py'
    path.write_text(FLOW_MODEL, encoding='utf-8')
    return path


@pytest.fixture
def toy_params():
    return json.loads((TOY / 'params.json').read_text(encoding='utf-8'))
