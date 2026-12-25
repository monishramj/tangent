import { useEffect, useRef, useState } from "react";
import { ArrowLeft01Icon, ArrowRight01Icon, Settings01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import Icon from "@/components/Icon";
import Menu from "@/components/ui/Menu";
import SizeSlider, { sizeLabel } from "@/components/SizeSlider";
import { captionSize, useStepPreference } from "@/displayPreferences";
import { setVideoQuality, useVideoQuality, videoQualities, type VideoQuality, type VideoQualityStatus } from "@/film/videoQuality";

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const speedLabel = (r: number) => r === 1 ? "Normal" : `${r}×`;
const QUALITY_NOTES: Partial<Record<VideoQuality, string>> = { Auto: "Fits your window", "720p": "Lightest", "4K": "Needs a fast computer" };
type Page = "Speed" | "Quality" | "Subtitle size";

/** One gear for speed, quality and subtitle size, each with its own list behind it. */
export default function PlayerSettings({ open, onOpenChange, speed, onSpeed, quality, className }: {
  open: boolean; onOpenChange: (open: boolean) => void; speed: number; onSpeed: (r: number) => void;
  /** Only films can be drawn at another size. */
  quality?: { status?: VideoQualityStatus }; className: string;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const chosen = useVideoQuality(), captions = useStepPreference(captionSize);
  const list = useRef<HTMLDivElement>(null), came = useRef<Page | null>(null);
  useEffect(() => { if (!open) { setPage(null); came.current = null; } }, [open]);
  useEffect(() => {
    if (!open || (!page && !came.current)) return; // the menu itself focuses its first row
    const at = page ? '[aria-checked="true"], input:checked' : `[data-page="${came.current}"]`;
    list.current?.querySelector<HTMLElement>(at)?.focus();
    came.current = page;
  }, [open, page]);
  const row = (name: Page, value: string) => <button type="button" role="menuitem" tabIndex={-1} data-keep data-page={name} aria-label={`${name}: ${value}`} onClick={() => setPage(name)}>
    <span>{name}</span><span className="ui-menu-value">{value}<Icon icon={ArrowRight01Icon} size={16} /></span></button>;
  const option = (key: string, label: string, on: boolean, pick: () => void, note?: string) =>
    <button key={key} type="button" role="menuitemradio" tabIndex={-1} aria-checked={on} onClick={pick}>
      <span>{label}{note && <small>{note}</small>}</span>{on && <Icon icon={Tick02Icon} size={16} />}</button>;
  return <Menu label="Playback settings" trigger={<Icon icon={Settings01Icon} />} open={open} onOpenChange={onOpenChange} above triggerClassName={className}>
    <div ref={list} key={page} className="ui-menu-page">
      {page ? <button type="button" role="menuitem" tabIndex={-1} data-keep className="ui-menu-back" onClick={() => setPage(null)}><span><Icon icon={ArrowLeft01Icon} size={16} />{page}</span></button> : <>
        {row("Speed", speedLabel(speed))}{quality && row("Quality", chosen)}{row("Subtitle size", sizeLabel(captionSize, captions))}</>}
      {page === "Speed" && SPEEDS.map(r => option(String(r), speedLabel(r), r === speed, () => onSpeed(r)))}
      {page === "Quality" && <>{videoQualities.map(q => option(q, q, q === chosen, () => setVideoQuality(q), QUALITY_NOTES[q]))}
        {quality?.status?.notice && <p role="status">{quality.status.notice}</p>}</>}
      {page === "Subtitle size" && <div className="px-2 py-2"><SizeSlider label="Subtitle size" size={captionSize} /></div>}
    </div>
  </Menu>;
}
