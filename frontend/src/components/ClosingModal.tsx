import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import { useT } from '@/i18n';

export function ClosingModal() {
  const t = useT();
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setup = async () => {
      // Payload: whether processes are still running (the modal explains the
      // wait); a quick quit with nothing to stop shows nothing.
      unlisten = await listen<boolean>('app-closing', (event) => {
        if (event.payload) setIsClosing(true);
      });
    };

    setup();

    return () => {
      unlisten?.();
    };
  }, []);

  return (
    <Dialog open={isClosing}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogHeader className="items-center pr-0 text-center">
          <span className="mb-1 grid size-12 place-items-center rounded-2xl bg-accent text-primary">
            <Loader2 className="size-6 animate-spin" />
          </span>
          <DialogTitle>{t.main.app.closing.title}</DialogTitle>
          <DialogDescription>
            {t.main.app.closing.description}
          </DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
