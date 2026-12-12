export type CollectionInfo = {
  id: string;
  name: string;
  icon: string;
  query: string;
  shared: boolean;
  // Made by the reader.
  mine: boolean;
  // May change and delete it.
  canEdit: boolean;
  ownerName: string;
};
