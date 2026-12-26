export type Receipt =
  | {
      code:
        | 'unauthorized'
        | 'forbidden'
        | 'malformed'
        | 'invalid_record'
        | 'stale_version'
        | 'version_conflict'
        | 'source_full'
        | 'recorded'
        | 'record_required'
        | 'record_closed'
        | 'proposal_conflict'
        | 'outside_window'
        | 'received';
    }
  | { code: 'rate_limited'; retry: number };
