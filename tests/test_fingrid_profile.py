import unittest
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from datetime import datetime, timezone, timedelta
from fingrid_profile import CORE, EXTRA, NAMES, KINDS, dataset_ids, validate_expanded

class ProfileTests(unittest.TestCase):
    def setUp(self):
        self.a = datetime(2026,12,14,tzinfo=timezone.utc)
        self.z = self.a + timedelta(minutes=6)
    def row(self, i=187, v=-10):
        return dict(datasetId=i,id=str(i),name=NAMES[i],unit="MW",time=self.a.isoformat(),endTime=(self.a+timedelta(minutes=3)).isoformat(),value=v)
    def validate(self, rows, i=187):
        return validate_expanded(rows,i,self.a,self.z)
    def test_profiles(self):
        self.assertEqual(dataset_ids("core"),tuple(CORE))
        self.assertEqual(set(dataset_ids("expanded")),set(CORE)|set(EXTRA))
        self.assertEqual(len(dataset_ids("expanded")),8)
        with self.assertRaises(ValueError): dataset_ids("unknown")
    def test_classification(self):
        self.assertEqual(KINDS[193],"operator_calculated")
        self.assertTrue(all(KINDS[i]=="measured" for i in EXTRA))
    def test_sign_and_zero(self):
        for i in (187,194): self.assertEqual(self.validate([self.row(i)],i)[0]["value"],-10)
        self.assertEqual(self.validate([self.row(183,0)],183)[0]["value"],0)
        with self.assertRaises(ValueError): self.validate([self.row(188)],188)
    def test_missing(self):
        self.assertEqual(self.validate([]),[])
    def test_duplicate(self):
        r=self.row();self.assertEqual(self.validate([r,r]),[r])
        with self.assertRaises(ValueError): self.validate([r,dict(r,value=12)])
    def test_scope(self):
        for bad in (dict(self.row(),unit="MWh"),dict(self.row(),id="194"),dict(self.row(),value=None),dict(self.row(),value=float('nan')),dict(self.row(),endTime=self.z.isoformat()),dict(self.row(),time=(self.a-timedelta(minutes=3)).isoformat(),endTime=self.a.isoformat())):
            with self.subTest(bad=bad),self.assertRaises(ValueError):self.validate([bad])

if __name__ == "__main__": unittest.main()
