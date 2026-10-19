export interface Policy {
  minValidTrials: number;
  allowedFailures: number;
  p95MaxMs: number;
  errorRateMax: number;
}
export interface Budget {
  id: string;
  memoryMiB: number;
  cpu: number;
}
export interface Trial {
  variant: string;
  budgetId: string;
  repetition: number;
  requests: number | null;
  p95Ms: number | null;
  errorRate: number | null;
  peakMemoryMiB: number | null;
  oomKilled: boolean | null;
  exitCode: number | null;
  limitsVerified: boolean;
  generatorHealthy: boolean | null;
  error: string | null;
  evidence: string;
}
export interface EvaluatedTrial extends Trial {
  outcome: string;
  reason: string;
  valid: boolean;
}
export interface Group {
  outcome: string;
  validTrials: number;
  failedTrials: number;
  medianTrialP95Ms: number | null;
  trials: EvaluatedTrial[];
}
export interface Cell {
  budget: Budget;
  baseline: Group;
  candidate: Group;
  outcome: string;
  title: string;
  explanation: string;
}
export interface Experiment {
  schemaVersion: number;
  name: string;
  source: string;
  workload: string;
  host: string;
  baseline: string;
  candidate: string;
  policy: Policy;
  budgets: Budget[];
  trials: Trial[];
}
export interface Report {
  schemaVersion: number;
  product: string;
  experiment: Experiment;
  cells: Cell[];
  warnings: string[];
}
