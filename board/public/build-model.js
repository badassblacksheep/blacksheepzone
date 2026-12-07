// Draw the workshop's own 3-D panel rings in a depth-sorted orthographic view.
async function loadModel(host) {
  const canvas = host.querySelector('canvas'), context = canvas.getContext('2d');
  const status = host.querySelector('.model-status'), controls = host.querySelector('.model-tools');
  const rev = encodeURIComponent(host.dataset.revision);
  if (!context) return;
  const responses =
      await Promise.all(['geometry', 'progress'].map(kind => fetch('/build/' + kind + '?rev=' + rev)));
  if (responses.some(r => !r.ok)) throw Error('Model unavailable');
  const [mesh, progress] = await Promise.all(responses.map(r => r.json()));
  const selected = new Set(host.dataset.panels.split(' '));
  const finished = new Set(progress.panels.filter(p => p.finished).map(p => p.id));
  let yaw = -0.28, pitch = 0.20, shapes = [], drag = null;
  function draw() {
    const width = Math.max(240, Math.round(canvas.clientWidth)), height = Math.round(width * 0.44);
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = Math.cos(yaw), sn = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const faces = mesh.panels
                      .map(p => {
                        const rings = p.rings.map(r => r.map(([x, y, z]) => {
                          const depth = x * sn + y * cs;
                          return [x * cs - y * sn, -z * cp + depth * sp, depth * cp + z * sp];
                        }));
                        return {id: p.id, rings, depth: rings[0].reduce((s, v) => s + v[2], 0) / rings[0].length};
                      })
                      .sort((a, b) => a.depth - b.depth);
    const points = faces.flatMap(f => f.rings[0]), xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    const scale = Math.min(width * .92 / (right - left), height * .86 / (bottom - top));
    shapes = faces.map(f => {
      const path = new Path2D();
      for (const ring of f.rings) {
        ring.forEach(
            ([x, y], i) => path[i ? 'lineTo' : 'moveTo'](
                (x - (left + right) / 2) * scale + width / 2, (y - (top + bottom) / 2) * scale + height / 2));
        path.closePath();
      }
      const light = Math.round(Math.min(83, Math.max(32, 55 + f.depth * 5)));
      context.fillStyle = finished.has(f.id) ? '#599e88' : `rgb(${light},${light - 5},${light + 10})`;
      context.fill(path, 'evenodd');
      context.strokeStyle = selected.has(f.id) || f.id === host.dataset.focus ? '#e3ff74' : '#b4a6be';
      context.lineWidth = selected.has(f.id) || f.id === host.dataset.focus ? 2.8 : 0.7;
      context.stroke(path);
      return {id: f.id, path};
    });
  }
  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    // isPointInPath takes coordinates in backing-store pixels.
    const x = (event.clientX - rect.left) * canvas.width / rect.width;
    const y = (event.clientY - rect.top) * canvas.height / rect.height;
    const hit = shapes.findLast(f => context.isPointInPath(f.path, x, y, 'evenodd'));
    if (hit) location.assign('/build/panels/' + encodeURIComponent(hit.id) + '?rev=' + rev);
  }
  canvas.addEventListener('pointerdown', e => {
    drag = {x: e.clientX, y: e.clientY, yaw, pitch, moved: false};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) {
      yaw = drag.yaw + dx * .009;
      pitch = Math.max(-1.45, Math.min(1.45, drag.pitch + dy * .008));
      draw();
    }
  });
  canvas.addEventListener('pointerup', e => {
    if (drag && !drag.moved) pick(e);
    drag = null;
  });
  canvas.addEventListener('pointercancel', () => {
    drag = null;
  });
  controls.addEventListener('click', e => {
    if (e.target.dataset.turn) {
      yaw += Number(e.target.dataset.turn) * Math.PI / 4;
      draw();
    }
  });
  canvas.hidden = false;
  controls.hidden = false;
  status.textContent = 'Drag to rotate. Select a panel to see its work parties.';
  new ResizeObserver(draw).observe(host);
  draw();
}
for (const host of document.querySelectorAll('.build-model')) {
  if (host.dataset.loaded) continue;
  host.dataset.loaded = '1';
  loadModel(host).catch(() => {
    host.querySelector('.model-status').textContent =
        'Model unavailable. Panel links and signups are available below.';
  });
}
