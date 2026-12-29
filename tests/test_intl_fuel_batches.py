import io,json
from contextlib import redirect_stderr,redirect_stdout
from unittest.mock import Mock,patch
from urllib.error import HTTPError
import hashlib,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from intl_fuel_batches import batches
import intl_fuel_upload as upload

class BatchTests(unittest.TestCase):
    def test_bounded(self):
        raw=b'fixture'; d={'sha256':hashlib.sha256(raw).hexdigest(),'observations':[{'date':str(i)} for i in range(201)]}
        self.assertEqual([len(b['observations']) for b in batches('EU-WOB',d,raw,'2026-12-18T00:00:00+00:00')],[100,100,1])
    def test_digest(self):
        with self.assertRaises(ValueError):list(batches('EU-WOB',{'sha256':'wrong'},b'x','2026-12-18T00:00:00+00:00'))
    def test_station_subset(self):
        raw=b'x';d={'source_sha256':hashlib.sha256(raw).hexdigest(),'stations':[{'station_id':'FR:1'},{'station_id':'FR:2'}],'observations':[{'station_id':'FR:2'}]}
        self.assertEqual(list(batches('FR-GOV',d,raw,'2026-12-18T00:00:00+00:00'))[0]['stations'],[{'station_id':'FR:2'}])

class ReceiptTests(unittest.TestCase):
    raw = b"private-file"
    digest = hashlib.sha256(raw).hexdigest()

    def archive(self):
        return 200, {"status":"created", "sha256":self.digest, "bytes":len(self.raw),
                     "key":"private/storage"}

    def batch(self, size):
        return 200, {"sha256":self.digest, "accepted":size, "extra":"private-data"}

    def replay(self, replies, *options, stop=False, source="EU-WOB"):
        token = "private-token-" * 4
        argv = ["upload", source, "private-file", "--retrieved-at", "2026-12-18T00:00:00Z", *options]
        data = {"sha256":self.digest, "source_sha256":self.digest, "stations":[{"station_id":"one"}],
                "observations":[{"date":"2026-12-17", "station_id":"one"} for _ in range(201)]}
        log = io.StringIO()
        with (patch.object(sys, "argv", argv), patch.dict(upload.os.environ, FUEL_INGEST_TOKEN=token),
              patch.object(Path, "read_bytes", return_value=self.raw),
              patch.object(upload, "normalize", return_value=data),
              patch.object(upload, "_request", side_effect=replies) as transport,
              redirect_stdout(log), redirect_stderr(log)):
            if stop:
                with self.assertRaises(SystemExit) as caught:
                    upload.main()
                print(str(caught.exception))
            else:
                upload.main()
        self.assertEqual(transport.call_count, len(replies))
        self.assertNotIn("private", log.getvalue())
        self.assertNotIn(self.digest, log.getvalue())
        records = [json.loads(line) for line in log.getvalue().splitlines()]
        for record in records:
            self.assertEqual(record["source"], source)
            self.assertLessEqual(set(record), {"source","stage","status","bytes","batches","observations",
                                               "stations","skipped","index","expected","accepted"})
        if stop:
            self.assertFalse(any(r["stage"] == "done" for r in records))
        return records[-1]

    def test_complete_and_resumed_upload_count_only_verified_rows(self):
        for source in ("EU-WOB","FR-GOV"):
            result = self.replay([self.archive(), self.batch(100), self.batch(100), self.batch(1)], source=source)
            self.assertEqual((result["stage"], result["batches"], result["accepted"]), ("done",3,201))
        resumed = self.replay([self.archive(), self.batch(1)], "--start","2")
        self.assertEqual((resumed["batches"],resumed["accepted"]), (1,1))

    def test_409_stops_at_second_batch_without_credit_or_retry(self):
        result = self.replay([self.archive(), self.batch(100), (409,"private-conflict")], stop=True)
        self.assertEqual(result, {"source":"EU-WOB","stage":"batch","status":409,
                                  "index":1,"expected":100,"accepted":100})

    def test_invalid_success_cannot_credit_rows(self):
        for reply in (None, [], {}, {"accepted":1}, {"sha256":self.digest},
                      {"sha256":"private","accepted":1},
                      *[self.batch(v)[1] for v in (True,1.0,"1",None,-1,0,2)]):
            with self.subTest(reply_type=type(reply).__name__):
                result = self.replay([self.archive(), (200,reply)], "--start","2", stop=True)
                self.assertEqual((result["status"],result["accepted"]),("invalid_receipt",0))

    def test_invalid_offsets_stop_before_archive(self):
        for offset in ("-1","3","4"):
            self.assertEqual(self.replay([], "--start",offset,stop=True)["status"], "invalid_offset")
        self.assertEqual(self.replay([], "--start","1","--since","2026-12-20",stop=True)["status"],"invalid_offset")
        self.assertEqual(self.replay([], "--plan")["stage"],"plan")

    def test_failed_archive_stops_before_upload(self):
        for reply in ((409,"private-body"), (200,None), (200,dict(self.archive()[1],sha256="private")),
                      (200,dict(self.archive()[1],bytes=0)), OSError("private-host")):
            self.assertEqual(self.replay([reply],stop=True)["stage"],"archive")

    def test_no_error_body_or_transport_details(self):
        result = self.replay([self.archive(),TimeoutError("private-host")],stop=True)
        self.assertEqual((result["status"],result["accepted"]),("failed",0))
        body = Mock()
        error = HTTPError("https://example.invalid", 409, "private-error", {}, body)
        self.assertEqual(upload._request(None, Mock(side_effect=error), 1), (409,None))
        body.read.assert_not_called()

    def test_ambiguous_oversized_or_malformed_receipts_are_rejected(self):
        for raw in (b'{"accepted":0,"accepted":1}', b"[]", b"private", b'{}'+b' '*4095):
            self.assertIsNone(upload._receipt(raw))

    def test_local_archive_output_is_verified_and_redacted(self):
        with patch.object(upload.subprocess,"run") as local:
            local.return_value = Mock(returncode=0, stdout="R2 "+json.dumps(self.archive()[1]))
            self.assertEqual(self.replay([self.batch(1)],"--start","2","--archive","r2")["accepted"],1)
            local.return_value = Mock(returncode=1, stdout="private", stderr="private-error")
            self.assertEqual(self.replay([], "--archive","r2",stop=True)["stage"],"archive")
