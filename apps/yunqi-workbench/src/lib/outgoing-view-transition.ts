// Captured elements are excluded from native hit testing. Capture the outgoing
// pixels, then let the incoming controls paint and receive normal browser input.
let newestCapture = 0;

export function startOutgoingViewTransition(update: () => void): ViewTransition {
  const capture = ++newestCapture;
  const html = document.documentElement;
  html.dataset.captureOutgoing = '';
  const release = () => {
    if (capture === newestCapture) delete html.dataset.captureOutgoing;
  };
  try {
    const transition = document.startViewTransition(() => { release(); update(); });
    void transition.ready.catch(release);
    return transition;
  } catch (error) {
    release();
    throw error;
  }
}
