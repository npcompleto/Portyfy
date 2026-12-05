import { Download, Home, Library, Search } from "lucide-react";
import { NavLink } from "react-router-dom";
import type { User } from "../lib/types";

/** Barra di navigazione in basso (solo su schermi piccoli). */
export default function MobileNav({ user }: { user: User }) {
  const items = [
    { to: "/", label: "Home", icon: Home, end: true },
    { to: "/search", label: "Cerca", icon: Search },
    { to: "/library", label: "La tua libreria", icon: Library },
    ...(user.is_admin ? [{ to: "/downloads", label: "Scarica", icon: Download }] : []),
  ];
  return (
    <nav
      aria-label="Navigazione principale"
      className="flex justify-around bg-gradient-to-t from-black via-black/95 to-black/80 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
    >
      {items.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 px-3 text-[11px] ${isActive ? "text-white" : "text-muted"}`
          }
        >
          <Icon className="h-6 w-6" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
