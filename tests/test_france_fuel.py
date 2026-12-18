import unittest,sys,io,zipfile
from pathlib import Path
from datetime import datetime,timezone
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from france_fuel import normalize
def fixture(value="1.65",stamp="2026-12-17 12:00:00"):
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w") as z:
        z.writestr("prices.xml",f'<pdv_liste><pdv id="123" latitude="4800000" longitude="200000" cp="75000"><ville>Paris</ville><prix id="1" nom="Gazole" maj="{stamp}" valeur="{value}"/></pdv></pdv_liste>')
    return b.getvalue()
class FranceFuelTests(unittest.TestCase):
    def parse(self,blob,scale=1):
        return normalize(blob,price_scale=scale,retrieved_at=datetime(2026,12,18,tzinfo=timezone.utc))
    def test_modern(self):
        r=self.parse(fixture())
        self.assertEqual(r["stations"][0]["latitude"],48)
        self.assertEqual(r["observations"][0]["price_eur_litre"],1.65)
        self.assertEqual(r["observations"][0]["reported_at"],"2026-12-17T11:00:00+00:00")
    def test_legacy(self):
        self.assertEqual(self.parse(fixture("1650"),1000)["observations"][0]["price_eur_litre"],1.65)
    def test_wrong_scale(self):
        with self.assertRaises(ValueError): self.parse(fixture("1650"))
    def test_future(self):
        with self.assertRaises(ValueError): self.parse(fixture(stamp="2027-01-01 12:00:00"))
    def test_dst(self):
        with self.assertRaises(ValueError): self.parse(fixture(stamp="2026-10-25 02:30:00"))
