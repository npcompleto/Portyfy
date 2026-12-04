import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="px-6 py-16 text-center">
      <h1 className="text-3xl font-bold">Pagina non trovata</h1>
      <Link to="/" className="mt-4 inline-block text-accent hover:underline">
        Torna alla home
      </Link>
    </div>
  );
}
