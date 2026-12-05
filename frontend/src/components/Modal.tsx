import { X } from "lucide-react";
import { useEffect, useRef } from "react";

export default function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("input, textarea, select, button")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[90vh] w-full overflow-y-auto rounded-xl bg-elevated p-6 shadow-2xl ${
          wide ? "max-w-3xl" : "max-w-md"
        }`}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-2xl font-bold">{title}</h2>
          <button type="button" aria-label="Chiudi" onClick={onClose}
            className="text-muted hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** stile dei campi senza larghezza, da combinare con w-* */
export const fieldClass =
  "rounded-md bg-white/10 px-3 py-2 text-sm text-white placeholder:text-muted focus:ring-2 focus:ring-white focus:outline-none";
export const inputClass = `w-full ${fieldClass}`;
export const primaryBtn =
  "rounded-full bg-white px-6 py-2 text-sm font-bold text-black transition hover:scale-[1.02] disabled:opacity-50";
export const secondaryBtn =
  "rounded-full border border-white/40 px-5 py-2 text-sm font-bold transition hover:border-white disabled:opacity-50";
