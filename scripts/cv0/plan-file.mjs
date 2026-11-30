/**
 * CV0's plan file, schema `cv0-plan/1`: read by path, checked whole, refused naming the field.
 *
 * RED STUB: the exports the tests name, answering wrong. The reader is the next commit's.
 */
import { readFileSync } from 'node:fs';

export const PLAN_SCHEMA = 'cv0-plan/1';
export const PLAN_CONSENT = 'every-source-on';
export const MAP_FORMAT = Object.freeze({ id: 'plain-map', version: '1' });
export const WAYS = Object.freeze([]);
export const STRAIN_CASES = Object.freeze([]);
export const REFUSAL_KINDS = Object.freeze([]);
export const PLACEHOLDERS = Object.freeze([]);
export const PRESENT_SUFFIX = '__present_result';

export class PlanFileError extends Error {
  constructor(field, problem) {
    super(`plan file: ${field} ${problem}`);
    this.name = 'PlanFileError';
    this.field = field;
  }
}

export function containsJson() {
  return false;
}

export function placeholdersOf() {
  return [];
}

/** Stub: checks nothing. */
export function checkPlan(plan) {
  return plan;
}

/** Stub: no sha256, nothing checked. */
export function readPlanFile(path) {
  return { path, sha256: '', plan: JSON.parse(readFileSync(path, 'utf-8')) };
}
