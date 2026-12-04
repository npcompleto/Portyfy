export function PageSection({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="px-6 pb-8">
      {title && <h2 className="mb-4 text-2xl font-bold">{title}</h2>}
      {children}
    </section>
  );
}

export function Loading() {
  return <p className="px-6 py-8 text-muted">Caricamento…</p>;
}

export function ErrorMessage({ error }: { error: Error }) {
  return <p className="px-6 py-8 text-red-400">Errore: {error.message}</p>;
}

export function EmptyLibrary() {
  return (
    <div className="px-6 py-16 text-center text-muted">
      <p className="text-lg font-semibold text-white">La libreria è vuota</p>
      <p className="mt-2">
        Copia i tuoi file musicali nella cartella configurata e premi “Aggiorna libreria”.
      </p>
    </div>
  );
}
