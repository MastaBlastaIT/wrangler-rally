(() => {
  if (parent === window || !new URLSearchParams(location.search).has('embed')) return;

  document.body.classList.add('game-embed');
  const content = document.querySelector('main');
  const reportHeight = () => {
    const height = Math.ceil(content.getBoundingClientRect().height);
    parent.postMessage({ type: 'wrangler-rally:height', height }, location.origin);
  };
  new ResizeObserver(reportHeight).observe(content);
  window.addEventListener('load', reportHeight, { once: true });
})();
