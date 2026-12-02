import { useEffect, useState } from "react"
import { useAppStore } from "@/stores/appStore"
import { materialCss, readMaterial } from "@/lib/materials"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

/** Follows the `dark` class on <html> (set by the appearance settings). */
function useIsDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"))
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(document.documentElement.classList.contains("dark")))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => obs.disconnect()
  }, [])
  return dark
}

const Toaster = ({ ...props }: ToasterProps) => {
  const dark = useIsDark()
  // Opaque by default: over a conversation or a see-through window, a
  // translucent toast was hard to read. Below 100%, what shows is blurred.
  const opacity = Math.max(40, Math.min(100, useAppStore((s) => s.settings?.terminal?.toastOpacity) ?? 100))
  // What a toast is made of (Settings > Notifications, `lib/materials.ts`):
  // blurred by default, as before.
  const kind = useAppStore((s) => s.settings?.terminal?.toastMaterial) ?? "blur"
  const blur = useAppStore((s) => s.settings?.terminal?.toastBlur) ?? 12
  const material = materialCss(readMaterial({ kind, opacity, blur }), "var(--popover)")

  return (
    <Sonner
      theme={dark ? "dark" : "light"}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-st-done" />,
        info: <InfoIcon className="size-4 text-st-open" />,
        warning: <TriangleAlertIcon className="size-4 text-st-progress" />,
        error: <OctagonXIcon className="size-4 text-st-blocked" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": material?.background ?? "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border-strong)",
          "--border-radius": "var(--radius-md)",
          "--width": "360px",
        } as React.CSSProperties
      }
      // A toast on top sits under the title bar, not over the window
      // controls; the other sides keep sonner's 24px.
      offset={{ top: "calc(var(--titlebar-h) + 12px)" }}
      toastOptions={{
        style: { backdropFilter: material?.filter, WebkitBackdropFilter: material?.filter },
        classNames: {
          toast: "cn-toast shadow-pop! font-sans! text-[13px]!",
          description: "text-muted-foreground!",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
