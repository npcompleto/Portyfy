import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** Utente corrente (già caricato da App). */
export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: api.me, staleTime: Infinity }).data;
}
