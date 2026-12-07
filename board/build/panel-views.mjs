import {esc} from '../views.mjs';
import {box, form, page, partyUrl} from './views.mjs';
import {now} from '../store.mjs';

export const panelUrl = (id, rev) =>
    '/build/panels/' + encodeURIComponent(id) + (rev ? '?rev=' + encodeURIComponent(rev) : '');
const workshop = id => 'https://baaabs.org/the_build.html#' + encodeURIComponent(id);
const label = p => p.finished ? 'Finished' : 'Unfinished';
const option = p => `<option value="${esc(p.id)}">${esc(p.id)} · ${esc(p.name)}</option>`;
const panelLinks = rows =>
    rows.map(
            r => `<li><a href="${panelUrl(r.panel, r.revision)}">${esc(r.panel)}</a> · ${
                esc(r.outcome ??
                    'Assigned')} · <span class="meta">Revision ${esc(r.revision.slice(0, 8))}</span></li>`)
        .join('');

function model(revision, selected = [], focus = '') {
  if (!revision) return '<p>Panel geometry is currently unavailable.</p>';
  return `<div class="build-model" data-revision="${esc(revision)}" data-panels="${
      esc(selected.join(' '))}" data-focus="${esc(focus)}">
    <canvas hidden width="900" height="360" aria-label="Rotatable BAAABS panel model. Each surface is also linked in the panel list."></canvas>
    <div class="model-tools" hidden><button type="button" data-turn="-1" aria-label="Rotate left">↶</button>
    <button type="button" data-turn="1" aria-label="Rotate right">↷</button>
    <span class="model-selected">Outlined · Selected</span> <span class="model-finished">Filled · Finished</span></div>
    <p class="model-status">Browse panel IDs below to see the work on each surface.</p></div><script defer src="/build-model.js"></script>`;
}
export function overview(data) {
  const {revision, panels} = data;
  return box(
      'Panel workshop',
      `<p>${panels.filter(p => p.finished).length} of ${panels.length} panels finished cutting and deburring.</p>
    ${model(revision)}<p><a href="/build/panels">Browse all ${panels.length} panels →</a></p>`);
}
export function panelIndex(member, data) {
  return page(
      member, 'Panel register',
      `<p><a href="/build">← Work parties</a></p><h1>Panel register</h1>
    <p>${data.panels.length} panels · Revision ${esc(data.revision?.slice(0, 8))}</p>
    <ul class="panel-register">${
          data.panels
              .map(p => `<li><a href="${panelUrl(p.id)}">${esc(p.id)}</a> · ${esc(p.name)} · ${label(p)}
    ${p.event ? ` · <a href="${partyUrl(p.event.id)}">${esc(p.event.title)}</a>` : ''}</li>`)
              .join('')}</ul>`);
}
export function panelPage(member, p, revision) {
  const work = p.event ? `<p>Upcoming party · <a href="${partyUrl(p.event.id)}">${esc(p.event.title)}</a></p>` :
                         '<p>No upcoming party assigned.</p>';
  return page(
      member, p.id,
      `<p><a href="/build/panels">← Panel register</a></p><h1>${esc(p.id)}</h1>
    <p>${esc(p.name)} · Revision ${esc(revision.slice(0, 8))}</p><p>Cut and deburr · <strong>${
          label(p)}</strong></p>${work}
    <p><a href="${workshop(p.id)}">Open ${esc(p.id)} in the BAAABS Panel Workshop ↗</a></p>${
          model(revision, [], p.id)}`);
}

export function partyPanels(p, rows, progress, photo, owner) {
  const url = partyUrl(p.id), groups = Map.groupBy(rows, r => r.revision);
  const publicPart = rows.length ?
      box('Assigned panels',
          Array.from(groups, ([rev, group]) => model(rev, group.map(r => r.panel))).join('') + '<ul>' +
              panelLinks(rows) + '</ul>') :
      '<p>This work party has no panel assignments.</p>';
  const media = photo && (owner || photo.published) ?
      `<figure class="recap-photo"><img src="${url}/photo" alt="${esc(photo.caption)}"><figcaption>${
          esc(photo.caption)}${photo.published ? '' : ' · Private preview'}</figcaption></figure>` :
      '';
  let controls = '';
  if (owner && p.state === 'draft') {
    const used = new Set(rows.map(r => r.panel));
    const choices = progress.panels.filter(r => !r.finished && !r.event && !used.has(r.id));
    if (choices.length)
      controls += form(
          url + '/assign',
          `<label>Panels to assign<select name="panel" multiple required>${
              choices.map(option).join('')}</select></label>`,
          'Assign selected panels');
    if (rows.length)
      controls += form(
          url + '/unassign',
          `<label>Assignments to remove<select name="panel" multiple required>${
              rows.map(r => option({id: r.panel, name: r.name})).join('')}</select></label>`,
          'Remove selected panels');
  }
  if (owner && p.state === 'published' && p.starts <= now())
    controls += form(
        url + '/close',
        rows.map(
                r => `<label>${esc(r.panel)} · cut and deburr<select name="outcome-${
                    esc(r.panel)}" required><option value="">Choose outcome</option><option value="finished">Finished</option><option value="unfinished">Unfinished</option></select></label>`)
            .join(''),
        'Record results and close party');
  if (owner && p.state === 'closed') {
    controls += `<form action="${
        url}/photo" method="post" enctype="multipart/form-data"><label>Shop photo (JPEG, up to 8 MiB)<input type="file" name="photo" accept="image/jpeg" required></label>
      <label>Describe the photo for the recap<textarea name="caption" required maxlength="400"></textarea></label><button>Save private preview</button></form>`;
    if (photo && !photo.published)
      controls += form(
          url + '/publish-photo', `<input type="hidden" name="version" value="${esc(photo.version)}">`,
          'Publish recap photo');
  }
  return {public: publicPart + media, organizer: controls};
}

export function organizerQueue(carry, drafts, reviews) {
  const carryForm = carry.length && drafts.length ?
      form(
          '/build/carry',
          `<label>Unfinished panels<select name="panel" multiple required>${
              carry.map(option).join('')}</select></label>
    <label>Next draft<select name="draft">${
              drafts.map(d => `<option value="${d.id}">${esc(d.title)}</option>`).join('')}</select></label>`,
          'Attach to draft') :
      carry.length ? `<p>${
                         carry.map(p => esc(p.id))
                             .join(', ')} · <a href="/build/new">Create a draft</a> to schedule these panels.</p>` :
                     '<p>No unfinished panels awaiting another session.</p>';
  const review = reviews.length ?
      box('Catalog changes to review',
          `<p>Check these changes against the workshop. Acknowledging a change keeps prior outcomes on their original geometry.</p><ul>${
              reviews
                  .map(
                      r => `<li><a href="${panelUrl(r.panel, r.previous)}">${esc(r.panel)}</a> · ${
                          esc(r.reason)} · ${esc(r.previous.slice(0, 8))} → ${esc(r.revision.slice(0, 8))}${
                          form(
                              '/build/review',
                              ['previous', 'revision', 'panel']
                                  .map(k => `<input type="hidden" name="${k}" value="${esc(r[k])}">`)
                                  .join(''),
                              'Acknowledge change')}</li>`)
                  .join('')}</ul>`) :
      '';
  return box('Carry forward', carryForm) + review;
}
