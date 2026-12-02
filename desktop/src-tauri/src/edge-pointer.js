(() => {
  const root = document.documentElement;
  // Hold a docked window while its foreground WebView is accepting text or a
  // confirmation. Releasing the field gives an outside pointer its normal delay.
  let lastEditing;
  function syncEditing() {
    const active = document.activeElement;
    const editing = document.hasFocus() && active instanceof Element &&
      (!!active.closest('textarea, [role="textbox"], [contenteditable="true"], dialog[open], [role="alertdialog"], :popover-open, [data-confirming="true"]') ||
       (active instanceof HTMLInputElement && /^(text|number|date|time|search|tel|email|url|password)$/.test(active.type)));
    if (editing === lastEditing) return;
    lastEditing = editing;
    window.__TAURI__.core.invoke('edge_editing_changed', { editing }).catch(() => {});
  }
  // Focus can move between two inputs within a single dispatch.
  const scheduleSync = () => queueMicrotask(syncEditing);
  document.addEventListener('focusin', scheduleSync);
  document.addEventListener('focusout', scheduleSync);
  document.addEventListener('toggle', scheduleSync, true);
  window.addEventListener('focus', scheduleSync);
  window.addEventListener('blur', scheduleSync);
  syncEditing();

  const notify = (event, entered) => {
    if (event.pointerType !== 'mouse') return;
    window.__TAURI__.core.invoke('edge_pointer_boundary', { entered }).catch(() => {});
  };
  root.addEventListener('pointerenter', event => notify(event, true));
  root.addEventListener('pointerleave', event => notify(event, false));
  root.addEventListener('lostpointercapture', event => {
    if (event.pointerType !== 'mouse') return;
    const inside = event.clientX >= 0 && event.clientX < innerWidth
      && event.clientY >= 0 && event.clientY < innerHeight;
    notify(event, inside);
  });
})();
