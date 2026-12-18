"""Offline source permission gate; no network or production database access."""

def require_permission(connection, source_id, operation):
    columns={'collect':'collection_allowed','retain':'retention_allowed','publish':'publication_allowed'}
    if operation not in columns:
        raise ValueError('Unknown source operation')
    row=connection.execute('SELECT '+columns[operation]+' FROM intl_fuel_sources WHERE source_id=?',(source_id,)).fetchone()
    if row is None or row[0]!=1:
        raise PermissionError(f'{source_id}: {operation} not permitted')

def require_ingestion(connection, source_id):
    require_permission(connection,source_id,'collect')
    require_permission(connection,source_id,'retain')
