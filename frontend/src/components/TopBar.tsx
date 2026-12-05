import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, LogOut, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { usePlayer } from "../lib/player";
import { snapshot } from "../lib/playerSync";
import type { User } from "../lib/types";

export default function TopBar({ user }: { user: User }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const logout = useMutation({
    mutationFn: async () => {
      // salva coda e posizione finché la sessione è ancora valida
      await api.savePlayerState(snapshot()).catch(() => {});
      await api.logout();
    },
    onSuccess: () => {
      usePlayer.setState({ queue: [], original: null, index: -1, isPlaying: false });
      qc.clear();
      window.location.assign("/");
    },
  });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const initial = user.display_name.charAt(0).toUpperCase();
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between bg-bg/80 px-6 py-3 backdrop-blur">
      <div className="flex gap-2">
        <button
          type="button"
          aria-label="Indietro"
          onClick={() => navigate(-1)}
          className="grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white hover:bg-black"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label="Avanti"
          onClick={() => navigate(1)}
          className="grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white hover:bg-black"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label="Menu utente"
          aria-expanded={open}
          className="flex items-center gap-2 rounded-full bg-black/60 p-1 pr-3 font-semibold hover:bg-black"
        >
          <span className="grid h-7 w-7 place-items-center rounded-full bg-sky-600 text-sm">
            {initial}
          </span>
          <span className="text-sm">{user.display_name}</span>
        </button>
        {open && (
          <div className="absolute right-0 mt-2 w-56 rounded-md bg-elevated p-1 shadow-xl shadow-black/50">
            <div className="px-3 py-2 text-xs text-muted">
              {user.email ?? user.username}
              {user.is_admin && (
                <span className="mt-1 flex items-center gap-1 text-accent">
                  <ShieldCheck className="h-3.5 w-3.5" /> Amministratore
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => logout.mutate()}
              className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-white/10"
            >
              <LogOut className="h-4 w-4" /> Esci
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
