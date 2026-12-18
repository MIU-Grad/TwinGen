"""The static lint: what stops a model before it runs, and what only warns."""
from conftest import TOY
from twinsim.lint import lint


def checks(source, severity='error'):
    return sorted({p['check'] for p in lint(source) if p['severity'] == severity})


def test_the_reference_model_is_clean():
    assert lint((TOY / 'model.py').read_text(encoding='utf-8')) == []


def test_only_simpy_twinsim_and_math_may_be_imported():
    assert checks('import random\ndef build(env, params, rec): pass') == ['imports']
    assert checks('from os import path\ndef build(env, params, rec): pass') == ['imports']
    assert checks('from . import x\ndef build(env, params, rec): pass') == ['imports']
    assert checks('import math, simpy\nfrom twinsim.blocks import Station\ndef build(env, params, rec): pass') == []


def test_file_code_and_escape_hatches_are_refused():
    assert checks('def build(env, params, rec):\n    open("x")') == ['builtins']
    assert checks('def build(env, params, rec):\n    eval("1")') == ['builtins']
    assert checks('def build(env, params, rec):\n    getattr(params, "data")') == ['builtins']
    assert checks('def build(env, params, rec):\n    params.__class__.__subclasses__()') == ['dunder']


def test_a_model_needs_build_with_three_arguments():
    assert checks('x = 1') == ['build']
    assert checks('def build(env):\n    pass') == ['build']
    assert checks('def build(env, params, rec):\n    pass') == []


def test_typed_in_times_and_capacities_stop_the_run():
    assert checks('def build(env, params, rec):\n    yield env.timeout(12)') == ['numbers']
    assert checks('def build(env, params, rec):\n    yield env.timeout(2 * params.run_size)') == ['numbers']
    assert checks('import simpy\ndef build(env, params, rec):\n    simpy.Resource(env, capacity=3)') == ['numbers']
    assert checks('import simpy\ndef build(env, params, rec):\n    simpy.Store(env, 4)') == ['numbers']
    assert checks('import simpy\ndef build(env, params, rec):\n    simpy.Container(env, init=0)') == []
    assert checks('def build(env, params, rec):\n    yield env.timeout(0)') == []


def test_other_numbers_only_warn_and_indexes_are_fine():
    source = 'def build(env, params, rec):\n    first = params.stations[2]\n    half = params.run_size / 2\n    yes = 1\n'
    assert checks(source) == []
    warnings = [p for p in lint(source) if p['severity'] == 'warning']
    assert [(p['check'], p['line']) for p in warnings] == [('numbers', 3)]


def test_a_syntax_error_is_one_problem():
    problems = lint('def build(env, params, rec)\n    pass')
    assert [p['check'] for p in problems] == ['syntax']
