import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from norway_fuel_backtest import backtest
class BacktestTests(unittest.TestCase):
    def setUp(self):self.rows=[dict(month=f'2025M{i:02}',observed=20+i,benchmark=17+i) for i in range(1,9)]
    def test_constant_residual(self):
        r=backtest(self.rows);self.assertEqual(r['scores']['expanding_median']['mae'],0);self.assertEqual(r['scores']['uncalibrated']['mae'],3);self.assertEqual(r['scores']['persistence']['mae'],1)
    def test_no_future_leakage(self):
        before=backtest(self.rows)['predictions'][0]['models'];self.rows[-1]['observed']=99;self.assertEqual(backtest(self.rows)['predictions'][0]['models'],before)
    def test_insufficient(self):
        with self.assertRaises(ValueError):backtest(self.rows[:4])
    def test_duplicate(self):
        with self.assertRaises(ValueError):backtest(self.rows+[self.rows[0]])
