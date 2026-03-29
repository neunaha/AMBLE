export { generateSpec } from "./generator.js";
export type { GenerateResult, GenerateSuccess, GenerateError } from "./generator.js";
export { buildPrompt } from "./prompts.js";
export { extractFeaturesFromText } from "./file-extractor.js";
export type { ExtractedFeature, ExtractionResult } from "./file-extractor.js";
export { runWithRetry, detectConsecutiveFailures, estimateBatchCost } from "./batch-resilience.js";
export type { BatchResult, BatchFeature, BatchCostEstimate } from "./batch-resilience.js";
