import { lazy, Suspense, useEffect, useState } from "react";
import type { FolderSummary } from "./LibraryView";
import Icon from "@/components/Icon";
import { File02Icon } from "@hugeicons/core-free-icons";

const Folder = lazy(() => import("@/components/Folder"));

export default function FolderShelf({ folders, open }: {
  folders: FolderSummary[];
  open: (id: string) => void;
}) {
  const [opening, setOpening] = useState<string>();
  useEffect(() => {
    if (!opening) return;
    const timer = window.setTimeout(() => {
      setOpening(undefined);
      open(opening);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [opening, open]);

  const enter = (id: string) => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) open(id);
    else setOpening(id);
  };
  return <section className="tl-shelf" aria-label="Recent folders">
    <h2>Recent folders</h2>
    <div className="tl-books">
      {folders.slice(0, 5).map(f => <div className="tl-book" key={f.id}>
        <Suspense fallback={<div className="tl-book-placeholder" />}>
          <Folder label={f.name} ariaLabel={`Open ${f.name}`} mode="book" layout="stack" variant="matte"
            cover={<span className="tl-book-mark">{f.emoji || '📚'}</span>}
            color="#383838" paperColor="#e4e4e4" size={.65}
            items={(f.sources ?? []).slice(0, 3).map(s => ({ title: s.name, content:
              <span className="tl-preview-page">{s.thumbnailUrl ? <img src={s.thumbnailUrl} alt="" /> : <Icon icon={File02Icon} size={22} />}</span>
            }))}
            open={opening === f.id} onOpenChange={value => { if (value) enter(f.id); }}
            peek intro={false} tilt={1} bounce={.1} draggable={false} zoomOnClick={false} closeOnOutsideClick={false} />
        </Suspense>
        <button onClick={() => open(f.id)} title={f.name} className="tl-book-caption">
          <strong className="tl-truncate">{f.name}</strong>{" "}
          <small>{f.sourceCount} {f.sourceCount === 1 ? "file" : "files"}</small>
        </button>
      </div>)}
    </div>
  </section>;
}
