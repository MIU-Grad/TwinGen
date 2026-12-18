"""Runs a twinsim model from anywhere: python sim/run.py <model.py> <params.json> [options].

The same as `python -m twinsim.run` from inside sim/ (see twinsim/run.py for the options).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from twinsim.run import main  # noqa: E402

if __name__ == '__main__':
    sys.exit(main())
