// The sealed widget push token of an installation: cut out of
// ./mobile-devices.ts so the widget push flush (./widget-push-flush.ts)
// can open it without loading the device registration.
import { openSecret } from "@/modules/platform/secrets";

export const widgetTokenAad = (deviceId: string) => `push-widgets:${deviceId}`;
export const openWidgetToken = (deviceId: string, sealed: string) => openSecret(sealed, widgetTokenAad(deviceId));
