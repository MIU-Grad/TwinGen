"""Runs an experiment from anywhere: python sim/experiment.py <model.py> <params.json> [options].

The same as `python -m twinsim.experiment` from inside sim/ (see twinsim/experiment.py for the
options): scenarios × shifts of a model, with the KPIs' 95 % ranges.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from twinsim.experiment import main  # noqa: E402

if __name__ == '__main__':
    sys.exit(main())
