"""A fetch that waited in line must start from the newest main, not from the commit it was queued on."""
import pathlib
import re
import unittest

WORKFLOW = pathlib.Path(__file__).resolve().parents[1] / ".github" / "workflows" / "fetch.yml"


class FetchStartsFromLatestMain(unittest.TestCase):
    def test_every_checkout_names_main(self):
        lines = WORKFLOW.read_text(encoding="utf-8").splitlines()
        found = [i for i, line in enumerate(lines) if re.match(r" *- uses: actions/checkout@", line)]
        self.assertEqual(len(found), 2, "one checkout in fetch, one in deploy")
        for i in found:
            self.assertEqual([part.strip() for part in lines[i + 1:i + 3]], ["with:", "ref: main"])


if __name__ == "__main__":
    unittest.main()
