import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { api } from "../lib/api";

export default function LoginPage() {
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ["auth-config"], queryFn: api.authConfig });
  const login = useMutation({
    mutationFn: api.mockLogin,
    onSuccess: (user) => qc.setQueryData(["me"], user),
  });

  return (
    <div className="grid min-h-full place-items-center bg-gradient-to-b from-elevated to-black p-6">
      <div className="w-full max-w-md rounded-xl bg-black/80 p-10 text-center shadow-2xl">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-accent text-2xl text-black">
          ♪
        </div>
        <h1 className="mb-8 text-3xl font-bold">Accedi a Portyfy</h1>

        {config.data?.mode === "kanidm" && (
          <a
            href="/api/auth/login"
            className="block w-full rounded-full bg-accent py-3 font-bold text-black transition hover:scale-[1.02] hover:bg-accent-strong"
          >
            Accedi con Kanidm
          </a>
        )}

        {config.data?.mode === "mock" && (
          <>
            <p className="mb-4 rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
              Modalità sviluppo: autenticazione simulata. Scegli un utente.
            </p>
            <ul className="space-y-2">
              {config.data.mock_users.map((u) => (
                <li key={u.username}>
                  <button
                    type="button"
                    onClick={() => login.mutate(u.username)}
                    disabled={login.isPending}
                    className="flex w-full items-center gap-3 rounded-full border border-white/20 px-4 py-3 text-left font-semibold transition hover:border-white disabled:opacity-50"
                  >
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-sky-600 text-sm">
                      {u.display_name.charAt(0).toUpperCase()}
                    </span>
                    <span className="flex-1">{u.display_name}</span>
                    {u.is_admin && (
                      <span className="flex items-center gap-1 text-xs text-accent">
                        <ShieldCheck className="h-4 w-4" /> admin
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {(login.error || config.error) && (
          <p className="mt-4 text-sm text-red-400">{(login.error ?? config.error)?.message}</p>
        )}
      </div>
    </div>
  );
}
