import { useEffect, useId, useRef, useState } from "react";
import { TextArea } from "@/components/ui/TextField";
import { plainError } from "@/plainError";
import { onAskReport, openLink, reportDetails, reportText, reportUrl } from "@/report";

export function ReportHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => onAskReport(() => setOpen(true)), []);
  return open && <ReportProblem onClose={() => setOpen(false)} />;
}

/** What went wrong, in the person's words, and exactly what is sent with it. Nothing leaves before they press send on GitHub. */
function ReportProblem({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), id = useId();
  const [what, setWhat] = useState("");
  const [details] = useState(reportDetails);
  const [include, setInclude] = useState(true);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const extra = include ? details : "";
  useEffect(() => { const d = dialog.current!; if (typeof d.showModal === "function") { if (!d.open) d.showModal(); } else d.setAttribute("open", ""); document.getElementById(id)?.focus(); }, [id]);
  const send = () => openLink(reportUrl(what, extra)).then(onClose, e => setError(plainError(e, "Couldn't open your browser. Copy the report instead.")));
  const copy = () => navigator.clipboard.writeText(reportText(what, extra)).then(() => setCopied(true), () => setError("Couldn't copy the report."));
  return <dialog ref={dialog} className="tl-form tl-sheet tl-report" aria-label="Report a problem" onCancel={e => { e.preventDefault(); onClose(); }}>
    <h2>Report a problem</h2>
    <form onSubmit={e => { e.preventDefault(); if (what.trim()) void send(); }}>
      <label htmlFor={id}>What happened?<TextArea id={id} rows={4} maxLength={2000} value={what} onChange={e => { setWhat(e.target.value); setCopied(false); }} placeholder="What you did, and what went wrong" /></label>
      <div><label className="tl-setting-row"><span>Add details<small>Your system and the last errors. No file names.</small></span>
        <input type="checkbox" role="switch" aria-label="Add details" className="tl-switch" checked={include} onChange={e => { setInclude(e.target.checked); setCopied(false); }} /></label>
        {include && <pre>{details}</pre>}</div>
      {error && <p className="tl-error" role="alert">{error}</p>}
      <p>This opens GitHub in your browser, where you can read it once more and post it. Reports there are public and need a free account.</p>
      <div className="tl-form-actions"><button className="tl-primary" disabled={!what.trim()}>Continue on GitHub</button>
        <button type="button" className="tl-quiet" disabled={!what.trim()} onClick={() => void copy()}>{copied ? "Copied" : "Copy report"}</button>
        <button type="button" className="tl-text-button" onClick={onClose}>Cancel</button></div>
    </form>
  </dialog>;
}
