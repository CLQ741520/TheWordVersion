import type { ReactNode } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isNativeApp } from "@/utils/saveFile";

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description: ReactNode;
  confirmText?: string;
  busy?: boolean;
  onConfirm: () => void;
}

/**
 * 导出前的确认框。
 * 移动端会额外说明文件最终由系统保存/分享面板写入设备。
 */
export function ExportDialog({
  open,
  onOpenChange,
  title = "导出 Excel",
  description,
  confirmText = "继续导出",
  busy = false,
  onConfirm,
}: ExportDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="rounded-md border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
          {isNativeApp()
            ? "导出后会打开系统的保存 / 分享面板，需要在面板中选择保存位置或目标应用，文件才会真正写入设备。"
            : "导出后文件会保存到浏览器或系统的默认下载目录。"}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            取消
          </Button>
          <Button onClick={onConfirm} disabled={busy}>
            {busy ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            {busy ? "正在生成…" : confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
