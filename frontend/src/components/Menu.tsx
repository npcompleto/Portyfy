import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface MenuItem {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

/** Menu a comparsa ancorato a un pulsante (in un portale: non viene tagliato dagli scroll). */
export default function Menu({
  label,
  items,
  children,
  className = "",
}: {
  label: string;
  items: MenuItem[];
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const width = 224;
    const height = items.length * 40 + 8;
    const below = r.bottom + height + 8 < window.innerHeight;
    setPos({
      top: below ? r.bottom + 4 : Math.max(8, r.top - height - 4),
      left: Math.min(window.innerWidth - width - 8, Math.max(8, r.right - width)),
    });
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey, true);
    menu.current?.querySelector("button")?.focus();
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, pos]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={className}
      >
        {children}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 w-56 rounded-md bg-elevated p-1 text-sm shadow-xl shadow-black/50"
          >
            {items.map(({ label, icon: Icon, onSelect }) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onSelect();
                }}
                className="flex w-full items-center gap-3 rounded px-3 py-2 text-left hover:bg-white/10 focus:bg-white/10 focus:outline-none"
              >
                {Icon && <Icon className="h-4 w-4 text-muted" />}
                {label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
