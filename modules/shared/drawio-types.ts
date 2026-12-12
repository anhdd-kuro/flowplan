export type DrawioConfig = {
  // Address of draw.io's page, without parameters. The shipped copy's is a
  // path (/drawio/<version>/): the browser completes it with its own
  // origin (resolveDrawioConfig), the server may not know its public one.
  url: string;
  // "" for the shipped copy until resolved: the page's own origin.
  origin: string;
  // The public diagrams.net service (not an own installation).
  external: boolean;
  // The version of the copy Flowplan ships, when it is the one in use.
  bundled?: string;
};
