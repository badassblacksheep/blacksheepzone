// Rebuild the board's compact, offline model directly from a pinned Workshop commit.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const [repo, revision] = process.argv.slice(2);
if (!repo || !/^[a-f0-9]{40}$/.test(revision || ''))
  throw Error('Usage: node scripts/import-panel-workshop.mjs BAAABS_CHECKOUT COMMIT_SHA');
const html = execFileSync(
    'git', ['-C', repo, 'show', revision + ':site/the_build.html'], {encoding: 'utf8', maxBuffer: 8_000_000});
const workshop = JSON.parse(html.match(/^const DATA=(\{.*\});$/m)[1]);
const panels = workshop.panels.map(p => {
  const geometry =
      [p.vertices_m, p.holes_m, p.folds_m, p.flat_vertices_m, p.flat_holes_m, p.folds_flat_m, p.thickness_in];
  return {
    id: p.id,
    name: p.name,
    surface: p.highlight_material,
    hash: createHash('sha256').update(JSON.stringify(geometry)).digest('hex'),
    vertices: p.vertices_m,
    holes: p.holes_m
  };
});
if (!panels.length || workshop.panel_count !== panels.length ||
    new Set(panels.map(p => p.id)).size !== panels.length)
  throw Error('Workshop register count or IDs disagree');
const asset = html.match(/<model-viewer[^>]*\bsrc="([^"?]+\.glb)/)[1];
const header = {
  revision,
  asset: 'site/' + asset,
  label: workshop.revision
};
const json = JSON.stringify(header).slice(0, -1) + ',"panels":[\n' +
    panels.map(p => JSON.stringify(p)).join(',\n') + '\n]}\n';
writeFileSync(new URL('../board/build/catalog.json', import.meta.url), json);
