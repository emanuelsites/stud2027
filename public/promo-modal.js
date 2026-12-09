(() => {
  const dialog = document.getElementById('embryo-promo-dialog');
  if (!(dialog instanceof HTMLDialogElement) || dialog.open) return;

  const shownKey = 'studpb-foals-promo-seen-v1';
  try {
    if (window.localStorage.getItem(shownKey)) return;
  } catch {
    // Storage can be unavailable in private or restricted browsing contexts.
  }

  dialog.querySelector('[data-promo-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });

  if (typeof dialog.showModal === 'function') {
    try {
      window.localStorage.setItem(shownKey, '1');
    } catch {
      // Keep the modal usable even when this browser blocks storage.
    }
    dialog.showModal();
  }
})();
