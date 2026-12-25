//@ts-nocheck
import { useSaveError } from "@/lib/storage";

export default function SaveErrorBar() {
  const { failed, dismiss } = useSaveError();
  const list = Object.values(failed);
  if (!list.length) return null;
  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 bg-destructive px-4 py-2 text-xs text-destructive-foreground">
      <span>
        Browser storage problem: {list.join("; ")}. Download or commit your work before closing this tab.
      </span>
      <button type="button" className="underline" onClick={dismiss}>Dismiss</button>
    </div>
  );
}
