import { describe, it, expect, beforeAll } from 'vitest';
import mermaid from 'mermaid';
import { sanitizeMermaid, validateMermaidHeader } from '../mermaidSanitize.js';

describe('mermaidSanitize', () => {
  beforeAll(() => {
    mermaid.initialize({
      startOnLoad: false,
      suppressErrorRendering: true,
      securityLevel: 'strict',
    });
  });

  // a) the failing case: insertion sort flowchart containing B[Set key=array[i]] and D{Is i > 0 and array[j] > key?}
  it('fixture (a): handles insertion sort flowchart and preserves array[i] brackets in quoted labels', async () => {
    const input = `flowchart TD
  A[Start] --> B[Set key=array[i]]
  B --> C[Set j=i-1]
  C --> D{Is i > 0 and array[j] > key?}
  D -->|Yes| E[Shift element]
  D -->|No| F[Insert key]`;

    const sanitized = sanitizeMermaid(input);

    // STEP 3: Assert that sanitized output still contains the substring array[i]
    expect(sanitized).toContain('array[i]');
    expect(sanitized).toContain('array[j]');
    expect(sanitized).toMatch(/\["Set key=array\[i\]"\]/);
    expect(sanitized).toMatch(/\{"Is i > 0 and array\[j\] > key\?"\}/);

    const parseResult = await mermaid.parse(sanitized, { suppressErrors: false });
    expect(parseResult).toBeTruthy();
  });

  // b) nested brackets in rect, diamond, [[subroutine]], ([stadium]), ((circle)) nodes
  it('fixture (b): handles nested brackets across all node shapes', async () => {
    const input = `flowchart TD
  R[Rect with nested [brackets] inside]
  D{Diamond with {nested} and [array[0]] condition}
  S[["Subroutine with [[nested]] and arr[x]"]]
  T(["Stadium with ([nested]) and list[i]"])
  C(("Circle with ((nested)) and matrix[r][c]"))
  R --> D --> S --> T --> C`;

    const sanitized = sanitizeMermaid(input);
    const parseResult = await mermaid.parse(sanitized, { suppressErrors: false });
    expect(parseResult).toBeTruthy();
  });

  // c) comparison operators <, >, <=, >= inside edge labels |...|
  it('fixture (c): handles comparison operators in edge labels', async () => {
    const input = `flowchart TD
  A -->|x < 10| B
  B -->|y > 20| C
  C -->|i <= n| D
  D -->|j >= 0| E`;

    const sanitized = sanitizeMermaid(input);
    const parseResult = await mermaid.parse(sanitized, { suppressErrors: false });
    expect(parseResult).toBeTruthy();
  });

  // d) two node declarations concatenated on one line
  it('fixture (d): handles two node declarations concatenated on one line', async () => {
    const input = `flowchart TD
  A[First Node] B[Second Node]
  C[Third Node] --> D[Fourth Node] E[Fifth Node] --> F[Sixth Node]`;

    const sanitized = sanitizeMermaid(input);
    const parseResult = await mermaid.parse(sanitized, { suppressErrors: false });
    expect(parseResult).toBeTruthy();
  });

  // e) a label containing a double quote
  it('fixture (e): handles labels containing double quotes escaped as #quot;', async () => {
    const input = `flowchart TD
  A[Node with "double quotes" inside]
  B{"Decision with \\"escaped\\" quotes"}
  A --> B`;

    const sanitized = sanitizeMermaid(input);
    expect(sanitized).toContain('#quot;');
    const parseResult = await mermaid.parse(sanitized, { suppressErrors: false });
    expect(parseResult).toBeTruthy();
  });

  // f) an already-valid diagram (output must remain parseable and semantically equivalent)
  it('fixture (f): preserves already-valid diagrams without breaking syntax', async () => {
    const input = `flowchart TD
  Start["Start Process"] --> Check{"Is Valid?"}
  Check -->|Yes| Process["Execute Step"]
  Check -->|No| Stop["Halt"]
  Process --> Stop`;

    const sanitized = sanitizeMermaid(input);
    const parseResult = await mermaid.parse(sanitized, { suppressErrors: false });
    expect(parseResult).toBeTruthy();
    expect(sanitized).toContain('Start Process');
    expect(sanitized).toContain('Is Valid?');
  });

  // g) empty string and whitespace-only input (must not throw)
  it('fixture (g): handles empty string and whitespace-only input gracefully', async () => {
    expect(() => sanitizeMermaid('')).not.toThrow();
    expect(() => sanitizeMermaid('   \n  \t  ')).not.toThrow();
    expect(() => sanitizeMermaid(null)).not.toThrow();
    expect(() => sanitizeMermaid(undefined)).not.toThrow();

    const emptyResult = await mermaid.parse(sanitizeMermaid(''), { suppressErrors: false });
    expect(emptyResult).toBeTruthy();

    const wsResult = await mermaid.parse(sanitizeMermaid('   \n  \t  '), { suppressErrors: false });
    expect(wsResult).toBeTruthy();
  });

  // h) missing-header case and header-on-same-line splitting
  it('fixture (h): handles missing headers and headers combined with node on one line', async () => {
    // 1. EXACT input requested:
    const exactInput = 'B[Set key=array[i]] C --> D{Is i > 0 and array[j] > key?}';
    const sanitizedExact = sanitizeMermaid(exactInput);

    // Assert prepended header
    expect(sanitizedExact).toMatch(/^flowchart TD/);
    // Keep array[i] and array[j] verbatim
    expect(sanitizedExact).toContain('array[i]');
    expect(sanitizedExact).toContain('array[j]');
    expect(sanitizedExact).toMatch(/\["Set key=array\[i\]"\]/);
    expect(sanitizedExact).toMatch(/\{"Is i > 0 and array\[j\] > key\?"\}/);

    const parseExact = await mermaid.parse(sanitizedExact, { suppressErrors: false });
    expect(parseExact).toBeTruthy();

    // 2. 'A[Start] --> B[End]' (no header)
    const noHeaderInput = 'A[Start] --> B[End]';
    // Raw fails header validation
    expect(() => validateMermaidHeader(noHeaderInput)).toThrow('Invalid mermaid header');

    const sanitizedNoHeader = sanitizeMermaid(noHeaderInput);
    expect(sanitizedNoHeader).toMatch(/^flowchart TD/);
    expect(() => validateMermaidHeader(sanitizedNoHeader)).not.toThrow();

    const parseNoHeader = await mermaid.parse(sanitizedNoHeader, { suppressErrors: false });
    expect(parseNoHeader).toBeTruthy();

    // 3. 'graph TD B[x] --> C[y]' (header and node on one line)
    const combinedInput = 'graph TD B[x] --> C[y]';
    const sanitizedCombined = sanitizeMermaid(combinedInput);

    // Verify header was split from trailing content
    const combinedLines = sanitizedCombined.split('\n').map((l) => l.trim()).filter(Boolean);
    expect(combinedLines[0]).toBe('graph TD');
    expect(combinedLines[1]).toMatch(/B\["x"\]\s*-->\s*C\["y"\]/);
    expect(() => validateMermaidHeader(sanitizedCombined)).not.toThrow();

    const parseCombined = await mermaid.parse(sanitizedCombined, { suppressErrors: false });
    expect(parseCombined).toBeTruthy();
  });
});
