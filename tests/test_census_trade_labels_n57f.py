import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from census_trade_labels_n57f import parse,coverage
class CensusLabels(unittest.TestCase):
 def test_scope_and_leading_zero(self):
  raw=b"<table><tr><td>PORTLAND, ME</td><td>01</td><td>DISTRICT</td></tr><tr><td>PORTLAND, ME</td><td>0101</td><td>Port</td></tr></table>"
  self.assertEqual(parse(raw,"ports"),{"0101":"PORTLAND, ME"})
  self.assertEqual(parse(raw,"countries"),{})
 def test_names_and_conflict(self):
  raw=b"<table><tr><td>Canada</td><td>1220</td><td>CA</td></tr></table>"
  self.assertEqual(parse(raw,"countries"),{"1220":"Canada"})
  with self.assertRaises(ValueError):parse(raw+raw.replace(b"Canada",b"Wrong"),"countries")
 def test_missing_codes_not_guessed(self):
  d={"countries":{"1220":"Canada"},"ports":{"0101":"Portland"}}
  i={"categories":[{"origins":[{"countryCode":"1220"},{"countryCode":"9999"}],"ports":[{"portCode":"0101"}]}]}
  self.assertEqual(coverage(d,i)["countries"],{"total":2,"matched":1,"unmatched":["9999"]})
if __name__=="__main__":unittest.main()
