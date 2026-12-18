"""Runs a model: python -m twinsim.run <model.py> <params.json> [options]  (from sim/, or sim/run.py)

    --seed 7                 the random seed (default 7)
    --scenario base          the scenario's name, written into the log
    --set /pointer=value     changes params.json for this run (value is JSON; repeatable)
    --no-variability         every phase takes its typical time
    --no-breakdowns          nothing breaks down
    --no-scrap               nothing is scrapped
    --shift                  run one shift (params.json's operations) instead of runSize units,
                             and print the shift's KPIs (twinsim/kpis.py)
    --out log.json           where the twinlog goes (default: nowhere)
    --timeline file.json     with --shift: the shift minute by minute (twinsim/timeline.py), for
                             watching it in the 3D line
    --json                   prints the summary as JSON instead of a table

A model is a Python file with `build(env, params, rec)`: it creates the line's blocks and processes
on `env` (a simpy.Environment), reading every number from `params` (twinsim.Params) and writing
every event through `rec` (twinsim.Recorder). The run ends when every unit has left the line, or
at params.horizon; in shift mode at the shift's end.
"""
import argparse
import importlib.util
import json
import sys
from pathlib import Path

import simpy

from .params import Params, sha256
from .recorder import Recorder, write_log
from .kpis import kpis, kpi_table
from .summary import summarize


def load_model(path):
    path = Path(path)
    spec = importlib.util.spec_from_file_location(f'twinsim_model_{path.parent.name}'.replace('-', '_'), path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    if not callable(getattr(module, 'build', None)):
        raise SystemExit(f'{path}: a model must define build(env, params, rec)')
    return module, sha256(path.read_text(encoding='utf-8'))


def simulate(model_path, params, scenario='base'):
    """Runs the model on these params and returns the twinlog, with its summary."""
    module, model_hash = load_model(model_path)
    env = simpy.Environment()
    rec = Recorder(env, params, scenario=scenario, model_hash=model_hash)
    module.build(env, params, rec)
    if params.shift:
        env.run(until=params.calendar.end)
    else:
        env.run(until=env.any_of([rec.done, env.timeout(params.horizon)]))
    log = rec.log()
    log['summary'] = summarize(log)
    return log


def table(log):
    s = log['summary']
    names = {station['id']: f"{station.get('code') or ''} {station.get('name') or station['id']}".strip() for station in log['stations']}
    lines = [
        f"{log['name']} · scenario {log['scenario']} · seed {log['seed']} · {len(log['events'])} events",
        f"finished {s['finished']} · makespan {s['makespan']} s · {s['exited']} out, {s['rejected']} rejected, {s['inProcess']} in process",
        f"throughput {s['throughputPerHour']}/h over the run · steady {s['steadyPerHour']}/h (takt {s['taktSeconds']} s)",
        f"lead time mean {s['leadTime']['mean']} s (min {s['leadTime']['min']}, max {s['leadTime']['max']}) · WIP mean {s['wip']['mean']}, max {s['wip']['max']}",
        '',
        f"{'station':<28}{'units':>6}{'util':>7}{'busy s':>9}{'starved':>9}{'blocked':>9}{'down s':>8}{'fails':>6}",
    ]
    for station_id, st in s['stations'].items():
        lines.append(f"{names[station_id][:27]:<28}{st['units']:>6}{st['utilisation']:>7.2f}{st['busy']:>9.1f}{st['starved']:>9.1f}{st['blocked']:>9.1f}{st['down']:>8.1f}{st['breakdowns']:>6}")
    lines.append(f"bottleneck: {s['bottleneckKind']} {names.get(s['bottleneck'], s['bottleneck'])}")
    lines.append('belts: ' + ', '.join(f"{belt} at most {b['maxUnits']} units, full {b['fullSeconds']} s" for belt, b in s['belts'].items()))
    return '\n'.join(lines)


def parse_set(values):
    overrides = {}
    for value in values or []:
        pointer, _, text = value.partition('=')
        if not text:
            raise SystemExit(f"--set needs /pointer=value, got '{value}'")
        try:
            overrides[pointer] = json.loads(text)
        except json.JSONDecodeError:
            overrides[pointer] = text
    return overrides


def main(argv=None):
    parser = argparse.ArgumentParser(prog='twinsim.run', description='Run a twinsim model and print its KPIs.')
    parser.add_argument('model')
    parser.add_argument('params')
    parser.add_argument('--seed', type=int, default=7)
    parser.add_argument('--scenario', default='base')
    parser.add_argument('--set', action='append', dest='overrides')
    parser.add_argument('--no-variability', action='store_true')
    parser.add_argument('--no-breakdowns', action='store_true')
    parser.add_argument('--no-scrap', action='store_true')
    parser.add_argument('--shift', action='store_true')
    parser.add_argument('--out')
    parser.add_argument('--timeline')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)

    options = {}
    if args.no_variability:
        options['variability'] = False
    if args.no_breakdowns:
        options['breakdowns'] = False
    if args.no_scrap:
        options['scrap'] = False
    if args.shift:
        options['shift'] = True
    params = Params.load(args.params, seed=args.seed, overrides=parse_set(args.overrides), options=options)
    log = simulate(args.model, params, scenario=args.scenario)
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        write_log(log, args.out)
    if args.timeline:
        if not params.shift:
            raise SystemExit('--timeline needs --shift')
        from .timeline import shift_timeline
        Path(args.timeline).parent.mkdir(parents=True, exist_ok=True)
        Path(args.timeline).write_text(json.dumps(shift_timeline(log, params), separators=(',', ':')), encoding='utf-8')
    if params.shift:
        shift = kpis(log, params)
        print(json.dumps({'summary': log['summary'], 'kpis': shift}, indent=1) if args.json else kpi_table(log, shift))
    else:
        print(json.dumps(log['summary'], indent=1) if args.json else table(log))
    if args.out:
        print(f'log: {args.out}', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
