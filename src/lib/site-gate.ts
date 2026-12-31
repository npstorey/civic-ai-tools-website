/**
 * The optional site-wide username and password (#550).
 * STUB: types and names only; the tests beside it are red until the next commit.
 */

export const GATE_USERNAME_SETTING = 'SITE_GATE_USERNAME';
export const GATE_PASSWORD_SETTING = 'SITE_GATE_PASSWORD';
export const ASK_SIGNED_OUT_SETTING = 'SITE_ASK_SIGNED_OUT';
export const HIDE_COMPARISON_SETTING = 'SITE_HIDE_COMPARISON';

export type GateSettingName = typeof GATE_USERNAME_SETTING | typeof GATE_PASSWORD_SETTING;

export type SiteGate =
  | { state: 'off' }
  | { state: 'on'; username: string; password: string }
  | { state: 'misconfigured'; names: GateSettingName[] };

export type GateDecision =
  | { kind: 'pass'; by: 'off' | 'open' | 'own-check' | 'password' }
  | { kind: 'refuse'; status: 401 | 503 };

export interface GateRequest {
  method: string;
  pathname: string;
  authorization: string | null;
}

type Env = Record<string, string | undefined>;

export const OWN_CHECK_ROUTES: readonly { method: string; route: string; token: 'publish' | 'any' }[] = [];

export function readSiteGate(_env: Env): SiteGate {
  return { state: 'off' };
}

export function decideSiteGate(_request: GateRequest, _gate: SiteGate): GateDecision {
  return { kind: 'pass', by: 'off' };
}

export function readSwitch(_raw: string | undefined): 'on' | 'off' | 'unrecognized' {
  return 'off';
}

export function hidesComparison(_env: Env): boolean {
  return false;
}

export function askSignedOutInForce(_env: Env): boolean {
  return false;
}
