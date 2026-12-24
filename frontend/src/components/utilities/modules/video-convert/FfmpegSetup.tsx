import { CheckCircle2, Download, Loader2, MoreHorizontal, RefreshCw, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Progress } from '@/components/ui/progress';
import { useT } from '@/i18n';

import { formatBytes } from '../../lib/image';
import type { Ffmpeg } from './useFfmpeg';

/**
 * The top of the Video panel: a card offering the one-click download while
 * there is no ffmpeg, then a single quiet line saying which one is used.
 */
export function FfmpegSetup({ ffmpeg }: { ffmpeg: Ffmpeg }) {
  const m = useT().tools.utilities.video;
  const { status, installing, progress, error } = ffmpeg;

  if (status === null) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        {m.checking}
      </div>
    );
  }

  if (status.available && !installing) {
    const version = status.version ?? '';
    const remove = async () => {
      if (await ffmpeg.remove()) toast.success(m.removed);
      else toast.error(m.removeFailed);
    };
    return (
      <div className="flex min-h-6 items-center gap-2 text-xs text-muted-foreground">
        <CheckCircle2 className="size-3.5 shrink-0 text-st-done" />
        <span className="min-w-0 truncate" title={status.path ?? undefined}>
          {status.source === 'managed' ? m.readyManaged(version) : m.readySystem(version)}
        </span>
        {status.managed && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label={m.moreActions} title={m.moreActions}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={remove}>
                <Trash2 />
                {m.remove}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    );
  }

  const step = progress?.file === 'ffprobe' ? 2 : 1;
  const percent = progress?.total ? (progress.downloaded / progress.total) * 100 : null;

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4">
      <div className="flex items-start gap-3">
        <Download className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">{m.needTitle}</p>
          <p className="text-xs text-muted-foreground">
            {m.needBody(ffmpeg.downloadSize ? formatBytes(ffmpeg.downloadSize) : null)}
          </p>
        </div>
      </div>

      {installing ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{m.downloading(progress?.file ?? 'ffmpeg', step, 2)}</span>
            {progress && (
              <span className="tabular-nums">
                {progress.total
                  ? m.ofSize(formatBytes(progress.downloaded), formatBytes(progress.total))
                  : formatBytes(progress.downloaded)}
              </span>
            )}
          </div>
          <Progress value={percent ?? 0} />
          <Button size="sm" variant="ghost" onClick={ffmpeg.cancelInstall}>
            <X />
            {m.cancel}
          </Button>
        </div>
      ) : (
        <>
          {error && (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
              {m.installFailed} {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button onClick={ffmpeg.install}>
              <Download />
              {m.install}
            </Button>
            <span className="text-xs text-muted-foreground">
              {m.alreadyHave}{' '}
              <button
                type="button"
                onClick={ffmpeg.recheck}
                className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
              >
                <RefreshCw className="size-3" />
                {m.checkAgain.toLowerCase()}
              </button>
            </span>
          </div>
        </>
      )}
    </div>
  );
}
