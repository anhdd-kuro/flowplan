// A multi-select property of a database whose options are the workspace's
// tags (issue #79, modules/databases/tag-fields.ts).
export const isTagField = (field: { type: string; tagOptions?: boolean }) => field.type === "multiselect" && !!field.tagOptions;
