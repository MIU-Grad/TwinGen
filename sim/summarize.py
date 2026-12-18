"""Fills in a twinlog's summary from its events: python sim/summarize.py <log.json> [--print].

A log recorded from the 3D line (src/sim/TwinRecorder.js, source 'twin') is written without a
summary; this works it out with the same code as a SimPy run (twinsim/summary.py), so the two
can be compared number for number. --print also prints the summary.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from twinsim.recorder import write_log  # noqa: E402
from twinsim.summary import summarize  # noqa: E402


def main(argv):
    if not argv:
        print(__doc__.strip().splitlines()[0], file=sys.stderr)
        return 2
    path = Path(argv[0])
    log = json.loads(path.read_text(encoding='utf-8'))
    log['summary'] = summarize(log)
    write_log(log, path)
    if '--print' in argv:
        print(json.dumps(log['summary'], indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
