// The fixed predicates of study's partial indexes, written into the query
// as SQL literals. PostgreSQL's generic plan of a prepared statement uses a
// partial index only when the query states the index's WHERE itself; as
// parameters (`"suspended" = $3`) the plan cannot know they match.
import { sql } from "drizzle-orm";
import { cardStatesTable } from "./db-schema/card-states";
import { studyPrefsTable } from "./db-schema/study-prefs";

// card_states_due, card_states_user_due: a card that is neither suspended
// nor orphaned.
export const activeCardStates = () => sql`${cardStatesTable.suspended} = 0 and ${cardStatesTable.orphaned_at} is null`;

// study_prefs_reminders: a person's general settings with a reminder time.
export const reminderPrefs = () => sql`${studyPrefsTable.page_id} = '' and ${studyPrefsTable.remind_at} is not null`;
