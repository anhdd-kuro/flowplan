// What the browser needs of the Flowplan Marketplace: its origin and this
// instance's version (modules/marketplace/marketplace-config.ts sends it in
// the bootstrap; the marketplace dialogs of modules/editor-kit/ui/marketplace.tsx
// and the sign-in receiver read it).
export type MarketplaceClientConfig = { origin: string; version: string };
