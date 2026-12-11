import type { Field } from "@/modules/shared/types";
import { formulaReferences } from "@/modules/shared/formula";
import { publicHiddenFieldIds, readRestricted } from "./field-access";

// Properties with a read rule are never public (modules/record-access/field-access.ts).
export const publicField = (f: Field) =>
  !readRestricted(f) &&
  ![
    "person",
    "created_by",
    "updated_by",
    "relation",
    "files",
    "formula",
    "rollup",
  ].includes(f.type);
// Properties a publication may show. Formulas count when every property
// they read is public as well (no relations, people or dynamic prop()).
// Never one the field rules hide from public readers (an AI, progress or
// time property that reads a property with a read rule).
export function publicFieldIds(fields: Field[]) {
  const hiddenByRule = publicHiddenFieldIds(fields);
  const result = new Map<string, boolean>();
  const visit = (field: Field, trail: Set<string>): boolean => {
    if (result.has(field.id)) return result.get(field.id)!;
    let ok: boolean;
    if (field.type !== "formula") ok = publicField(field);
    else if (trail.has(field.id)) ok = false;
    else {
      const refs = formulaReferences(field.formula || "");
      const next = new Set(trail).add(field.id);
      ok =
        !!refs &&
        !refs.dynamic &&
        refs.names.every((name) => {
          const target =
            fields.find((f) => f.id === name) ||
            fields.findLast((f) => f.name === name);
          return !!target && visit(target, next);
        });
    }
    result.set(field.id, ok);
    return ok;
  };
  return new Set(fields.filter((f) => !hiddenByRule.has(f.id) && visit(f, new Set())).map((f) => f.id));
}
export const publicFieldsOf = (fields: Field[]) => {
  const ids = publicFieldIds(fields);
  return (field: Field) => ids.has(field.id);
};
