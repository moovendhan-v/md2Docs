//@ts-nocheck
/* Shown instead of exporting when something in the document would come out wrong. */
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";

/* Select the text in the editor, which also scrolls to it. */
function reveal(find) {
  const editor = document.getElementById("md-textarea");
  const at = editor?.value.indexOf(find) ?? -1;
  if (at < 0) return;
  editor.blur();
  editor.setSelectionRange(at, at + find.length);
  editor.focus();
}

export default function ExportCheck({ problems, onClose, onExport }) {
  return (
    <Dialog open={!!problems} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col gap-3" aria-describedby={undefined}>
        <DialogTitle className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-500" /> Check before exporting
        </DialogTitle>
        <ul aria-label="Problems" className="max-h-72 overflow-y-auto rounded-md border border-border">
          {problems?.map((p) => (
            <li key={p.text} className="flex items-center gap-2 border-b border-border/50 px-3 py-2 text-xs last:border-0">
              <span className="min-w-0 flex-1 break-words">{p.text}</span>
              {p.find && (
                <button type="button" className="shrink-0 underline" onClick={() => { onClose(); setTimeout(() => reveal(p.find), 150); }}>Show</button>
              )}
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onClose}>Go back</Button>
          <Button size="sm" className="h-8 text-xs" onClick={onExport}>Export anyway</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
