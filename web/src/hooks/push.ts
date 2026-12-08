// Task reminders on this device, as state: whether the browser can take a push at all, whether the server offers it (its key
// route), the permission, and this device's subscription. `enable` asks for the permission, subscribes with the server's key
// and hands the subscription over; `disable` takes it off the server and then the browser. The service worker shows the
// notification (sw/sw.ts), and takes a new subscription to the server when the browser rotates it.
// A browser has one subscription, so a device's reminders follow the profile it is on: the server keeps an endpoint under the
// last profile that handed it over, and this browser remembers which that was (lib/push-owner.ts), so a page on another profile
// hands it over once more, and the profile it came from stops getting reminders here. Switching or locking keeps them with the
// person; logging out lets the server forget the device (`releaseReminders`) and keeps the browser's subscription, which the
// next profile opened here takes over, so a device nobody is logged in on gets no one's reminders.
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { deviceLabel, needsHandOver, serverKeyOf, subscriptionOf } from "@/core/push";
import { forgetOwner, keepOwner, readOwner } from "@/lib/push-owner";
import { PROFILE } from "@/lib/profile";
import * as svc from "@/services/push";

/** The server's body for a browser subscription; null when the browser gave one the server can't use. */
const bodyOf = (sub: PushSubscription) => subscriptionOf({ ...sub.toJSON(), label: deviceLabel(navigator.userAgent) });

/** `sub` handed to the server as this page's profile's, and remembered as so: the one way a subscription becomes this profile's. */
async function handOver(sub: PushSubscription): Promise<void> {
  const body = bodyOf(sub);
  if (!body) throw new Error("The browser gave a subscription the server can't use.");
  await svc.subscribe(body);
  await keepOwner(PROFILE);
}

const KEY = ["push-key"] as const, DEVICE = ["push-device"] as const;

/** The browser has what push needs: a service worker, the push manager and notifications (iOS has them only for an installed app). */
export const pushCapable = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** The registered worker, if the app has one running (a dev server has none, an installed build does). */
const registration = () => navigator.serviceWorker.getRegistration();

export type PushState =
  | { kind: "loading" }
  | { kind: "unavailable"; why: string }
  | { kind: "denied" }
  | { kind: "off" }
  | { kind: "on" };

/** Mounted once by the app (root.tsx), inside the profile gate so only a profile the tab has opened takes the reminders. A
 *  subscription here that was last handed over under another profile (or under none: the last one logged out, the first
 *  hand-over never arrived, or it predates profiles) is handed over under this one: this profile's reminders arrive here and the
 *  other's stop. Once per page load, and nothing is sent when the profile is the same. Best effort: offline or a full server
 *  leaves the subscription as it was, and the next load tries again. */
export function useKeepReminders() {
  useEffect(() => {
    if (!pushCapable()) return;
    void (async () => {
      const sub = await (await registration())?.pushManager.getSubscription();
      if (sub && needsHandOver(await readOwner(), PROFILE)) await handOver(sub);
    })().catch(() => undefined);
  }, []);
}

/** Logging out: this device's reminders stop being this profile's. The server forgets the subscription and this browser forgets
 *  whose it was, but the browser keeps it, for the next profile opened here to take over (`useKeepReminders`). Only when it is
 *  this profile's that the browser holds: one another profile took over is not this one's to let go. Rejects when the server
 *  can't be reached: the caller decides how long to wait. */
export async function releaseReminders(): Promise<void> {
  if (!pushCapable()) return;
  const sub = await (await registration())?.pushManager.getSubscription();
  if (!sub || (await readOwner()) !== PROFILE) return;
  await svc.unsubscribe(sub.endpoint);
  await forgetOwner();
}

export function usePush() {
  const qc = useQueryClient();
  const capable = pushCapable();
  const key = useQuery({ queryKey: KEY, queryFn: svc.key, enabled: capable, staleTime: 60_000 });
  const device = useQuery({
    queryKey: DEVICE, enabled: capable,
    queryFn: async () => ({ worker: !!(await registration()), subscribed: !!(await (await registration())?.pushManager.getSubscription()) }),
  });
  const done = () => qc.invalidateQueries({ queryKey: DEVICE });

  const enable = useMutation({
    mutationFn: async () => {
      const bytes = key.data ? serverKeyOf(key.data) : null;
      const reg = await registration();
      if (!bytes || !reg) throw new Error("Reminders aren't available here.");
      if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this app: allow them in the browser's site settings.");
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
      try {
        await handOver(sub);
      } catch (e) {
        await sub.unsubscribe();                         // never half on: a subscription the server doesn't know sends nothing
        throw e;
      }
    },
    onSettled: done,
  });

  const disable = useMutation({
    mutationFn: async () => {
      const sub = await (await registration())?.pushManager.getSubscription();
      if (!sub) return;
      await svc.unsubscribe(sub.endpoint);               // the server first: if it can't be reached, the toggle stays on
      await sub.unsubscribe();
      await forgetOwner();
    },
    onSettled: done,
  });

  const state: PushState = !capable ? { kind: "unavailable", why: "This browser can't show push notifications. On iPhone, add the app to the Home Screen first." }
    : key.isPending || device.isPending ? { kind: "loading" }
    : key.data == null ? { kind: "unavailable", why: key.isError ? "The server can't be reached." : "The server has push off: it has no VAPID key yet." }
    : !device.data?.worker ? { kind: "unavailable", why: "The app's service worker isn't running here: install the app (or open a built one)." }
    : device.data.subscribed ? { kind: "on" }
    : Notification.permission === "denied" ? { kind: "denied" }
    : { kind: "off" };
  return { state, enable, disable, busy: enable.isPending || disable.isPending };
}
