// The objects of pgvector's side, by name: a pg_dump backup leaves them
// out (modules/platform/pg-backup.ts) and ensureVectorStore makes them anew
// (modules/platform/vector-store.ts). In a file of their own, with no
// imports, so a backup names them without loading the vector store.
export const VECTOR_TABLE = "ai_embedding_vectors";
export const VECTOR_TRIGGER = "ai_embeddings_vector_sync";
// Its functions, as pg_restore --list names them (a dump may hold them;
// a restore never runs them from there).
export const VECTOR_FUNCTIONS = ["flowplan_floats(bytea)", "flowplan_vector_sync()"];
