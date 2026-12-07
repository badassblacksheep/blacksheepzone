const countsUrl = document.currentScript.dataset.party + '/counts';
async function refresh() {
  try {
    const response = await fetch(countsUrl);
    if (!response.ok) return;
    const {open: takingSignups, roles} = await response.json();
    if (!takingSignups || roles.length !== document.querySelectorAll('[data-count]').length) {
      location.reload();
      return;
    }
    for (const {id, open} of roles) {
      const label = document.querySelector('[data-count="' + id + '"]');
      const button = document.querySelector('[data-claim="' + id + '"]');
      if (button) button.disabled = !open;
      if (label) label.textContent = open ? open + (open === 1 ? ' seat open' : ' seats open') : 'Full';
    }
  } catch { /* Keep the last server counts while disconnected. */
  }
}
setInterval(refresh, 20000);
