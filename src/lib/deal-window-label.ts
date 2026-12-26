export function expiryReasonLabel(reason: string | null | undefined) {
  if (reason === "missed_deadline") return "Missed the upload deadline";
  if (reason === "post_window_passed") return "The post date passed";
  if (reason === "open_videos") return "Marked posted, but another video is still open";
  return "Needs a new date";
}
