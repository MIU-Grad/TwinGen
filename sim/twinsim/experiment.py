"""Experiments: scenarios × replications of one shift, and their statistics (sim/KPIS.md).

    python -m twinsim.experiment <model.py> <params.json> [options]   (or python sim/experiment.py)

    --runs 30                shifts per scenario (replications)
    --first-seed 1           seeds first-seed .. first-seed + runs − 1, the same for every scenario
    --compare <id>           also run an investment from params.json's economics (repeatable; 'all')
    --scenario 'name={"/pointer": value, ...}'   also run a scenario of your own (repeatable)
    --scenarios file.json    also run these scenarios: [{"id", "name", "set": {"/pointer": value}, "kind", "price"}]
                             (what the agent server and the Analyst use)
    --set /pointer=value     changes params.json for every scenario (value is JSON; repeatable)
    --no-reference           skip the run without breakdowns (no breakdown cost then)
    --workers N              processes running shifts at once (default: the machine's cores)
    --out results.json       where the results go (twinsim-results v1, sim/FORMAT.md)
    --json                   prints the results as JSON instead of a table

Every scenario runs on the same seeds (common random numbers: each block draws from its own
named stream, params.rng), so the difference between two scenarios is the change, not the luck
of the draw; differences are paired run by run. Besides the base case and the chosen scenarios,
a reference run without breakdowns gives what breakdowns cost.

    experiment(model_path, data, scenarios=[...], runs=30, first_seed=1) -> results (a dict)
"""
import argparse
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .kpis import kpis as shift_kpis
from .params import Params, ParamsError
from .run import load_model, parse_set, simulate
from .stats import describe, paired, scale

FORMAT = 'twinsim-results'
FORMAT_VERSION = 1

LINE_METRICS = {
    'output': lambda k: k['output']['good'],
    'scrap': lambda k: k['output']['scrap'],
    'attainment': lambda k: k['output']['attainment'],
    'hit': lambda k: None if k['output']['hit'] is None else (1.0 if k['output']['hit'] else 0.0),
    'throughputPerHour': lambda k: k['throughputPerHour'],
    'oee': lambda k: k['oee']['oee'],
    'availability': lambda k: k['oee']['availability'],
    'performance': lambda k: k['oee']['performance'],
    'quality': lambda k: k['oee']['quality'],
    'contribution': lambda k: k['money']['contribution'],
    'downtimeCost': lambda k: k['money']['downtimeCost'],
    'downtimeMinutes': lambda k: k['downtime']['seconds'] / 60,
    'stops': lambda k: k['downtime']['stops'],
    'wipMean': lambda k: k['wip']['mean'],
    'leadTimeMean': lambda k: k['leadTime']['mean'],
    'leadTimeP95': lambda k: k['leadTime']['p95'],
    'lossBreakdowns': lambda k: k['losses']['breakdowns'],
    'lossStarved': lambda k: k['losses']['starved'],
    'lossBlocked': lambda k: k['losses']['blocked'],
    'lossSpeed': lambda k: k['losses']['speed'],
    'lossAfterBottleneck': lambda k: k['losses']['afterBottleneck'],
}
STATION_METRICS = {
    'units': lambda st, planned, share: st['units'],
    'oee': lambda st, planned, share: st['oee'],
    'availability': lambda st, planned, share: st['availability'],
    'utilisation': lambda st, planned, share: st['utilisation'],
    'starvedShare': lambda st, planned, share: st['starved'] / planned,
    'blockedShare': lambda st, planned, share: st['blocked'] / planned,
    'downMinutes': lambda st, planned, share: st['down'] / 60,
    'stops': lambda st, planned, share: st['stops'],
    'bottleneckShare': lambda st, planned, share: share,
}
COMPARED = ('output', 'oee', 'throughputPerHour', 'contribution', 'downtimeMinutes', 'leadTimeMean')

def _one(job):
    """One shift of one scenario (runs in a worker process): its KPIs, nothing else."""
    model_path, data, seed, overrides, options, scenario = job
    params = Params.from_data(data, seed=seed, overrides=overrides, options={**options, 'shift': True})
    log = simulate(model_path, params, scenario=scenario)
    k = shift_kpis(log, params)
    busy = {s: st['busy'] for s, st in k['stations'].items()}
    return {'seed': seed, 'kpis': k, 'busy': busy}


def default_scenarios(data, compare=()):
    """The investments named in `compare` ('all' for every one), as scenarios."""
    investments = (data.get('economics') or {}).get('investments') or []
    known = {item['id']: item for item in investments}
    chosen = list(known) if 'all' in compare else list(compare)
    scenarios = []
    for name in chosen:
        if name not in known:
            raise ParamsError(f"no investment '{name}' in params.json's economics (there are: {', '.join(known) or 'none'})")
        item = known[name]
        scenarios.append({'id': item['id'], 'name': item.get('name', item['id']), 'kind': 'investment', 'set': item.get('set', {}), 'price': item.get('price')})
    return scenarios


