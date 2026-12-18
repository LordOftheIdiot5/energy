"""Bounded international fuel upload batches; transport injected by caller."""
import hashlib
from datetime import datetime

MAX_ROWS = 100

def batches(source, data, raw, retrieved_at):
    if source not in ('FR-GOV', 'EU-WOB'):
        raise ValueError('Unknown source')
    digest = hashlib.sha256(raw).hexdigest()
    if data.get('source_sha256' if source == 'FR-GOV' else 'sha256') != digest:
        raise ValueError('Archive digest mismatch')
    if datetime.fromisoformat(retrieved_at).tzinfo is None:
        raise ValueError('Timezone required')
    rows = data['observations']
    if not rows:
        raise ValueError('Empty observations')
    stations = {s['station_id']: s for s in data.get('stations', [])}
    for start in range(0, len(rows), MAX_ROWS):
        chunk = rows[start:start+MAX_ROWS]
        yield dict(source_id=source, sha256=digest, retrieved_at=retrieved_at,
                   observations=chunk, stations=[stations[k] for k in sorted({r['station_id'] for r in chunk})] if source == 'FR-GOV' else [])
