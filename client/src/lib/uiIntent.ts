/** Intent navigasi ringan antar layar tanpa menambah rute utama baru. */
export type TrackerTab = "referral" | "follow-up";

let requestedTrackerTab: TrackerTab = "referral";

export function requestTrackerTab(tab: TrackerTab): void {
  requestedTrackerTab = tab;
}

export function consumeTrackerTab(): TrackerTab {
  const tab = requestedTrackerTab;
  requestedTrackerTab = "referral";
  return tab;
}
