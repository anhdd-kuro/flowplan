export type PageRef = {
  id: string;
  title: string;
  icon?: string;
  kind?: string;
  // For "@" in texts (#567): journal days and other names of the page.
  journal_date?: string | null;
  aliases?: string | null;
};
