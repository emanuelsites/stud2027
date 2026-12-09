(() => {
  const dialog = document.getElementById('embryo-promo-dialog');
  if (!(dialog instanceof HTMLDialogElement) || dialog.open) return;

  dialog.querySelector('[data-promo-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });

  if (typeof dialog.showModal === 'function') dialog.showModal();
})();
