import sys, tempfile, unittest
from pathlib import Path
from datetime import datetime
import openpyxl
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from eu_oil_bulletin import normalize

class BulletinTests(unittest.TestCase):
    def fixture(self, folder, unit='1000 l', duplicate=False, value=1500):
        p=Path(folder)/'fixture.xlsx'
        w=openpyxl.Workbook(); w.remove(w.active)
        for name,marker in [('Prices with taxes','with'),('Prices wo taxes','wo')]:
            s=w.create_sheet(name)
            s.append(['Date',f'FR_price_{marker}_tax_euro95',f'FR_price_{marker}_tax_fuel_oil_1'])
            s.append([None,None,None]); s.append([None,unit,'t'])
            row=[datetime(2025,1,6),value,500]; s.append(row)
            if duplicate:s.append(row)
        w.save(p); w.close(); return p
    def test_units_and_tax_basis(self):
        with tempfile.TemporaryDirectory() as d:
            r=normalize(self.fixture(d)); rows=r['observations']
            self.assertEqual(len(rows),4); self.assertEqual(len(r['sha256']),64)
            self.assertEqual({x['tax_basis'] for x in rows},{'inclusive','exclusive'})
            self.assertEqual({x['price'] for x in rows if x['unit']=='litre'},{1.5})
            self.assertEqual({x['price'] for x in rows if x['unit']=='tonne'},{500})
    def test_duplicate_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaisesRegex(ValueError,'Duplicate'):normalize(self.fixture(d,duplicate=True))
    def test_unknown_unit_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaisesRegex(ValueError,'Unknown unit'):normalize(self.fixture(d,unit='gallon'))
    def test_invalid_price_skipped(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(len(normalize(self.fixture(d,value=-1))['observations']),2)
