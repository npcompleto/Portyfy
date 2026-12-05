import { Plus, X } from "lucide-react";
import type { RuleField, RuleOp, SmartRule, SmartRules } from "../../lib/types";
import { fieldClass } from "../Modal";

type FieldDef = { label: string; kind: "text" | "number" | "bool"; ops: [RuleOp, string][]; unit?: string };

export const FIELDS: Record<RuleField, FieldDef> = {
  title: { label: "Titolo", kind: "text", ops: TEXT_OPS() },
  artist: { label: "Artista", kind: "text", ops: TEXT_OPS() },
  album: { label: "Album", kind: "text", ops: TEXT_OPS() },
  genre: { label: "Genere", kind: "text", ops: TEXT_OPS() },
  year: { label: "Anno", kind: "number", ops: [["is", "è"], ["gte", "dal"], ["lte", "fino al"]] },
  added_days: {
    label: "Aggiunto",
    kind: "number",
    unit: "giorni",
    ops: [["lte", "negli ultimi"], ["gte", "da più di"]],
  },
  plays: {
    label: "Ascolti",
    kind: "number",
    unit: "volte",
    ops: [["gte", "almeno"], ["lte", "al massimo"], ["is", "esattamente"]],
  },
  last_played_days: {
    label: "Ultimo ascolto",
    kind: "number",
    unit: "giorni",
    ops: [["gte", "non negli ultimi"], ["lte", "negli ultimi"]],
  },
  liked: { label: "Mi piace", kind: "bool", ops: [["is", "è"]] },
};

function TEXT_OPS(): [RuleOp, string][] {
  return [
    ["contains", "contiene"],
    ["not_contains", "non contiene"],
    ["is", "è"],
    ["is_not", "non è"],
  ];
}

export const SORTS: [SmartRules["sort"], string][] = [
  ["random", "Casuale"],
  ["recent", "Aggiunti di recente"],
  ["plays", "Più ascoltati"],
  ["title", "Titolo"],
  ["artist", "Artista"],
  ["year", "Anno"],
];

export const PRESETS: { name: string; description: string; rules: SmartRules }[] = [
  {
    name: "I più ascoltati",
    description: "I brani che hai ascoltato di più",
    rules: { match: "all", rules: [{ field: "plays", op: "gte", value: 3 }], sort: "plays", limit: 50 },
  },
  {
    name: "Aggiunti di recente",
    description: "Brani arrivati in libreria nell'ultimo mese",
    rules: { match: "all", rules: [{ field: "added_days", op: "lte", value: 30 }], sort: "recent", limit: 100 },
  },
  {
    name: "Da scoprire",
    description: "Brani che non hai mai ascoltato",
    rules: { match: "all", rules: [{ field: "plays", op: "is", value: 0 }], sort: "random", limit: 50 },
  },
  {
    name: "Riscoperte",
    description: "Brani che ti piacciono ma non ascolti da un po'",
    rules: {
      match: "all",
      rules: [
        { field: "liked", op: "is", value: true },
        { field: "last_played_days", op: "gte", value: 60 },
      ],
      sort: "random",
      limit: 50,
    },
  },
];

function defaultRule(field: RuleField): SmartRule {
  const def = FIELDS[field];
  return {
    field,
    op: def.ops[0][0],
    value: def.kind === "bool" ? true : def.kind === "number" ? (field === "year" ? 2000 : 30) : "",
  };
}

export function isValid(rules: SmartRules): boolean {
  return (
    rules.rules.length > 0 &&
    rules.rules.every((r) =>
      FIELDS[r.field].kind === "text" ? String(r.value).trim() !== "" : r.value !== "",
    )
  );
}

export default function SmartRulesEditor({
  value,
  onChange,
}: {
  value: SmartRules;
  onChange: (v: SmartRules) => void;
}) {
  const setRule = (i: number, rule: SmartRule) =>
    onChange({ ...value, rules: value.rules.map((r, j) => (j === i ? rule : r)) });
  const select = `${fieldClass} w-auto`;

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2">
        Includi i brani che rispettano
        <select
          aria-label="Combinazione delle regole"
          value={value.match}
          onChange={(e) => onChange({ ...value, match: e.target.value as SmartRules["match"] })}
          className={select}
        >
          <option value="all">tutte le regole</option>
          <option value="any">almeno una regola</option>
        </select>
      </div>
      <ul className="space-y-2">
        {value.rules.map((r, i) => {
          const def = FIELDS[r.field];
          return (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <select
                aria-label={`Campo della regola ${i + 1}`}
                value={r.field}
                onChange={(e) => setRule(i, defaultRule(e.target.value as RuleField))}
                className={select}
              >
                {Object.entries(FIELDS).map(([k, f]) => (
                  <option key={k} value={k}>
                    {f.label}
                  </option>
                ))}
              </select>
              {def.kind !== "bool" && (
                <select
                  aria-label={`Condizione della regola ${i + 1}`}
                  value={r.op}
                  onChange={(e) => setRule(i, { ...r, op: e.target.value as RuleOp })}
                  className={select}
                >
                  {def.ops.map(([op, label]) => (
                    <option key={op} value={op}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
              {def.kind === "bool" ? (
                <select
                  aria-label={`Valore della regola ${i + 1}`}
                  value={r.value ? "true" : "false"}
                  onChange={(e) => setRule(i, { ...r, value: e.target.value === "true" })}
                  className={select}
                >
                  <option value="true">sì</option>
                  <option value="false">no</option>
                </select>
              ) : (
                <input
                  aria-label={`Valore della regola ${i + 1}`}
                  type={def.kind === "number" ? "number" : "text"}
                  min={def.kind === "number" ? 0 : undefined}
                  value={String(r.value)}
                  onChange={(e) =>
                    setRule(i, {
                      ...r,
                      value:
                        def.kind === "number"
                          ? e.target.value === ""
                            ? ""
                            : Number(e.target.value)
                          : e.target.value,
                    })
                  }
                  className={`${fieldClass} ${def.kind === "number" ? "w-24" : "min-w-32 flex-1"}`}
                />
              )}
              {def.unit && <span className="text-muted">{def.unit}</span>}
              <button
                type="button"
                aria-label={`Rimuovi regola ${i + 1}`}
                disabled={value.rules.length === 1}
                onClick={() => onChange({ ...value, rules: value.rules.filter((_, j) => j !== i) })}
                className="ml-auto text-muted hover:text-white disabled:opacity-30"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={() => onChange({ ...value, rules: [...value.rules, defaultRule("artist")] })}
        disabled={value.rules.length >= 20}
        className="flex items-center gap-1 text-sm font-semibold text-muted hover:text-white"
      >
        <Plus className="h-4 w-4" /> Aggiungi regola
      </button>
      <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
        Ordina per
        <select
          aria-label="Ordinamento"
          value={value.sort}
          onChange={(e) => onChange({ ...value, sort: e.target.value as SmartRules["sort"] })}
          className={select}
        >
          {SORTS.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        e mostra al massimo
        <input
          aria-label="Numero massimo di brani"
          type="number"
          min={1}
          max={2000}
          value={value.limit ?? ""}
          placeholder="tutti"
          onChange={(e) =>
            onChange({ ...value, limit: e.target.value ? Number(e.target.value) : null })
          }
          className={`${fieldClass} w-24`}
        />
        brani
      </div>
    </div>
  );
}
