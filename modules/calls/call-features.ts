// The in-call features with server state (calls package): what the call's
// view carries of them and what follows every change of a call
// (modules/calls/store.ts announce). Each lives in a module of its own:
//
//   modules/calls/roles.ts       co-moderators of this call; asking someone to
//                            switch on their microphone or camera
//   modules/calls/captions.ts    live captions through the own Whisper only
//   modules/calls/polls.ts       polls, their results into the minutes or the
//                            conversation at the end
//   modules/calls/history.ts     attendance of meetings, the call log of
//                            conversations with missed calls
//   modules/calls/page-share.ts  "Seite freigeben": a page with a right for
//                            everyone in the call while the share runs
import type { CallRow } from "./store";
import type { CaptionsState } from "./captions";
import type { PollView } from "./poll-results";
import type { PageShareView } from "./page-share";

export type CallExtrasView = {
  // People a moderator made co-moderators of this call.
  coModerators: string[];
  // Live captions switched on (null: off) and whether they could be.
  captions: CaptionsState | null;
  captionsAvailable: boolean;
  polls: PollView[];
  pageShare: PageShareView | null;
};

export async function callExtrasView(row: CallRow): Promise<CallExtrasView> {
  const { coModeratorsOf } = await import("./call-row");
  const { captionsOf, captionsAvailable } = await import("./captions-state");
  const { pollsView } = await import("./poll-results");
  const { pageShareView } = await import("./page-share-state");
  return {
    coModerators: coModeratorsOf(row),
    captions: captionsOf(row),
    captionsAvailable: await captionsAvailable(row),
    polls: await pollsView(row.id),
    pageShare: await pageShareView(row.id),
  };
}

// After every change (someone came or went, the call ended): attendance
// and the call log, a shared page's guests, and at the end the polls'
// results and the share's end.
export async function afterCallChange(row: CallRow, ended: boolean) {
  const { noteCallChange } = await import("./history");
  const { guestsChanged, endPageShare } = await import("./page-share-state");
  const { finishPolls } = await import("./poll-results");
  await noteCallChange(row, ended);
  // The instance's statistics of calls (modules/admin/comms-stats.ts) – counts only.
  await (await import("./call-stats-note")).noteCallChanged(row, ended).catch((error) => console.error("Call statistics", error));
  if (ended) {
    await finishPolls(row);
    await endPageShare(row.id);
  } else await guestsChanged(row.id);
}
