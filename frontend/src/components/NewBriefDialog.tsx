import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiRequest } from "@/lib/api";

interface NewBriefDialogProps {
  creatorId: string;
  defaultDate: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => Promise<void>;
}

export function NewBriefDialog({
  creatorId,
  defaultDate,
  open,
  onOpenChange,
  onCreated,
}: NewBriefDialogProps) {
  const [title, setTitle] = React.useState("");
  const [hook, setHook] = React.useState("");
  const [spoken, setSpoken] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/items`, {
        method: "POST",
        body: {
          title: title.trim(),
          category: "Shoot",
          shoot_location: new FormData(e.currentTarget).get("location"),
          state: new FormData(e.currentTarget).get("state"),
          scheduled_date: defaultDate,
          hook: hook.trim() || title.trim().toLowerCase(),
          script_text: spoken.trim() || hook.trim(),
          caption_and_tags: "",
        },
      });
      setTitle("");
      setHook("");
      setSpoken("");
      onOpenChange(false);
      await onCreated();
      toast.success("Brief added to your solo queue");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add brief");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle className="text-lg font-bold">Add Solo Brief</DialogTitle>
        <DialogDescription className="mt-1 text-xs text-muted-foreground">
          Keep the native on-screen caption hook separate from your spoken teleprompter cues.
        </DialogDescription>
        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-muted-foreground">Clip Title</span>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}

              className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-muted-foreground">On-Screen / Caption Hook (short &amp; punchy)</span>
            <input
              value={hook}
              onChange={(e) => setHook(e.target.value)}

              className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-muted-foreground">Spoken Teleprompter Cue (never copied as caption)</span>
            <textarea
              rows={3}
              value={spoken}
              onChange={(e) => setSpoken(e.target.value)}

              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Location" name="location" className="rounded-lg border bg-background p-2"><option value="AT_DESK">Desk</option><option value="ON_LOCATION">Location</option></select>
            <select aria-label="Status" name="state" className="rounded-lg border bg-background p-2"><option value="SHOOT_NOW">Ready</option><option value="SETUP_NEEDED">Setup</option><option value="APPLIED_WAITING">Waiting</option></select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="emerald" disabled={submitting}>
              {submitting ? "Adding…" : "Add Brief"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
