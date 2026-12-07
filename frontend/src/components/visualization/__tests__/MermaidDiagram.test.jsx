import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import MermaidDiagram from '../MermaidDiagram.jsx';
import mermaid from 'mermaid';

describe('MermaidDiagram Component', () => {
  beforeAll(() => {
    // JSDOM does not implement SVG layout methods required by Mermaid/dagre
    if (typeof window !== 'undefined' && window.SVGElement) {
      if (!window.SVGElement.prototype.getBBox) {
        window.SVGElement.prototype.getBBox = function () {
          return {
            x: 0,
            y: 0,
            width: 100,
            height: 40,
            top: 0,
            right: 100,
            bottom: 40,
            left: 0,
          };
        };
      }
      if (!window.SVGElement.prototype.getComputedTextLength) {
        window.SVGElement.prototype.getComputedTextLength = function () {
          return 100;
        };
      }
    }
  });

  beforeEach(() => {
    // Clean up any test artifacts in document.body
    document.body.innerHTML = '';
  });

  it('renders insertion-sort input without error icons or dmermaid elements and does not show simplified badge on primary render', async () => {
    const insertionSortInput = 'B[Set key=array[i]] C --> D{Is i > 0 and array[j] > key?}';

    const { container } = render(<MermaidDiagram chart={insertionSortInput} />);

    // Wait for the render to complete (svg element injected)
    await waitFor(() => {
      const svg = container.querySelector('svg');
      expect(svg).toBeTruthy();
    });

    // 1. Assert no element with class .error-icon exists in document.body
    const errorIcons = document.body.querySelectorAll('.error-icon');
    expect(errorIcons.length).toBe(0);

    // 2. Assert no element with id starting with 'dmermaid' exists in document.body
    const dMermaidElements = document.body.querySelectorAll('[id^="dmermaid"]');
    expect(dMermaidElements.length).toBe(0);

    // 3. Assert simplified badge does NOT appear because primary render succeeded
    expect(screen.queryByTestId('simplified-badge')).toBeNull();
    expect(screen.queryByText(/simplified/i)).toBeNull();
  });

  it('displays the simplified badge only when the fallback tier is used', async () => {
    const chartInput = 'flowchart TD\nA --> B';

    // Spy on mermaid.render and make the primary call fail,
    // while letting the fallback call (_fb) succeed
    const originalRender = mermaid.render;
    const renderSpy = vi.spyOn(mermaid, 'render').mockImplementation(async (id, text) => {
      if (!id.endsWith('_fb')) {
        throw new Error('Simulated primary render failure');
      }
      return originalRender(id, text);
    });

    const { container } = render(<MermaidDiagram chart={chartInput} />);

    // Wait for the fallback render to complete and show the simplified badge
    await waitFor(() => {
      expect(screen.getByTestId('simplified-badge')).toBeTruthy();
      expect(screen.getByText(/simplified/i)).toBeTruthy();
    });

    // Verify SVG was still rendered via fallback
    const svg = container.querySelector('svg');
    expect(svg).toBeTruthy();

    // Verify no error icons or dmermaid elements remain in document.body
    expect(document.body.querySelectorAll('.error-icon').length).toBe(0);
    expect(document.body.querySelectorAll('[id^="dmermaid"]').length).toBe(0);

    renderSpy.mockRestore();
  });
});
