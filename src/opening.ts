/** Takes the logo in index.html away once it is drawn. The app has been loading under it all along. */
export function lift(page = document.getElementById('opening')) {
  if (!page) return Promise.resolve();
  const drawn = page.getAnimations?.({ subtree: true }).map(a => a.finished) ?? [];
  return Promise.allSettled(drawn).then(() => {
    page.style.pointerEvents = 'none';
    page.style.opacity = '0';
    setTimeout(() => page.remove(), 400);
  });
}
