"""Static checks of a model before it runs: the Sim validator's first part (sim/README.md, "The rules").

    lint(source) -> [{'check', 'line', 'message', 'severity'}]   severity 'error' or 'warning'

Errors stop the validator before the model runs (the Sim fixer gets them):
    syntax     the file is not valid Python
    imports    a module other than simpy, twinsim or math
    builtins   open, eval, exec, compile, __import__, input, getattr, globals… (files, code, escape hatches)
    dunder     an attribute like __class__ or __subclasses__ (the way out of any sandbox)
    build      no top-level build(env, params, rec)
    numbers    a number typed into env.timeout(...) or into a resource's capacity: times and
               capacities come from params
Warnings go to the fixer but don't stop the run:
    numbers    any other number typed in (0, 1 and -1, and list indexes, are fine)

Also a command: python sim/lint.py <model.py> prints {"problems": [...]} as JSON.
"""
import ast
import json
import sys

ALLOWED_IMPORTS = {'simpy', 'twinsim', 'math'}
FORBIDDEN_NAMES = {
    'open', 'eval', 'exec', 'compile', '__import__', 'input', 'breakpoint', 'globals', 'locals',
    'vars', 'getattr', 'setattr', 'delattr', 'exit', 'quit', 'help', 'memoryview', '__builtins__',
}
CAPACITY_CALLS = {'Resource', 'PriorityResource', 'PreemptiveResource', 'Store', 'FilterStore', 'PriorityStore', 'Container'}
CAPACITY_KEYWORDS = {'capacity', 'init'}
HARMLESS_NUMBERS = {0, 1, -1}


def _numbers(node):
    """Number literals inside an expression, not counting list indexes (params.stations[2] is
    not a typed-in quantity)."""
    if isinstance(node, ast.Constant):
        return [node] if isinstance(node.value, (int, float)) and not isinstance(node.value, bool) else []
    if isinstance(node, ast.Subscript):
        return _numbers(node.value)
    found = []
    for child in ast.iter_child_nodes(node):
        found += _numbers(child)
    return found


def _call_name(call):
    func = call.func
    if isinstance(func, ast.Attribute):
        return func.attr
    if isinstance(func, ast.Name):
        return func.id
    return None


class _Lint(ast.NodeVisitor):
    def __init__(self):
        self.problems = []
        self.reported = set()  # number nodes already reported as errors

    def add(self, check, node, message, severity='error'):
        self.problems.append({'check': check, 'line': getattr(node, 'lineno', 0), 'message': message, 'severity': severity})

    def visit_Import(self, node):
        for alias in node.names:
            if alias.name.split('.')[0] not in ALLOWED_IMPORTS:
                self.add('imports', node, f"imports {alias.name}: a model may import only simpy, twinsim and math")
        self.generic_visit(node)

    def visit_ImportFrom(self, node):
        module = (node.module or '').split('.')[0]
        if node.level or module not in ALLOWED_IMPORTS:
            self.add('imports', node, f"imports from {node.module or '.'}: a model may import only simpy, twinsim and math")
        self.generic_visit(node)

    def visit_Name(self, node):
        if node.id in FORBIDDEN_NAMES:
            self.add('builtins', node, f"uses {node.id}: a model reads only params and writes only through rec")
        self.generic_visit(node)

    def visit_Attribute(self, node):
        if node.attr.startswith('__') and node.attr.endswith('__'):
            self.add('dunder', node, f'uses .{node.attr}: special attributes are not allowed in a model')
        self.generic_visit(node)

    def visit_Call(self, node):
        name = _call_name(node)
        if name == 'timeout':
            for number in _numbers(ast.Tuple(elts=list(node.args) + [k.value for k in node.keywords], ctx=ast.Load())):
                if number.value != 0:
                    self.reported.add(id(number))
                    self.add('numbers', number, f'env.timeout gets the number {number.value}: every time comes from params (params.sample, a phase, a belt)')
        if name in CAPACITY_CALLS:
            values = list(node.args[1:]) + [k.value for k in node.keywords if k.arg in CAPACITY_KEYWORDS]
            for value in values:
                for number in _numbers(value):
                    if number.value not in (0,):
                        self.reported.add(id(number))
                        self.add('numbers', number, f'{name} gets the capacity {number.value}: capacities come from params')
        self.generic_visit(node)


def lint(source):
    try:
        tree = ast.parse(source)
    except SyntaxError as error:
        return [{'check': 'syntax', 'line': error.lineno or 0, 'message': f'not valid Python: {error.msg}', 'severity': 'error'}]
    checker = _Lint()
    checker.visit(tree)
    build = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'build']
    if not build:
        checker.add('build', tree, 'no top-level build(env, params, rec): the run command calls it to make the line')
    elif len(build[0].args.args) < 3:
        checker.add('build', build[0], 'build must take (env, params, rec)')
    for number in _numbers(tree):
        if id(number) in checker.reported or number.value in HARMLESS_NUMBERS:
            continue
        checker.add('numbers', number, f'the number {number.value} is typed in: read it from params so a what-if can change it', severity='warning')
    return sorted(checker.problems, key=lambda problem: (problem['line'], problem['check']))


def main(argv):
    if not argv:
        print('usage: python sim/lint.py <model.py>', file=sys.stderr)
        return 2
    with open(argv[0], encoding='utf-8') as handle:
        problems = lint(handle.read())
    print(json.dumps({'problems': problems}))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
