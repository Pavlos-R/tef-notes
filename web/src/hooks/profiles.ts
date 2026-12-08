// The server's profiles as last read here (lib/profile.ts), following every change: the gate, the corner menu, Settings.
import { useSyncExternalStore } from "react";
import { knownProfiles, watchProfiles } from "@/lib/profile";

export const useProfiles = () => useSyncExternalStore(watchProfiles, knownProfiles);
