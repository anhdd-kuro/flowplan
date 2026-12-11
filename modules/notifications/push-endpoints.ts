// Push subscriptions of the apps (modules/mobile/mobile-devices.ts) carry the Expo push
// token behind this prefix instead of a Web Push endpoint.
export const EXPO_ENDPOINT = "expo:";
// Apps that registered only with the push relay (no Expo token): the
// endpoint names the device; the relay token itself is stored sealed in
// mobile_push_relay (modules/mobile/mobile-devices.ts).
export const RELAY_ENDPOINT = "relay:";
