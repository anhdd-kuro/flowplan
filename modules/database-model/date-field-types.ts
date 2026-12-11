import type { Field } from "@/modules/shared/types";

export const isTimestampType = (type: Field["type"]) => type === "created_at" || type === "updated_at";

export const isDateFieldType = (type: Field["type"] | undefined) => type === "date" || (type !== undefined && isTimestampType(type));
