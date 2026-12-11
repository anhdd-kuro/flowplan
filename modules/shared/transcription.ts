export const MAX_RECORDING_MINUTES = 120;
export const TRANSCRIBE_MAX_SECONDS = MAX_RECORDING_MINUTES * 60;

export type TranscriptSegment = {
  start: number;
  end: number;
  text: string;
  speaker?: string;
  // What the service says about it (verbose_json), for the hallucination
  // filter (modules/meetings/meeting-core.ts markHallucinations).
  noSpeechProb?: number;
  avgLogprob?: number;
  compressionRatio?: number;
  // A silence phrase or a repetition the recogniser made up.
  hallucination?: boolean;
};
export type Transcript = {
  text: string;
  // Empty when the service only returns text.
  segments: TranscriptSegment[];
  duration?: number;
  // The service separated speakers (diarization).
  speakers: boolean;
};

export type TranscriptionQuotaView = {
  month: string;
  minutes: number;
  usedSeconds: number;
  leftSeconds: number | null;
  recordingMaxSeconds: number;
  live: boolean;
  admin: boolean;
  resetAt: number;
};
