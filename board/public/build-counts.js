const countsUrl = document.currentScript.dataset.party + '/counts';
async function refresh() {
  try {
    const response = await fetch(countsUrl);
    if (!response.ok) return;
    const {roles} = await response.json();
    for (const {id,open} of roles) {
      const label = document.querySelector('[data-count="' + id + '"]');
      if (label) label.textContent = open ? open + (open === 1 ? ' seat open' : ' seats open') : 'Full';
    }
  } catch { /* Keep the last server counts while disconnected. */ }
}
setInterval(refresh, 20000);
