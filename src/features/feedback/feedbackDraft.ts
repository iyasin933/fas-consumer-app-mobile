let pendingScreenCapture: string | null = null;

export function setFeedbackScreenCapture(uri: string | null) {
  pendingScreenCapture = uri;
}

export function consumeFeedbackScreenCapture() {
  const uri = pendingScreenCapture;
  pendingScreenCapture = null;
  return uri;
}
