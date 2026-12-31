/**
 * The largest single body this app accepts, in bytes. Two places read it:
 *   - the upload grant (`/api/blob/upload-token`), as the most one upload may
 *     hold;
 *   - `next.config.ts`, as the most of a request body Next keeps while the
 *     proxy runs. Past that, Next passes on the first part and drops the rest
 *     without an error, so it must not be smaller than what the app accepts.
 *
 * 100 MB covers the realistic content types we anticipate (full outputs,
 * traces, multi-turn transcripts). Individual Vercel Blob objects can be
 * up to 5 TB, so the cap is deliberately conservative to contain the blast
 * radius if a session cookie is leaked.
 */
export const MAX_BLOB_SIZE_BYTES = 100 * 1024 * 1024;
