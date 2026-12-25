import { useEffect, useRef, useState } from "react";
import PdfProblem from "@/components/PdfProblem";
import ChalkPlaceholder from "@/components/ChalkPlaceholder";
import { newId } from "@/storage/store";
import { pdfFailure, useFindPdf, useRetryPdf, type PdfFailure } from "@/home/pdfRecovery";
import { renderBucket } from "@/follow/follow";
import type { PageImage, PassageBox, RenderPage } from "@/follow/types";

type PageOptions = {
  path: string; page: number; first: boolean; aspect: number; width: number; onAspect: (n: number) => void;
  root: React.RefObject<HTMLDivElement | null>; renderPage: RenderPage; boxes?: PassageBox[];
};

/** Shared by Original PDF and Textbook. Retry starts a new native render and a new image request. */
export function usePdfPage({ path, page, first, width, onAspect, root, renderPage }: PageOptions) {
  const wrapper = useRef<HTMLDivElement>(null);
  const onAspectRef = useRef(onAspect);
  onAspectRef.current = onAspect;
  const [visible, setVisible] = useState(first);
  const [image, setImage] = useState<PageImage>();
  const [version, setVersion] = useState(0);
  const [failure, setFailure] = useState<PdfFailure>();
  const failed = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [request] = useState(() => newId('page'));
  const loadedWidth = useRef(0);
  const loadedAttempt = useRef(0);
  const retry = () => {
    loadedWidth.current = 0;
    setImage(undefined);
    setAttempt(n => n + 1);
  };
  const imageRetried = useRef(false);
  useRetryPdf(path, !!failure, retry);
  const findFile = useFindPdf(path);
  useEffect(() => {
    const node = wrapper.current!;
    const observer = new IntersectionObserver(entries => {
      setVisible(entries.some(e => e.isIntersecting));
    }, { root: root.current, rootMargin: "600px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [root]);
  // Keep the previous image scaled by CSS while a sharper settled bucket loads.
  const widthPx = renderBucket(width, window.devicePixelRatio || 1, loadedWidth.current);
  useEffect(() => {
    if (!visible || widthPx <= loadedWidth.current) return;
    let live = true;
    const controller = new AbortController();
    setFailure(undefined);
    const fresh = loadedAttempt.current !== attempt || failed.current;
    const result = fresh ? renderPage(path, page, widthPx, controller.signal, true) : renderPage(path, page, widthPx, controller.signal);
    void result.then(result => {
      if (!live) return;
      failed.current = false;
      loadedWidth.current = widthPx;
      loadedAttempt.current = attempt;
      setImage(result);
      if (fresh) setVersion(n => n + 1);
      if (first) onAspectRef.current(result.width / result.height);
    }, error => {
      if (live) {
        failed.current = true;
        setFailure(pdfFailure(error, `Couldn't load page ${page}.`));
      }
    });
    return () => { live = false; controller.abort(); };
  }, [visible, path, page, widthPx, renderPage, first, attempt]);
  useEffect(() => { if (visible) imageRetried.current = false; }, [visible]);
  const imageFailed = () => {
    failed.current = true;
    loadedWidth.current = 0;
    setImage(undefined);
    setFailure(pdfFailure(new Error(`Couldn't display the rendered image for page ${page}.`), `Couldn't display page ${page}.`));
    if (!imageRetried.current) { imageRetried.current = true; retry(); }
  };
  const url = image && version ? `${image.url}${image.url.includes("?") ? "&" : "?"}retry=${version}&request=${request}` : image?.url;
  return { wrapper, image, url, failure, retry, findFile, imageFailed, visible };
}

export default function Page({ aspect, page, boxes = [], ...options }: PageOptions) {
  const [loaded, setLoaded] = useState(false);
  const { wrapper, image, url, failure, findFile, imageFailed, visible } = usePdfPage({ ...options, page, aspect });
  return <div ref={wrapper} data-page={page} className="relative mb-[var(--page-gap,12px)] w-full overflow-hidden rounded-sm bg-bg"
    style={{ width: "var(--page-w)", aspectRatio: image ? image.width / image.height : aspect }}>
    {image && <img alt={`Page ${page}`} src={url} className={`block size-full ${loaded ? "fade-in" : "opacity-0"}`} onLoad={() => setLoaded(true)} onError={() => { setLoaded(false); imageFailed(); }} />}
    {visible && !loaded && !failure && <ChalkPlaceholder label={`Loading page ${page}`} shape="frame" className="chalk-placeholder-cover" />}
    {failure && <PdfProblem path={options.path} failure={failure} findFile={findFile} />}
    {boxes.map((box, i) => <div key={i} data-testid="passage-highlight" className={`passage-highlight pointer-events-none absolute rounded-sm bg-black/[.07] ring-2 ring-black/75 transition-[left,top,right,bottom,opacity] duration-200 motion-reduce:transition-none ${loaded ? "" : "opacity-0"}`}
      style={{ left: `max(0px, calc(${box.bbox[0] * 100}% - 4px))`, top: `max(0px, calc(${box.bbox[1] * 100}% - 4px))`,
        right: `max(0px, calc(${(1 - box.bbox[2]) * 100}% - 4px))`, bottom: `max(0px, calc(${(1 - box.bbox[3]) * 100}% - 4px))` }} />)}
  </div>;
}
