import { useT } from '@/i18n';

/** The still screen, under the tool: exact pixels, or `smooth` when magnified for people to read. */
export function FrozenCanvas({ canvasRef, smooth = false }: { canvasRef: React.RefObject<HTMLCanvasElement | null>; smooth?: boolean }) {
  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 size-full"
      style={{ imageRendering: smooth ? 'auto' : 'pixelated' }}
    />
  );
}

/** Why a tool cannot show the screen, with a way out. */
export function CaptureFailed({ reason, onClose }: { reason: string; onClose: () => void }) {
  const t = useT().screen;
  return (
    <div className="fixed inset-0 grid place-items-center bg-black/40" onClick={onClose}>
      <div className="screen-glass max-w-md rounded-2xl p-5 text-sm" onClick={(e) => e.stopPropagation()}>
        <p className="font-medium">{t.errors.title}</p>
        <p className="mt-2 text-zinc-300">{reason === 'permission' ? t.errors.permission : t.errors.failed(reason)}</p>
        <button type="button" onClick={onClose} className="mt-4 rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">
          {t.close}
        </button>
      </div>
    </div>
  );
}
