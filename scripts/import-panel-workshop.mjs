// Rebuild the board's compact, offline model directly from a pinned Workshop commit.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [repo, revision] = process.argv.slice(2);
if (!repo || !/^[a-f0-9]{40}$/.test(revision || ''))
  throw Error('Usage: node scripts/import-panel-workshop.mjs BAAABS_CHECKOUT COMMIT_SHA');
const html = execFileSync(
    'git', ['-C', repo, 'show', revision + ':site/the_build.html'], {encoding: 'utf8', maxBuffer: 8_000_000});
const workshop = JSON.parse(html.match(/^const DATA=(\{.*\});$/m)[1]);
const asset = html.match(/<model-viewer[^>]*\bsrc="([^"?]+\.glb)/)[1];
const glb = readFileSync(join(repo, 'site', asset));
if (glb.toString('ascii',0,4) !== 'glTF' || glb.readUInt32LE(4) !== 2 || glb.toString('ascii',16,20) !== 'JSON')
  throw Error('Expected the generated Workshop glTF 2.0 model');
const scene = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
const nodes = scene.nodes.filter(n => n.extras?.panel_id);
const byId = new Map(nodes.map(n => [n.extras.panel_id, n]));
if (nodes.length !== byId.size || nodes.length !== workshop.panel_count)
  throw Error('Model and register inventory disagree');
const panels = workshop.panels.map(p => {
  const node = byId.get(p.id);
  const materialNames = scene.meshes[node?.mesh]?.primitives.map(primitive => scene.materials[primitive.material]?.name) ?? [];
  const surface = materialNames.find(name => name === p.highlight_material || name?.startsWith(p.highlight_material + '_'));
  if (!surface) throw Error('No matching workshop surface for ' + p.id);
  const geometry =
      [p.vertices_m, p.holes_m, p.folds_m, p.flat_vertices_m, p.flat_holes_m, p.folds_flat_m, p.thickness_in];
  return {
    id: p.id,
    name: p.name,
    surface,
    hash: createHash('sha256').update(JSON.stringify(geometry)).digest('hex'),
    vertices: p.vertices_m,
    holes: p.holes_m
  };
});
if (!panels.length || workshop.panel_count !== panels.length ||
    new Set(panels.map(p => p.id)).size !== panels.length)
  throw Error('Workshop register count or IDs disagree');
const header = {
  revision,
  asset: 'site/' + asset,
  modelSha256: createHash('sha256').update(glb).digest('hex'),
  label: workshop.revision
};
const json = JSON.stringify(header).slice(0, -1) + ',"panels":[\n' +
    panels.map(p => JSON.stringify(p)).join(',\n') + '\n]}\n';
writeFileSync(new URL('../board/build/catalog.json', import.meta.url), json);
