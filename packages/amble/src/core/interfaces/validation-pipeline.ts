/**
 * ValidationPipeline — interface for SNF, SACI, and future validators.
 * generate/ calls the pipeline, not specific validators.
 * Validators register themselves; pipeline runs all of them.
 */

export type ValidationSeverity = "error" | "warning" | "info";

export interface ValidationResult {
  readonly valid: boolean;
  readonly severity: ValidationSeverity;
  readonly message: string;
  readonly source: string;
  readonly nodeId?: string;
  readonly suggestion?: string;
}

export interface Validator {
  readonly name: string;
  validate(input: unknown): Promise<readonly ValidationResult[]>;
}

export interface ValidationPipeline {
  register(validator: Validator): void;
  runAll(input: unknown): Promise<readonly ValidationResult[]>;
  getValidators(): readonly Validator[];
}
