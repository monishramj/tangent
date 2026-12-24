import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useState } from 'react';
import SectionPicker, { type PickerRow } from './SectionPicker';

afterEach(cleanup);
const rows: PickerRow[] = [
  { id: 'a', title: 'Heaps', level: 1, pages: 'pp. 3-5' },
  { id: 'a1', title: 'Heapify', level: 2, pages: 'p. 4' },
  { id: 'a2', title: 'Build', level: 2, pages: 'p. 5' },
];

function Harness() {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  return <SectionPicker rows={rows} selected={selected} onChange={setSelected} />;
}

it('selects a section from its title or brace, shows partial, and moves by keyboard', () => {
  const { container } = render(<Harness />);
  fireEvent.click(screen.getByRole('treeitem', { name: /Heapify/ }));
  expect(screen.getByRole('treeitem', { name: /Heapify/ }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('treeitem', { name: /Heaps/ }).getAttribute('aria-description')).toBe('Partly selected');
  fireEvent.click(container.querySelector('.pk-brace')!);
  expect(screen.getAllByRole('treeitem').every(el => el.getAttribute('aria-selected') === 'true')).toBe(true);
  fireEvent.click(screen.getByRole('treeitem', { name: /Heaps/ }));
  expect(screen.getAllByRole('treeitem').every(el => el.getAttribute('aria-selected') === 'false')).toBe(true);
  const first = screen.getByRole('treeitem', { name: /Heaps/ });
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(document.activeElement?.textContent).toContain('Heapify');
  fireEvent.keyDown(document.activeElement!, { key: ' ' });
  expect(screen.getByRole('treeitem', { name: /Heapify/ }).getAttribute('aria-selected')).toBe('true');
});

it('drags over a range, and moves with Home and End', () => {
  render(<Harness />);
  const items = screen.getAllByRole('treeitem');
  fireEvent.pointerDown(items[1], { button: 0, buttons: 1, pointerType: 'mouse' });
  fireEvent.pointerEnter(items[2], { buttons: 1, pointerType: 'mouse' });
  fireEvent.pointerUp(window);
  expect(items.every(item => item.getAttribute('aria-selected') === 'true')).toBe(true); // both children picked: so is the chapter
  items[1].focus();
  fireEvent.keyDown(items[1], { key: 'End' });
  expect(document.activeElement).toBe(items[2]);
  fireEvent.keyDown(items[2], { key: 'Home' });
  expect(document.activeElement).toBe(items[0]);
});

it('a long outline starts folded at the chapters; arrows skip hidden rows', () => {
  const book: PickerRow[] = Array.from({ length: 7 }, (_, c) => [
    { id: `c${c}`, title: `Chapter ${c}`, level: 1, pages: '' },
    { id: `c${c}.1`, title: `Section ${c}.1`, level: 2, pages: '' },
  ]).flat();
  render(<SectionPicker rows={book} selected={new Set()} onChange={() => {}} />);
  expect(screen.getAllByRole('treeitem')).toHaveLength(7);
  const first = screen.getByRole('treeitem', { name: /Chapter 0/ });
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(document.activeElement?.textContent).toContain('Chapter 1');
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
  expect(screen.getByRole('treeitem', { name: /Section 1\.1/ })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
  expect(screen.queryByRole('treeitem', { name: /Section 1\.1/ })).toBeNull();
  fireEvent.keyDown(first, { key: 'ArrowRight' });
  expect(first.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getAllByRole('treeitem')).toHaveLength(8);
});
