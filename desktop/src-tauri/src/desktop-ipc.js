// Tauri 2 Builder::invoke_system replaces the placeholder per process.
// Keep it in the initializer's closure, outside the exposed function body.
;(() => {
  const invokeKey = __INVOKE_KEY__;
  const bridge = window.__TAURI_INTERNALS__;
  Object.defineProperty(bridge, 'postMessage', {
    value({ cmd, callback, error, payload, options }) {
      try {
        // Match Tauri's JSON message transport for both requests and replies.
        // A response channel backed by fetch would add a second trip for objects.
        window.ipc.postMessage(JSON.stringify({
          cmd, callback, error, payload,
          options: { ...options, customProtocolIpcBlocked: true },
          __TAURI_INVOKE_KEY__: invokeKey,
        }));
      } catch {
        bridge.runCallback(error, '本地通信失败');
      }
    },
  });
})();
