//@ts-nocheck
import { useEffect, useState } from "react";
import { useDocStore } from "@/store/useDocStore";
import { inlinePictures } from "@/lib/pictures";
import { encodeShare, localImageCount, EXPIRY_OPTIONS, DEFAULT_SHARE_BASE } from "@/lib/share";
import { getVsCodeApi } from "@/lib/vscode";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Copy, Check, ExternalLink } from "lucide-react";

export default function ShareDialog({ open, onOpenChange, baseUrl = "" }) {
  const markdown = useDocStore((s) => s.markdown);
  const compact = useDocStore((s) => s.compact);
  const cover = useDocStore((s) => s.cover);
  const [expiry, setExpiry] = useState(7 * 86400e3);
  const [password, setPassword] = useState("");
  const [allowDownload, setAllowDownload] = useState(true);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const vscode = getVsCodeApi();

  useEffect(() => {
    if (!open) return;
    setLink(""); setError(""); setCopied(false);
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const s = useDocStore.getState();
        const token = await encodeShare({
          n: s.fileName, m: inlinePictures(s.markdown), s: s.cover.enabled ? { ...s.styles, coverPage: s.cover } : s.styles, o: s.elementOverrides,
          meta: s.documentMeta, toc: s.tocOptions, hr: s.hrPageBreak,
          c: s.compact, dl: allowDownload, exp: expiry ? Date.now() + expiry : 0,
        }, password);
        const base = baseUrl || (vscode ? DEFAULT_SHARE_BASE : `${window.location.origin}/`);
        if (!stale) setLink(`${base.replace(/#.*$/, "")}#share=${token}`);
      } catch (err) {
        if (!stale) setError(err.message);
      }
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  }, [open, expiry, password, allowDownload, markdown, compact, cover, baseUrl]);

  const copy = async () => {
    if (vscode) vscode.postMessage({ type: "copy", text: link });
    else await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const openLink = () => {
    if (vscode) vscode.postMessage({ type: "openShared", link });
    else window.open(link, "_blank", "noopener");
  };

  const localImages = open ? localImageCount(inlinePictures(markdown)) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-w-lg max-h-[90vh] overflow-y-auto space-y-3 text-sm">
        <DialogTitle>Share a view-only link</DialogTitle>
        <p className="text-muted-foreground">The document is packed into the link itself. Nothing is uploaded or stored on a server.</p>

        <div className="flex gap-2">
          <Input readOnly value={link || "Building link…"} aria-label="Share link" className="font-mono text-xs" onFocus={(e) => e.target.select()} />
          <Button size="sm" className="gap-1.5" disabled={!link} onClick={copy}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}
          </Button>
          <Button size="sm" variant="outline" disabled={!link} onClick={openLink} title="Open the shared view" aria-label="Open the shared view">
            <ExternalLink className="h-4 w-4" />
          </Button>
        </div>
        {error && <p className="text-red-500">{error}</p>}
        {link && (
          <p className="text-xs text-muted-foreground">
            {(link.length / 1024).toFixed(1)} KB{link.length > 8000 ? " · long link: some chat apps may cut it off, so check it after pasting." : ""}
          </p>
        )}
        {localImages > 0 && (
          <p className="text-xs text-amber-600">{localImages} image(s) stored on your computer will not appear for others. Use web image URLs instead.</p>
        )}

        <div>
          <div className="mb-1 font-medium">Expires</div>
          <div className="grid grid-cols-5 gap-1 rounded-lg border p-1">
            {EXPIRY_OPTIONS.map((o) => (
              <button key={o.label} type="button" aria-pressed={expiry === o.ms} onClick={() => setExpiry(o.ms)}
                className={`rounded-md py-1.5 text-xs ${expiry === o.ms ? "bg-secondary font-semibold" : "text-muted-foreground hover:bg-muted"}`}>
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <label className="block">
          <div className="mb-1 font-medium">Password <span className="font-normal text-muted-foreground">(optional, encrypts the document in the link)</span></div>
          <Input type="password" autoComplete="new-password" value={password} placeholder="No password" onChange={(e) => setPassword(e.target.value)} />
        </label>

        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div>
            <div className="font-medium">Allow .md download</div>
            <div className="text-xs text-muted-foreground">Viewers can download the Markdown</div>
          </div>
          <Switch checked={allowDownload} onCheckedChange={setAllowDownload} aria-label="Allow .md download" />
        </div>

        <p className="text-xs text-muted-foreground">
          Expiry and the download switch are applied by the viewer. Anyone with the link can read the document until then, so add a password to keep it private.
        </p>
      </DialogContent>
    </Dialog>
  );
}
