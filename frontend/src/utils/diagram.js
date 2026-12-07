import mermaid from 'mermaid';
import { sanitizeMermaid, validateMermaidHeader } from './mermaidSanitize.js';

/**
 * Cleans model-written Mermaid and checks it with Mermaid's own parser.
 * Returns the cleaned code, or throws with the parse error (fed back to the model).
 */
export async function validateMermaid(code) {
  const cleaned = sanitizeMermaid(code);
  validateMermaidHeader(cleaned);
  await mermaid.parse(cleaned); // throws on syntax errors
  return cleaned;
}
