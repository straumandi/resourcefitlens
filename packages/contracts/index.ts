// Browser-side contracts. Types and validators are generated from the canonical Rust JSON
// Schemas by `pnpm contracts:generate`; this module only turns validation into typed values
// or actionable errors. Validate every payload once at the boundary, then use the types.
import { ContractError } from './response.mjs';
import type {
  Experiment,
  PlanPreview,
  Report,
  RunList,
  RunStatus,
  SessionInfo,
} from './generated/types';
import {
  type Validator,
  validateApiError,
  validateExperiment,
  validatePlanPreview,
  validateReport,
  validateRunList,
  validateRunStatus,
  validateSessionInfo,
} from './generated/validators.js';

export type * from './generated/types';

export const SCHEMA_VERSION = 1;

export { ContractError } from './response.mjs';

function parse<T>(validator: Validator<T>, subject: string, data: unknown): T {
  if (validator(data)) return data;
  const issue = validator.errors?.[0];
  const where = issue
    ? ` at ${issue.instancePath || 'the top level'} (${issue.message ?? 'invalid'})`
    : '';
  throw new ContractError(
    `${subject} did not match the expected format${where}. Use the same ResourceFitLens version for the CLI and this page.`,
  );
}
function checkVersion(data: unknown, subject: string, kind: string) {
  if (
    typeof data === 'object' &&
    data !== null &&
    'schemaVersion' in data &&
    data.schemaVersion !== SCHEMA_VERSION
  ) {
    throw new ContractError(
      `${subject} uses ${kind} format ${JSON.stringify(data.schemaVersion)}. This ResourceFitLens build reads format ${SCHEMA_VERSION} only.`,
    );
  }
}

export function parseReport(data: unknown, subject = 'The report'): Report {
  checkVersion(data, subject, 'report');
  return parse(validateReport, subject, data);
}
/** Checks an evidence bundle before it is sent to the local engine, which validates it again. */
export function parseExperiment(data: unknown, subject = 'The evidence bundle'): Experiment {
  checkVersion(data, subject, 'experiment');
  return parse(validateExperiment, subject, data);
}
/** Error bodies are optional context; a malformed one yields null rather than a second error. */
export const apiErrorMessage = (data: unknown): string | null =>
  validateApiError(data) ? data.error : null;
/** Run API payloads (docs/RUN_API.md), validated once at the boundary. */
export const parseSessionInfo = (data: unknown): SessionInfo =>
  parse(validateSessionInfo, 'The session description', data);
export const parsePlanPreview = (data: unknown): PlanPreview =>
  parse(validatePlanPreview, 'The plan preview', data);
export const parseRunStatus = (data: unknown): RunStatus =>
  parse(validateRunStatus, 'The run status', data);
export const parseRunList = (data: unknown): RunList =>
  parse(validateRunList, 'The run list', data);
