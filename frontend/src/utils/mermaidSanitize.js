export const VALID_HEADER_REGEX = /^(flowchart|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|gitGraph|journey|quadrantChart|C4Context|mindmap|timeline)\b/i;

const COMPLETE_HEADER_REGEX = /^(?:(flowchart|graph)\s+(TD|TB|BT|RL|LR)|(flowchart|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|gitGraph|journey|quadrantChart|C4Context|mindmap|timeline))\s*$/i;
const HEADER_WITH_DIR_REGEX = /^(flowchart|graph)\s+(TD|TB|BT|RL|LR)\b\s*(.+)$/i;
const HEADER_STANDALONE_REGEX = /^(flowchart|graph|sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|gitGraph|journey|quadrantChart|C4Context|mindmap|timeline)\b\s*(.+)$/i;

/**
 * Validates that the Mermaid code begins with a recognized diagram keyword.
 * Throws an Error with 'Invalid mermaid header' if missing or unrecognized.
 * NOTE: Must be run AFTER sanitizeMermaid so missing headers are auto-prepended.
 */
export function validateMermaidHeader(code) {
  if (!code || typeof code !== 'string') {
    throw new Error('Invalid mermaid header');
  }

  const lines = code.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    if (VALID_HEADER_REGEX.test(trimmed)) {
      return true;
    }
    break;
  }

  throw new Error('Invalid mermaid header');
}

export function sanitizeMermaid(raw) {
  if (!raw || typeof raw !== 'string') {
    return 'flowchart TD';
  }

  let code = raw
    .replace(/\\n/g, '\n')
    .replace(/^```(?:mermaid)?\s*/im, '')
    .replace(/```\s*$/m, '')
    .replace(/`/g, '')
    .trim();

  if (!code) {
    return 'flowchart TD';
  }

  // Header processing:
  // 1. If first non-empty line has header and node on one line (e.g. "graph TD B[x] --> C[y]"),
  //    split the header from trailing content into separate lines.
  // 2. If first non-empty line is not a known diagram keyword, prepend "flowchart TD\n".
  const rawLines = code.split('\n');
  let headerFound = false;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const trimmed = rawLines[idx].trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;

    // Already a complete, standalone header line
    if (COMPLETE_HEADER_REGEX.test(trimmed)) {
      headerFound = true;
      break;
    }

    // Header with direction followed by trailing content on the same line
    const mDir = HEADER_WITH_DIR_REGEX.exec(trimmed);
    if (mDir && mDir[3].trim()) {
      rawLines[idx] = `${mDir[1]} ${mDir[2]}\n${mDir[3].trim()}`;
      headerFound = true;
      break;
    }

    // Standalone header followed by trailing content on the same line
    const mStand = HEADER_STANDALONE_REGEX.exec(trimmed);
    if (mStand) {
      if (mStand[1].toLowerCase() === 'pie' && mStand[2].trim().toLowerCase().startsWith('title')) {
        headerFound = true;
        break;
      }
      if (mStand[2].trim()) {
        rawLines[idx] = `${mStand[1]}\n${mStand[2].trim()}`;
      }
      headerFound = true;
      break;
    }

    // First content line does not start with any recognized diagram keyword -> prepend flowchart TD
    rawLines[idx] = 'flowchart TD\n' + rawLines[idx];
    headerFound = true;
    break;
  }

  if (!headerFound) {
    code = 'flowchart TD\n' + code;
  } else {
    code = rawLines.join('\n');
  }

  const lines = code.split('\n');
  const sanitizedLines = [];

  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%') || VALID_HEADER_REGEX.test(trimmed) || trimmed === 'end' || trimmed.startsWith('subgraph') || trimmed.startsWith('style ') || trimmed.startsWith('classDef ')) {
      sanitizedLines.push(line);
      continue;
    }

    let result = '';
    let i = 0;
    const len = line.length;

    while (i < len) {
      // Check for edge labels: |...|
      if (line[i] === '|' && (result.endsWith('-->') || result.endsWith('---') || result.endsWith('-.->') || result.endsWith('==>'))) {
        result += '|';
        i++;
        let edgeText = '';
        while (i < len && line[i] !== '|') {
          edgeText += line[i];
          i++;
        }
        result += edgeText.trim();
        if (i < len && line[i] === '|') {
          result += '|';
          i++;
        }
        continue;
      }

      // Check for multi-character shape delimiters first
      let shapeType = null;
      let openChars = '';
      let closeChars = '';

      if (line.substr(i, 2) === '([' ) {
        shapeType = 'stadium'; openChars = '(['; closeChars = '])';
      } else if (line.substr(i, 2) === '[[' ) {
        shapeType = 'subroutine'; openChars = '[['; closeChars = ']]';
      } else if (line.substr(i, 2) === '((' ) {
        shapeType = 'circle'; openChars = '(('; closeChars = '))';
      } else if (line.substr(i, 2) === '[/' ) {
        shapeType = 'parallelogram'; openChars = '[/'; closeChars = '/]';
      } else if (line.substr(i, 2) === '[\\' ) {
        shapeType = 'parallelogram-alt'; openChars = '[\\'; closeChars = '\\]';
      } else if (line[i] === '[') {
        shapeType = 'rect'; openChars = '['; closeChars = ']';
      } else if (line[i] === '{') {
        shapeType = 'rhombus'; openChars = '{'; closeChars = '}';
      } else if (line[i] === '(') {
        shapeType = 'round'; openChars = '('; closeChars = ')';
      }

      if (shapeType) {
        result += openChars;
        i += openChars.length;

        let labelContent = '';
        let depth = 0;

        while (i < len) {
          // Check for closeChars only if depth === 0
          if (depth === 0 && line.substr(i, closeChars.length) === closeChars) {
            i += closeChars.length;
            break;
          }

          const cur = line[i];
          if (cur === '[' || cur === '{' || (cur === '(' && shapeType !== 'round')) {
            labelContent += cur;
            depth++;
          } else if (cur === ']' || cur === '}' || (cur === ')' && shapeType !== 'round')) {
            if (depth > 0) {
              labelContent += cur;
              depth--;
            } else {
              labelContent += cur;
            }
          } else {
            labelContent += cur;
          }
          i++;
        }

        // Clean label:
        let clean = labelContent.trim();
        // If already enclosed in double quotes, strip outer quotes
        if (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) {
          clean = clean.slice(1, -1);
        }
        // Escape any internal unescaped double quotes as #quot;
        clean = clean.replace(/"/g, '#quot;');

        result += `"${clean}"` + closeChars;
      } else {
        result += line[i];
        i++;
      }
    }

    sanitizedLines.push(result);
  }

  let finalCode = sanitizedLines.join('\n');

  // Now split multiple node declarations concatenated on one line
  // Since all node labels are now enclosed in "..." and terminated by ] / } / ) / ]) / ]] / )),
  // we can safely split when a node close delimiter is followed by whitespace and another node identifier
  finalCode = finalCode.replace(/("\]|"\}"|"\)|"\]\)|"\]\]|"\)\))\s+([A-Za-z0-9_]+(?:\s*\[|\s*\{|\s*\(|\s*-->|\s*---|\[\[|\(\[|\(\())/g, '$1\n$2');

  return finalCode;
}
