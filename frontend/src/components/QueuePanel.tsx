import { GripVertical, X } from "lucide-react";
import { useState } from "react";
import { usePlayer } from "../lib/player";
import type { Track } from "../lib/types";
import Cover from "./Cover";

function Row({ track, active, onPlay }: { track: Track; active?: boolean; onPlay: () => void }) {
  return (
    <button
      type="button"
      onDoubleClick={onPlay}
      onClick={onPlay}
      className="flex min-w-0 flex-1 items-center gap-3 text-left"
    >
      <Cover src={track.cover_url} alt="" className="h-10 w-10 shrink-0" />
      <div className="min-w-0">
        <div className={`truncate text-sm ${active ? "text-accent" : ""}`}>{track.title}</div>
        <div className="truncate text-xs text-muted">{track.artist.name}</div>
      </div>
    </button>
  );
}

export default function QueuePanel() {
  const { queue, index, jumpTo, removeAt, move, clearUpcoming, toggleQueue } = usePlayer();
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const current = queue[index];
  const upcoming = queue.map((t, i) => ({ t, i })).slice(index + 1);

  return (
    <aside className="fixed inset-0 z-50 flex flex-col bg-bg md:static md:z-auto md:w-80 md:shrink-0 md:rounded-lg">
      <div className="flex items-center justify-between p-4">
        <h2 className="font-bold">Coda</h2>
        <button type="button" aria-label="Chiudi coda" onClick={toggleQueue}>
          <X className="h-5 w-5 text-muted hover:text-white" />
        </button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-2 pb-4">
        {current ? (
          <section>
            <h3 className="px-2 pb-2 text-sm font-semibold">In riproduzione</h3>
            <div className="flex items-center rounded-md p-2">
              <Row track={current} active onPlay={() => {}} />
            </div>
          </section>
        ) : (
          <p className="px-2 text-sm text-muted">La coda è vuota.</p>
        )}
        {upcoming.length > 0 && (
          <section>
            <div className="flex items-center justify-between px-2 pb-2">
              <h3 className="text-sm font-semibold">Prossimi</h3>
              <button
                type="button"
                onClick={clearUpcoming}
                className="text-xs font-semibold text-muted hover:text-white"
              >
                Svuota
              </button>
            </div>
            <ol>
              {upcoming.map(({ t, i }) => (
                <li
                  key={`${t.id}-${i}`}
                  draggable
                  onDragStart={() => setDragFrom(i)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(i);
                  }}
                  onDragEnd={() => {
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  onDrop={() => {
                    if (dragFrom != null) move(dragFrom, i);
                    setDragFrom(null);
                    setDragOver(null);
                  }}
                  className={`group flex items-center gap-1 rounded-md p-2 hover:bg-white/10 ${
                    dragOver === i && dragFrom !== i ? "border-t-2 border-accent" : ""
                  }`}
                >
                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted opacity-0 group-hover:opacity-100" />
                  <Row track={t} onPlay={() => jumpTo(i)} />
                  <button
                    type="button"
                    aria-label={`Rimuovi ${t.title} dalla coda`}
                    onClick={() => removeAt(i)}
                    className="text-muted opacity-0 group-hover:opacity-100 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </aside>
  );
}
