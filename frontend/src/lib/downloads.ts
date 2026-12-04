import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "./api";
import type { DownloadJob } from "./types";

export const ACTIVE_STATUSES = ["queued", "downloading", "converting", "tagging"] as const;

export const isActive = (j: DownloadJob) =>
  (ACTIVE_STATUSES as readonly string[]).includes(j.status);

/**
 * Elenco dei download aggiornato in tempo reale tramite Server-Sent Events.
 * Quando un download termina, ricarica i dati della libreria.
 */
export function useDownloads(enabled: boolean) {
  const qc = useQueryClient();
  const done = useRef<Set<number> | null>(null);

  const query = useQuery({
    queryKey: ["downloads"],
    queryFn: api.downloads,
    enabled,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!enabled) return;
    const source = new EventSource("/api/downloads/events");
    source.addEventListener("jobs", (e) => {
      const jobs: DownloadJob[] = JSON.parse((e as MessageEvent).data);
      qc.setQueryData(["downloads"], jobs);
      const finished = new Set(jobs.filter((j) => j.status === "done").map((j) => j.id));
      if (done.current && [...finished].some((id) => !done.current!.has(id))) {
        for (const key of ["albums", "album", "artists", "artist", "tracks", "search"]) {
          qc.invalidateQueries({ queryKey: [key] });
        }
        qc.invalidateQueries({ queryKey: ["library-status"] });
      }
      done.current = finished;
    });
    return () => source.close();
  }, [enabled, qc]);

  return query;
}
