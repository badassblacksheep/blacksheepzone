import {frame, esc} from '../views.mjs';
import {now} from '../store.mjs';
import {localTime} from './parties.mjs';

export const partyUrl = id => '/build/parties/' + id;
export const form = (action, body, button) =>
    `<form action="${action}" method="post">${body}<button>${esc(button)}</button></form>`;
const field = (key, label, val = '', extra = 'required') =>
    `<label>${label}<input name="${key}" value="${esc(val)}" ${extra}></label>`;
const area = (key, label, val, extra = '') =>
    `<label>${label}<textarea name="${key}" rows="3" ${extra}>${esc(val)}</textarea></label>`;
export const box = (title, body) =>
    `<section class="panel"><h2 class="strip">${esc(title)}</h2><div class="pad">${body}</div></section>`;
export const page = (member, title, content) => frame(title, 'Build', member, content);
const link = p => `<a href="${partyUrl(p.id)}">${esc(p.title)}</a>`;
const count = r => r.open === 0 ? 'Full' : r.open + (r.open === 1 ? ' seat open' : ' seats open');
const roleCount = r => `<span data-count="${r.id}">${count(r)}</span>`;
export function schedule(p) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: p.zone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short'
  });
  const t = n => `<time datetime="${new Date(n * 1000).toISOString()}">${esc(fmt.format(n * 1000))}</time>`;
  return t(p.starts) + ' – ' + t(p.ends);
}
const simpleList = parties => `<ul>${parties.map(p => `<li>${link(p)} · ${schedule(p)}</li>`).join('')}</ul>`;

export function board(member, upcoming, recaps, manage, panels = '') {
  const events = upcoming
                     .map(
                         p => `<article><h3>${link(p)}</h3>${schedule(p)} · ${esc(p.location)}
    <p class="prose">${esc(p.description)}</p><ul>${
                             p.roles.map(r => `<li>${esc(r.name)} · ${count(r)}</li>`).join('')}</ul></article>`)
                     .join('');
  return page(
      member, 'Build the Sheep',
      `<div class="heading"><h1>Build the Sheep</h1>${
          member?.owner ? '<a class="button" href="/build/new">Create a party</a>' : ''}</div>
    ${
          box('Upcoming work parties',
              events || '<p>No upcoming work parties. <a href="#recaps">See recent recaps</a>.</p>')}
    ${
          !member ?
              '<p>To take a role, <a href="/">sign in</a>, <a href="/join">use an invite</a>, or <a href="mailto:thebadassblacksheep@gmail.com?subject=Black%20Sheep%20Zone">ask Skippo for an invitation</a>.</p>' :
              ''}
    ${manage.length ? box('Organizer work queue', simpleList(manage)) : ''}
    <div id="recaps">${
          box('Recent recaps',
              recaps.length ? simpleList(recaps) : '<p>No closed parties yet.</p>')}</div>${panels}`);
}

function localField(p, key) {
  if (!p[key]) return '';
  // Include the UTC offset when reopening a form, including a repeated fall hour.
  const wall = localTime(p[key], p.zone);
  const offset = (Date.parse(wall.replace(' ', 'T') + 'Z') / 1000 - p[key]) / 60;
  return wall + (offset < 0 ? '-' : '+') + String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0') + ':' +
      String(Math.abs(offset) % 60).padStart(2, '0');
}
export const roleFields = (r = {}) => (r.id ? `<input type="hidden" name="role" value="${r.id}">` : '') +
    field('name', 'Role name', r.name, 'required maxlength="80"') +
    field('capacity', 'Seats', r.capacity ?? 1, 'type="number" min="1" step="1" required');

