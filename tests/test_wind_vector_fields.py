import sys, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from fetch import wind_vector_fields

class WindVectorFields(unittest.TestCase):
    def test_source(self):
        doc={"geometry":{"type":"Point","coordinates":[10.75,59.91,10]},"properties":{"meta":{"units":{"wind_speed":"m/s","wind_from_direction":"degrees"},"updated_at":"2026-12-12T23:00:00Z"},"timeseries":[{"time":"2026-12-13T00:00:00Z","data":{"instant":{"details":{"wind_speed":0,"wind_from_direction":360}}}}]}}
        self.assertEqual(wind_vector_fields(doc,59.91,10.75)["windFromDegrees"],0)
        self.assertEqual(wind_vector_fields(doc,60,10.75),{})
        doc["properties"]["meta"]["units"]["wind_speed"]="knots"
        self.assertEqual(wind_vector_fields(doc,59.91,10.75),{})
if __name__=="__main__": unittest.main()