def _has_breakdowns(data):
    return any(station.get('breakdowns') for station in data['stations'])


def _summarise(runs, planned):
    """Statistics of one scenario's runs."""
    out = {'kpis': {name: describe([get(r['kpis']) for r in runs]) for name, get in LINE_METRICS.items()}}
    stations = {}
    for s in runs[0]['kpis']['stations']:
        entry = {name: describe([get(r['kpis']['stations'][s], planned, r['kpis']['bottleneckShare'][s]) for r in runs]) for name, get in STATION_METRICS.items()}
        stops = sum(r['kpis']['stations'][s]['stops'] for r in runs)
        down = sum(r['kpis']['stations'][s]['down'] for r in runs)
        busy = sum(r['busy'][s] for r in runs)
        # Observed over every run: working seconds between failures, and seconds to repair.
        entry['observed'] = {'stops': stops, 'mtbf': round(busy / stops, 2) if stops else None, 'mttr': round(down / stops, 2) if stops else None}
        stations[s] = entry
    out['stations'] = stations
    causes = {}
    for r in runs:
        for s, st in r['kpis']['stations'].items():
            for name, item in st['downtime'].items():
                causes.setdefault((s, name), []).append(item)
    out['downtime'] = sorted(
        ({'station': s, 'cause': name,
          'minutes': describe([item['seconds'] / 60 for item in items] + [0.0] * (len(runs) - len(items))),
          'stops': describe([item['stops'] for item in items] + [0] * (len(runs) - len(items)))}
         for (s, name), items in causes.items()),
        key=lambda row: -(row['minutes']['mean'] or 0))
    out['perRun'] = [{'seed': r['seed'], 'output': r['kpis']['output']['good'], 'oee': r['kpis']['oee']['oee'], 'contribution': r['kpis']['money']['contribution']} for r in runs]
    return out