export function editor(member, p = {}) {
  const path = p.id ? partyUrl(p.id) + '/edit' : '/build/new';
  const title = p.id ? 'Edit party' : 'Create a work party';
  return page(
      member, title,
      `<p><a href="${p.id ? partyUrl(p.id) : '/build'}">← Back</a></p><h1>${title}</h1>` +
          form(
              path,
              field('title', 'Party title', p.title, 'required maxlength="120"') +
                  area('description', 'What will the crew do?', p.description, 'required maxlength="4000"') +
                  field('zone', 'Display time zone', p.zone ?? 'America/Los_Angeles') +
                  field(
                      'starts', 'Start in this zone', localField(p, 'starts'),
                      'required placeholder="YYYY-MM-DD HH:MM"') +
                  field(
                      'ends', 'End in this zone', localField(p, 'ends'),
                      'required placeholder="YYYY-MM-DD HH:MM"') +
                  field('location', 'Public neighborhood or city', p.location, 'required maxlength="160"') +
                  area('arrival', 'Private arrival instructions for the crew', p.arrival, 'maxlength="2000"') +
                  (p.id ? '' : box('First crew role', roleFields())),
              p.id ? 'Save changes' : 'Save draft'));
}

export function confirmation(member, p, seat) {
  return page(
      member, 'Signup confirmation',
      `<h1>Signup confirmation</h1><h2>${esc(p.title)}</h2>
    <p><strong>${esc(seat.name)}</strong> · ${schedule(p)}</p><p class="prose">${
          esc(p.arrival || 'No additional arrival instructions.')}</p>
    <p><a href="${partyUrl(p.id)}#roles">Manage signup at this party</a></p>`);
}

export function detail(member, p, roles, seat, roster, notice = '', extras = {}) {
  const url = partyUrl(p.id), open = p.state === 'published' && p.starts > now();
  const canEdit = member?.owner && (p.state === 'draft' || open);
  const action = (verb, label) => form(url + '/' + verb, '', label);
  const rows = roles
                   .map(
                       r => `<li><strong>${esc(r.name)}</strong> · ${roleCount(r)}
    ${
                           open && member && seat?.id !== r.id ?
                               `<form action="${url}/claim" method="post"><input type="hidden" name="role" value="${
                                   r.id}"><button data-claim="${r.id}" ${r.open ? '' : 'disabled'}>${
                                   esc((seat ? 'Switch to ' : 'Claim ') + r.name)}</button></form>` :
                               ''}</li>`)
                   .join('');
  const privateDetails = seat || member?.owner ?
      box(seat ? 'Your signup' : 'Crew arrival',
          `
    ${seat ? `<p><strong>${esc(seat.name)}</strong> · ${schedule(p)}</p>` : ''}
    <p class="prose">${esc(p.arrival || 'No additional arrival instructions.')}</p>
    ${
              seat && open ? `<a href="${url}/signup/${
                                 member.id}">Signup confirmation</a> · <a href="#roles">Manage my role</a>${
                                 action('release', 'Release my seat')}` :
                             ''}`) :
      '';
  const ownerTools = member?.owner ?
      box('Organizer',
          `
    ${
              canEdit ? `<p><a href="${url}/edit">Edit party details</a></p><details><summary>Manage roles</summary>
      ${roles.map(r => form(url + '/role', roleFields(r), 'Save role')).join('')}${
                            form(url + '/role', roleFields(), 'Add role')}</details>` :
                        ''}
    ${p.state === 'draft' ? action('publish', 'Publish party') : ''}
    ${p.state === 'published' ? action('cancel', 'Cancel party') : ''}
    ${extras.organizer ?? ''}
    <h3>Crew roster</h3>${
              roles
                  .map(
                      r => `<p><strong>${esc(r.name)}</strong> · ${
                          roster.filter(s => s.role === r.id).map(s => '@' + esc(s.handle)).join(', ') ||
                          'No signups'}</p>`)
                  .join('')}`) :
      '';
  return page(
      member, p.title,
      `<p><a href="/build">← Work parties</a></p><h1>${esc(p.title)}</h1>
    <p><strong>${esc(p.state[0].toUpperCase() + p.state.slice(1))}</strong> · ${esc(p.location)}</p>${schedule(p)}
    <p class="prose">${esc(p.description)}</p>${notice ? `<p class="notice" role="alert">${esc(notice)}</p>` : ''}
    ${privateDetails}<div id="roles">${
          box('Crew roles',
              `<ul>${rows}</ul>${
                  open && !member ?
                      '<p><a href="/">Sign in</a> or <a href="/join">use an invitation</a> to claim a seat.</p>' :
                      ''}`)}</div>
    ${open ? `<script defer src="/build-counts.js" data-party="${url}"></script>` : ''}${extras.public ?? ''}${
          ownerTools}`);
}
