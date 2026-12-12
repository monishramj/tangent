import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import LibraryView, { type LibraryViewProps } from './LibraryView';

const folder = { id: 'cs', name: 'CS 251', sourceCount: 3 };
const props = (): LibraryViewProps => ({
  folders: [folder], sources: [0, 1, 2].map(i => ({ id: `${i}`, name: `Chapter ${i}`, pdfPath: `/${i}.pdf` })), videos: [],
  onBack: vi.fn(), onOpenFolder: vi.fn(), onOpenSource: vi.fn(), onOpenVideo: vi.fn(), onChoosePdf: vi.fn(), onDropFiles: vi.fn(),
  onCreateFolder: vi.fn(), onRenameFolder: vi.fn(), onDeleteFolder: vi.fn(), onMoveSource: vi.fn(),
});
afterEach(cleanup);
it('opens folders directly and returns to the full library', () => {
  const p = props();
  const view = render(<LibraryView {...p} />);
  fireEvent.click(screen.getByRole('button', { name: 'CS 251 folder' }));
  expect(p.onOpenFolder).toHaveBeenCalledWith('cs');
  view.rerender(<LibraryView {...p} folder={folder} />);
  fireEvent.click(screen.getByRole('button', { name: 'Library' }));
  expect(p.onBack).toHaveBeenCalledOnce();
});
it('finds sources by name and folder, resets search, and filters unfiled sources', () => {
  const p = props();
  p.sources[0].folderId = 'cs';
  render(<LibraryView {...p} />);
  fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
  const search = screen.getByRole('searchbox');
  expect(document.activeElement).toBe(search);
  for (const value of [' cs 251 ', 'CHAPTER 0']) {
    fireEvent.change(search, { target: { value } });
    expect(screen.getByText('Chapter 0')).toBeTruthy();
    expect(screen.queryByText('Chapter 1')).toBeNull();
  }
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(screen.getByText('Chapter 1')).toBeTruthy();
  fireEvent.click(screen.getByText('Unfiled'));
  expect(screen.queryByText('Chapter 0')).toBeNull();
  expect(screen.getByText('Chapter 1')).toBeTruthy();
});

it('offers recent folders on the shelf and keeps the entire collection accessible in navigation', () => {
  const p = props();
  p.folders = Array.from({ length: 7 }, (_, i) => ({ id: String(i), name: 'Course ' + i, sourceCount: 1 }));
  render(<LibraryView {...p} />);
  expect(screen.getByRole('region', { name: 'Recent folders' }).querySelectorAll('.tl-book')).toHaveLength(5);
  fireEvent.click(screen.getByRole('button', { name: 'Course 0 1 file' }));
  expect(p.onOpenFolder).toHaveBeenCalledWith('0');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Course 6' } });
  expect(screen.queryByRole('region', { name: 'Recent folders' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Course 6 folder' }));
  expect(p.onOpenFolder).toHaveBeenCalledWith('6');
});

it('accepts a drop over the file list without a permanent upload banner', () => {
  const p = props();
  render(<LibraryView {...p} />);
  const item = screen.getByText('Chapter 1');
  expect(screen.getByTestId('dropzone').hidden).toBe(true);
  fireEvent.dragOver(item);
  expect(screen.getByTestId('dropzone').hidden).toBe(false);
  const file = new File(['notes'], 'notes.pdf');
  fireEvent.drop(item, { dataTransfer: { files: [file] } });
  expect(p.onDropFiles).toHaveBeenCalledWith([file]);
  expect(screen.getByTestId('dropzone').hidden).toBe(true);
});
