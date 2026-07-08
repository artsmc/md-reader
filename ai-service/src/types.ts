/**
 * Shared types for ai-service (Ask-Your-Docs).
 * See specs/phase-9/TR.md §5 (Chunk) and §6 (AskRequest/AskResponse).
 */

/** Model tier requested by the frontend chat panel. */
export type ModelTier = 'cheap' | 'smart';

/** POST /ask request body. */
export interface AskRequest {
  question: string;
  root: string;
  model: ModelTier;
}

/** POST /ask success response body (HTTP 200). */
export interface AskResponse {
  answer: string;
  sources: string[];
}

/** POST /ask error response body (HTTP 400 / 502 / 500). */
export interface AskErrorResponse {
  error: string;
}
