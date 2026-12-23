export type ErrorCode =
  | 'auth' | 'billing' | 'permission' | 'model' | 'rate' | 'daily' | 'overloaded' | 'server' | 'network' | 'timeout'
  | 'plan' | 'request' | 'refusal' | 'truncated' | 'invalid';

/** An error the workshop can explain in plain words. `detail` never holds a key. */
export class AtelierError extends Error {
  code: ErrorCode;
  detail: string;
  constructor(code: ErrorCode, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'AtelierError';
    this.code = code;
    this.detail = detail;
  }
}
