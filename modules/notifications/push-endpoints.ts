// Push subscriptions of the apps (modules/mobile/mobile-devices.ts) carry the Expo push
// token behind this prefix instead of a Web Push endpoint.
export const EXPO_ENDPOINT = "expo:";
// Apps that registered only with the push relay (no Expo token): the
// endpoint names the device; the relay token itself is stored sealed in
// mobile_push_relay (modules/mobile/mobile-devices.ts).
export const RELAY_ENDPOINT = "relay:";
// Push to the apps goes through Expo's push service (exp.host), which hands
// it to Apple and Google. MOBILE_PUSH=off switches it off for an instance.
export const mobilePushEnabled = () => !/^(0|off|false|no)$/i.test(process.env.MOBILE_PUSH || "");
// How long a call's ring push stays valid (modules/chat/chat-calls.ts ringPushData).
export const RING_TTL_S = 60;
