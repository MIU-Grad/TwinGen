"""Checks a model without running it: python sim/lint.py <model.py>  (twinsim/lint.py has the rules)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from twinsim.lint import main  # noqa: E402

if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
