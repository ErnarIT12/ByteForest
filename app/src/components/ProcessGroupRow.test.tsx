import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ProcessGroup } from '../api';
import { ProcessGroupRow } from './ProcessGroupRow';
import { ProcessSortToggle } from './ProcessSortToggle';

const chrome: ProcessGroup = {
  key: 'chrome.exe',
  name: 'Chrome',
  member_count: 24,
  memory_bytes: 4_000_000_000,
  cpu_pct: 3.5,
  members: Array.from({ length: 10 }, (_, i) => ({
    name: 'chrome.exe',
    pid: 100 + i,
    memory_bytes: 400_000_000 - i,
    cpu_pct: 0.3,
  })),
};

const solo: ProcessGroup = {
  key: 'orca.exe',
  name: 'Orca',
  member_count: 1,
  memory_bytes: 1_000_000,
  cpu_pct: 0,
  members: [{ name: 'Orca.exe', pid: 7, memory_bytes: 1_000_000, cpu_pct: 0 }],
};

const render = (group: ProcessGroup, expanded: boolean) =>
  renderToStaticMarkup(
    <ul>
      <ProcessGroupRow group={group} sort="memory" max={4_000_000_000} expanded={expanded} onToggle={() => {}} />
    </ul>,
  );

/** Depth-first search of a React element tree for the first element matching `test`. */
function find(node: ReactNode, test: (el: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>> | null {
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  if (test(node)) return node;
  const children = node.props.children as ReactNode;
  for (const child of Array.isArray(children) ? children : [children]) {
    const hit = find(child as ReactNode, test);
    if (hit) return hit;
  }
  return null;
}

describe('ProcessGroupRow', () => {
  it('shows count, CPU and memory and a collapsed toggle button for multi-process groups', () => {
    const html = render(chrome, false);
    expect(html).toContain('<button');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Chrome');
    expect(html).toContain('×24');
    expect(html).toContain('3.5%');
    expect(html).not.toContain('process-members');
  });

  it('lists members with a quiet "+N more" line when expanded', () => {
    const html = render(chrome, true);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('PID 100');
    expect(html).toContain('PID 109');
    expect(html).toContain('+14 more');
  });

  it('renders single-process groups as plain rows without a button or count', () => {
    const html = render(solo, true);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('aria-expanded');
    expect(html).not.toContain('×');
    expect(html).not.toContain('PID 7');
  });

  it('is a native button, so Enter and Space activate it, and reports its group key on click', () => {
    const onToggle = vi.fn();
    const tree = ProcessGroupRow({ group: chrome, sort: 'memory', max: 1, expanded: false, onToggle });
    const button = find(tree, (el) => el.type === 'button');
    expect(button).not.toBeNull();
    expect(button?.props.type).toBe('button');
    (button?.props.onClick as () => void)();
    expect(onToggle).toHaveBeenCalledWith('chrome.exe');
  });
});

describe('ProcessSortToggle', () => {
  it('marks the active metric as pressed', () => {
    const html = renderToStaticMarkup(<ProcessSortToggle sort="cpu" onChange={() => {}} />);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Memory/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>CPU/);
  });

  it('reports the chosen metric', () => {
    const onChange = vi.fn();
    const tree = ProcessSortToggle({ sort: 'memory', onChange });
    const cpu = find(tree, (el) => el.type === 'button' && el.props['aria-pressed'] === false);
    (cpu?.props.onClick as () => void)();
    expect(onChange).toHaveBeenCalledWith('cpu');
  });
});
