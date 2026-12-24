import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import Icon from '@/components/Icon';

export type MenuItem =
  | { label: string; onSelect: () => void; disabled?: boolean; checked?: boolean; indent?: boolean; danger?: boolean }
  | { heading: string }
  | 'separator';
type Open = { x: number; y: number; label: string; items: MenuItem[]; returnFocus: HTMLElement | null };

/** Arrow/Home/End move focus between `selector` matches inside the handler's element (rows, sidebar, menus). */
export function arrowFocus(e: React.KeyboardEvent<HTMLElement>, selector: string) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(selector)).filter(el => !(el as HTMLButtonElement).disabled);
  if (!all.length) return;
  e.preventDefault();
  const i = all.indexOf(document.activeElement as HTMLElement);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
  all[next].focus();
}

/** One right-click / "…" menu per screen: open it at the pointer or under a button. */
export function useContextMenu() {
  const [open, setOpen] = useState<Open | null>(null);
  const show = useCallback((e: ReactMouseEvent | HTMLElement, label: string, items: MenuItem[]) => {
    if ('currentTarget' in e) {
      e.preventDefault(); e.stopPropagation();
      // Keyboard "context menu" key reports 0,0: anchor to the element instead.
      const target = e.currentTarget as HTMLElement, box = target.getBoundingClientRect();
      const byKey = e.clientX === 0 && e.clientY === 0;
      // A row <li> can't take focus: return to whatever inside it had focus, else its first button.
      const active = document.activeElement as HTMLElement | null;
      const returnFocus = active && target.contains(active) ? active : target.matches('button') ? target : target.querySelector<HTMLElement>('button');
      setOpen({ x: byKey ? box.left + 24 : e.clientX, y: byKey ? box.bottom : e.clientY, label, items, returnFocus });
    } else {
      const box = e.getBoundingClientRect();
      setOpen({ x: box.right, y: box.bottom + 4, label, items, returnFocus: e });
    }
  }, []);
  const close = useCallback(() => setOpen(current => { current?.returnFocus?.focus?.(); return null; }), []);
  return { show, close, menu: open && <ContextMenu {...open} onClose={close} /> };
}

function ContextMenu({ x, y, label, items, onClose }: Open & { onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = root.current!;
    const { width, height } = el.getBoundingClientRect();
    // Keep it on screen: flip left of the pointer / above it near the edges.
    setPos({ left: x + width > innerWidth - 8 ? Math.max(8, x - width) : x, top: y + height > innerHeight - 8 ? Math.max(8, y - height) : y });
    (el.querySelector<HTMLElement>('[aria-checked="true"]') ?? el.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)'))?.focus();
    const away = (e: PointerEvent) => { if (!el.contains(e.target as Node)) onClose(); };
    const gone = () => onClose();
    document.addEventListener('pointerdown', away, true);
    addEventListener('blur', gone); addEventListener('resize', gone);
    return () => { document.removeEventListener('pointerdown', away, true); removeEventListener('blur', gone); removeEventListener('resize', gone); };
  }, [x, y, onClose]);
  // On the page itself: inside a card, the cards after it would be drawn over the menu.
  return createPortal(<div ref={root} role="menu" aria-label={label} className="ui-menu-content tl-context-menu" style={pos}
    // Menu keys stop here: the sidebar and row lists have their own arrow handlers.
    onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); } else arrowFocus(e, '[role^="menuitem"]'); }}
    onContextMenu={e => e.preventDefault()}>
    {items.map((item, i) => item === 'separator' ? <span key={i} className="ui-menu-rule" role="separator" />
      : 'heading' in item ? <span key={i} className="ui-menu-heading">{item.heading}</span>
      : <button key={i} type="button" tabIndex={-1} disabled={item.disabled} role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked}
        className={item.danger ? 'ui-menu-danger' : item.indent ? 'tl-menu-indent' : undefined} onClick={() => { onClose(); item.onSelect(); }}>{item.label}{item.checked && <span aria-hidden><Icon icon={Tick02Icon} size={14} /></span>}</button>)}
  </div>, document.body);
}