def experiment(model_path, data, scenarios=(), runs=30, first_seed=1, overrides=None, reference=True, workers=None):
    """Runs the base case, each scenario and (if anything breaks down) a run without breakdowns,
    `runs` shifts each on the same seeds, and returns twinsim-results v1."""
    base_params = Params.from_data(data, seed=first_seed, overrides=overrides, options={'shift': True})
    data = base_params.data  # the global overrides applied once
    seeds = list(range(first_seed, first_seed + runs))
    plan = [{'id': 'base', 'name': 'Base case', 'kind': 'base', 'set': {}}] + [dict(s, kind=s.get('kind', 'custom')) for s in scenarios]
    if reference and _has_breakdowns(data) and base_params.options['breakdowns']:
        plan.append({'id': 'no-breakdowns', 'name': 'No breakdowns (reference)', 'kind': 'reference', 'set': {}, 'options': {'breakdowns': False}})
    for scenario in plan:  # a bad pointer fails here, before any run
        Params.from_data(data, overrides=scenario.get('set'), options=scenario.get('options'))

    jobs = [(str(model_path), data, seed, scenario.get('set') or {}, scenario.get('options') or {}, scenario['id']) for scenario in plan for seed in seeds]
    workers = max(1, min(workers or os.cpu_count() or 1, len(jobs)))
    if workers == 1:
        done = [_one(job) for job in jobs]
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            done = list(pool.map(_one, jobs, chunksize=max(1, len(jobs) // (workers * 4))))
    by_scenario = {scenario['id']: done[i * runs:(i + 1) * runs] for i, scenario in enumerate(plan)}

    planned = base_params.calendar.planned
    economics = base_params.economics
    per_week = base_params.operations['shiftsPerWeek']
    base_runs = by_scenario['base']
    results = []
    for scenario in plan:
        own = by_scenario[scenario['id']]
        entry = {key: scenario.get(key) for key in ('id', 'name', 'kind', 'set', 'options', 'price') if scenario.get(key) is not None}
        entry.update(_summarise(own, planned))
        if scenario['id'] != 'base':
            entry['vsBase'] = {name: paired([LINE_METRICS[name](r['kpis']) for r in base_runs], [LINE_METRICS[name](r['kpis']) for r in own]) for name in COMPARED}
        if scenario.get('kind') == 'investment' and scenario.get('price'):
            gain = entry['vsBase']['contribution']['mean']
            entry['payback'] = {'shifts': round(scenario['price'] / gain, 1), 'weeks': round(scenario['price'] / gain / per_week, 1)} if gain and gain > 0 else None
        results.append(entry)

    breakdown_cost = None
    if 'no-breakdowns' in by_scenario:
        lost = paired([r['kpis']['output']['good'] for r in by_scenario['no-breakdowns']], [r['kpis']['output']['good'] for r in base_runs])
        lost = scale(lost, -1)  # units the base case makes fewer than the line without breakdowns
        lost_money = scale(lost, economics['marginPerUnit'])
        direct = describe([r['kpis']['money']['downtimeCost'] for r in base_runs])
        per_shift = (lost_money['mean'] or 0) + (direct['mean'] or 0)
        breakdown_cost = {
            'unitsPerShift': lost,
            'lostContributionPerShift': lost_money,
            'downtimeCostPerShift': direct,
            'moneyPerShift': round(per_shift, 2),
            'moneyPerWeek': round(per_shift * per_week, 2),
            'unitsPerWeek': scale(lost, per_week),
        }

    base = results[0]
    return {
        'format': FORMAT,
        'formatVersion': FORMAT_VERSION,
        'line': base_params.line,
        'name': base_params.name,
        'modelHash': load_model(model_path)[1],
        'paramsHash': base_params.hash,
        'runs': runs,
        'seeds': seeds,
        'shift': {**base_params.calendar.header(), 'lengthHours': base_params.operations['shift']['lengthHours'], 'startState': base_params.operations['start']},
        'shiftsPerWeek': per_week,
        'target': base_params.operations['target'],
        'operationsAssumed': bool(base_params.operations.get('assumed')),
        'economics': {key: economics[key] for key in ('currency', 'marginPerUnit', 'scrapCostPerUnit', 'downtimeCostPerHour', 'assumed')},
        'bottleneck': base_runs[0]['kpis']['oee']['bottleneck'],
        'week': {name: scale(base['kpis'][name], per_week) for name in ('output', 'scrap', 'contribution', 'downtimeMinutes')},
        'breakdownCost': breakdown_cost,
        'scenarios': results,
    }


# ---- the terminal ----------------------------------------------------------------------------

def _range(stats, digits=0, pct=False):
    if stats['mean'] is None:
        return '—'
    f = (lambda v: f'{v * 100:.1f} %') if pct else (lambda v: f'{v:,.{digits}f}')
    return f"{f(stats['mean'])} ({f(stats['low'])} – {f(stats['high'])})"


def table(results, names):
    k = results['scenarios'][0]['kpis']
    econ = results['economics']
    cur = econ['currency']
    shift = results['shift']
    hours = shift['plannedSeconds'] / 3600
    target = results['target'].get('perShift')
    lines = [
        f"{results['name']} · base case · {results['runs']} shifts of {shift['lengthHours']} h ({hours:g} h working) · 95 % ranges",
        f"output      {_range(k['output'])} good/shift"
        + (f" · target {target}{' (assumed)' if results['target'].get('assumed') else ''}: reached in {k['hit']['mean'] * 100:.0f} % of shifts" if target else ''),
        f"OEE         {_range(k['oee'], pct=True)} = availability {_range(k['availability'], pct=True)} × performance {_range(k['performance'], pct=True)} × quality {_range(k['quality'], pct=True)}",
        f"losses      breakdowns {k['lossBreakdowns']['mean']:.1f} · starved {k['lossStarved']['mean']:.1f} · blocked {k['lossBlocked']['mean']:.1f} · speed {k['lossSpeed']['mean']:.1f} · after bottleneck {k['lossAfterBottleneck']['mean']:.1f} units/shift (at {names[results['bottleneck']]})",
        f"downtime    {_range(k['downtimeMinutes'], 1)} min/shift, {k['stops']['mean']:.1f} stops",
        f"flow        throughput {_range(k['throughputPerHour'], 1)}/h · WIP {k['wipMean']['mean']:.1f} · lead time {k['leadTimeMean']['mean']:.0f} s (p95 {k['leadTimeP95']['mean']:.0f} s)",
        f"money ({cur}{', rates assumed' if econ['assumed'] else ''})  contribution {_range(k['contribution'])}/shift · {results['week']['contribution']['mean']:,.0f}/week",
    ]
    cost = results['breakdownCost']
    if cost:
        lines.append(f"breakdowns cost {_range(cost['unitsPerShift'], 1)} units/shift ≈ {cur} {cost['moneyPerShift']:,.0f}/shift ≈ {cur} {cost['moneyPerWeek']:,.0f}/week")
    lines += ['', f"{'station':<28}{'OEE':>8}{'util':>7}{'starv %':>8}{'block %':>8}{'down min':>9}{'stops':>7}{'MTBF obs':>9}{'MTTR obs':>9}{'bneck %':>8}"]
    for s, st in results['scenarios'][0]['stations'].items():
        obs = st['observed']
        lines.append(
            f"{names[s][:27]:<28}{st['oee']['mean'] * 100:>7.1f}%{st['utilisation']['mean']:>7.2f}{st['starvedShare']['mean'] * 100:>7.1f}%{st['blockedShare']['mean'] * 100:>7.1f}%"
            f"{st['downMinutes']['mean']:>9.1f}{st['stops']['mean']:>7.1f}{(obs['mtbf'] or 0):>9.0f}{(obs['mttr'] or 0):>9.1f}{st['bottleneckShare']['mean'] * 100:>7.1f}%")
    top = results['scenarios'][0]['downtime'][:5]
    if top:
        lines.append('downtime causes: ' + ' · '.join(f"{names[row['station']]} {row['cause']} {row['minutes']['mean']:.1f} min" for row in top))
    others = results['scenarios'][1:]
    if others:
        lines += ['', f"{'scenario':<32}{'output/shift':>26}{'vs base':>24}{'contribution vs base':>28}  payback"]
        for sc in others:
            vs = sc['vsBase']
            pay = sc.get('payback')
            pay_text = f"{pay['shifts']:g} shifts ({pay['weeks']:g} week{'' if pay['weeks'] == 1 else 's'})" if pay else ('never' if sc.get('price') else '')
            lines.append(f"{sc['name'][:31]:<32}{_range(sc['kpis']['output']):>26}{_range(vs['output'], 1):>24}{_range(vs['contribution']):>28}  {pay_text}")
    return '\n'.join(lines)


def _parse_scenarios(values):
    scenarios = []
    for value in values or []:
        name, _, text = value.partition('=')
        try:
            overrides = json.loads(text)
        except json.JSONDecodeError as error:
            raise SystemExit(f"--scenario needs name={{\"/pointer\": value}}: {error}") from error
        scenarios.append({'id': name, 'name': name, 'kind': 'custom', 'set': overrides})
    return scenarios


def _read_scenarios(file):
    """Scenarios from a JSON file: [{"id", "name", "set"}]; ids must be new and plain."""
    if not file:
        return []
    items = json.loads(Path(file).read_text(encoding='utf-8'))
    if not isinstance(items, list):
        raise SystemExit('--scenarios: the file must hold a list of {"id", "name", "set"}')
    scenarios = []
    for item in items:
        sid = str(item.get('id') or '')
        if not sid or not all(c.isalnum() or c in '-_' for c in sid) or sid in ('base', 'no-breakdowns'):
            raise SystemExit(f"--scenarios: '{sid}' is not a usable scenario id (letters, digits, - and _; not base or no-breakdowns)")
        if not isinstance(item.get('set', {}), dict):
            raise SystemExit(f"--scenarios: '{sid}' needs a set of {{\"/pointer\": value}}")
        scenario = {'id': sid, 'name': item.get('name') or sid, 'kind': item.get('kind') or 'custom', 'set': item.get('set') or {}}
        if isinstance(item.get('price'), (int, float)) and item['price'] > 0:
            scenario['price'] = item['price']  # an investment: its payback is worked out
        scenarios.append(scenario)
    return scenarios


def main(argv=None):
    parser = argparse.ArgumentParser(prog='twinsim.experiment', description='Run scenarios × shifts of a twinsim model and print their KPIs with 95 % ranges.')
    parser.add_argument('model')
    parser.add_argument('params')
    parser.add_argument('--runs', type=int, default=30)
    parser.add_argument('--first-seed', type=int, default=1)
    parser.add_argument('--compare', action='append', default=[])
    parser.add_argument('--scenario', action='append', dest='scenarios')
    parser.add_argument('--scenarios', dest='scenario_file')
    parser.add_argument('--set', action='append', dest='overrides')
    parser.add_argument('--no-reference', action='store_true')
    parser.add_argument('--workers', type=int)
    parser.add_argument('--out')
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)
    if args.runs < 2:
        raise SystemExit('--runs must be at least 2 (a range needs more than one shift)')

    data = json.loads(Path(args.params).read_text(encoding='utf-8'))
    try:
        scenarios = default_scenarios(data, args.compare) + _parse_scenarios(args.scenarios) + _read_scenarios(args.scenario_file)
        results = experiment(args.model, data, scenarios=scenarios, runs=args.runs, first_seed=args.first_seed,
                             overrides=parse_set(args.overrides), reference=not args.no_reference, workers=args.workers)
    except ParamsError as error:
        raise SystemExit(f'params.json: {error}') from error
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(json.dumps(results, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    if args.json:
        print(json.dumps(results, indent=1, ensure_ascii=False))
    else:
        names = {station['id']: f"{station.get('code') or ''} {station.get('name') or station['id']}".strip() for station in data['stations']}
        print(table(results, names))
    if args.out:
        print(f'results: {args.out}', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())

