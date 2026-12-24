/**
 * Reading a JSON Web Token: its header and payload, and what its time claims
 * say. The signature is shown, never checked — that needs the issuer's key,
 * and the panel says so.
 *
 * Pure (no React, no app import): also run by Node's tests.
 */
import { base64ToBytes } from './codecs.ts';

export type JwtError = 'parts' | 'header' | 'payload';

export type TimeClaim = 'exp' | 'iat' | 'nbf';
export const TIME_CLAIMS: TimeClaim[] = ['exp', 'nbf', 'iat'];

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  headerJson: string;
  payloadJson: string;
  /** As written (Base64url); empty for an unsecured token (`alg: none`). */
  signature: string;
  /** The time claims present, in milliseconds. */
  times: Partial<Record<TimeClaim, number>>;
}

export type JwtResult = { ok: true; jwt: DecodedJwt } | { ok: false; error: JwtError };

function decodePart(part: string): Record<string, unknown> | null {
  const bytes = base64ToBytes(part);
  if (!bytes || part.length === 0) return null;
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function decodeJwt(input: string): JwtResult {
  // What people paste: often the whole header line.
  const token = input.trim().replace(/^(authorization:\s*)?bearer\s+/i, '');
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, error: 'parts' };

  const header = decodePart(parts[0]);
  if (!header) return { ok: false, error: 'header' };
  const payload = decodePart(parts[1]);
  if (!payload) return { ok: false, error: 'payload' };

  const times: Partial<Record<TimeClaim, number>> = {};
  for (const claim of TIME_CLAIMS) {
    const value = payload[claim];
    if (typeof value === 'number' && Number.isFinite(value)) times[claim] = value * 1000;
  }

  return {
    ok: true,
    jwt: {
      header,
      payload,
      headerJson: JSON.stringify(header, null, 2),
      payloadJson: JSON.stringify(payload, null, 2),
      signature: parts[2],
      times,
    },
  };
}

/**
 * Where the token stands now. `at` is the instant to word relative to now:
 * when it expired, when it expires, or when it starts being valid.
 */
export type JwtStatus =
  | { state: 'expired'; at: number }
  | { state: 'notYetValid'; at: number }
  | { state: 'valid'; at: number }
  | { state: 'noExpiry' };

export function jwtStatus(times: DecodedJwt['times'], nowMs: number): JwtStatus {
  if (times.exp !== undefined && times.exp <= nowMs) return { state: 'expired', at: times.exp };
  if (times.nbf !== undefined && times.nbf > nowMs) return { state: 'notYetValid', at: times.nbf };
  if (times.exp !== undefined) return { state: 'valid', at: times.exp };
  return { state: 'noExpiry' };
}
