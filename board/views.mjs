const escTable = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\'': '&#39;'
};
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => escTable[c]);
export const categories = ['Camp life', 'Build nights', 'Snow days', 'Playa prep'];
export const timestamp = n => new Intl
                                  .DateTimeFormat('en-US', {
                                    timeZone: 'America/Los_Angeles',
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric',
                                    hour: 'numeric',
                                    minute: '2-digit'
                                  })
                                  .format(n * 1000);
const topicLink = id => '/topic/' + id;
const linkButton = (href, label) => `<a class="button" href="${href}">${label}</a>`;
const btn = text => `<button type="submit">${text}</button>`;
const field = (name, label, type = 'text', attrs = '') =>
    `<label>${label}<input type="${type}" name="${name}" required ${attrs}></label>`;
const bodyField = label =>
    `<label>${label}<textarea name="body" rows="5" maxlength="6000" required></textarea></label>`;
const strip = t => `<div class="strip"><span class="lamp" aria-hidden="true"></span>${t}</div>`;
const panel = (t, content, cls = '') =>
    `<section class="panel ${cls}">${strip(t)}<div class="pad">${content}</div></section>`;
const form = (path, fields, button) => `<form method="post" action="${path}">${fields}${btn(button)}</form>`;
export function frame(title, section, member, inner) {
  const nav = member ?
      [['/', 'Topic board'], ['/roster', 'Camp Roster'], ['/mail', 'Mailbox'], ...(member.owner ? [['/invites', 'Invitations']] : [])] :
      [['/', 'Sign in'], ['/join', 'Use an invite']];
  nav.push(['/build', 'Build']);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#080710"><title>${
      esc(title)} · Black Sheep Zone</title><link rel="icon" href="/ram.webp"><link rel="stylesheet" href="/board.css?v=roster-2"></head><body>
  <a class="skip" href="#main">Skip to content</a><div class="shell"><header><div class="mast"><img src="/ram.webp" alt="" width="84" height="84"><div><p>Seattle camp bulletin board</p><a class="brand" href="/">Black Sheep Zone</a></div><span class="stamp" aria-label="Black Sheep Zone Bulletin Board System">BSZ<br>BBS</span></div>
  <nav aria-label="Board navigation">${
      nav.map(([url, t]) => `<a href="${url}" ${t === section ? 'aria-current="page"' : ''}>${t}</a>`).join('')}${
      member ?
          `<div class="identity"><span>@${
              esc(member
                      .handle)}</span><form method="post" action="/logout"><button>Sign out</button></form></div>` :
          ''}</nav></header><main id="main">${inner}</main>
  <footer><span>Black Sheep Zone · Seattle, WA</span><a href="https://baaabs.org/model/" rel="noreferrer">Meet BAAABS ↗</a></footer></div></body></html>`;
}
export function entrance(join = false) {
  const loginFields = field(
                          'handle', 'Handle', 'text',
                          'autocomplete="username" maxlength="24" autocapitalize="none" spellcheck="false"') +
      field('password', 'Passphrase', 'password', 'autocomplete="current-password" maxlength="128"');
  const joinFields =
      field('code', 'Private invitation or recovery code', 'password', 'autocomplete="off" maxlength="80"') +
      field(
          'handle', 'Handle', 'text',
          'autocomplete="username" minlength="2" maxlength="24" pattern="[a-zA-Z0-9_]{2,24}" title="2–24 letters, numbers or underscores" autocapitalize="none" spellcheck="false"') +
      field(
          'password', 'Choose a passphrase · 12 or more characters', 'password',
          'autocomplete="new-password" minlength="12" maxlength="128"');
  const title = join ? 'Claim your invite' : 'Members’ entrance';
  const sub = join ?
      'Use the private code Skippo gave you. Returning with a recovery code? Enter your existing handle.' :
      'Sign in to catch up on camp topics and private messages.';
  return frame(
      title, join ? 'Use an invite' : 'Sign in', null,
      `<div class="entrance"><section class="poster"><div class="poster-title"><span>Camp field notes</span><span>Seattle, WA</span></div><figure><img src="/earl.jpg" width="1200" height="675" alt="BAAABS, the geodesic sheep built around Earl"><figcaption>BAAABS <span>/</span> Earl in his sheep suit</figcaption></figure><h1>The camp<br>bulletin board.</h1><p>Build nights with Earl, snow days, and plans for Black Rock City. New burners, queer campmates, and veterans are welcome here.</p></section>
  ${
          panel(
              'Member access',
              `<h2>${title}</h2><p>${sub}</p>${
                  form(
                      join ? '/join' : '/login', join ? joinFields : loginFields,
                      join ? 'Claim code' : 'Sign in →')}<p class="footnote">${
                  join ? '<a href="/">Back to sign in</a>' :
                         'New here? <a href="/join">Use your invite code</a>'}</p>`,
              'login')}</div>`);
}
function pager(path, p, more) {
  const href = n => path + (path.includes('?') ? '&amp;' : '?') + 'page=' + n;
  if (!p && !more) return '';
  return `<nav class="pager" aria-label="Page navigation">${
      p ? linkButton(href(p - 1), '← Previous') :
          ''}<span>Page ${p + 1}</span>${more ? linkButton(href(p + 1), 'Next →') : ''}</nav>`;
}
export function board(member, rows, category, page, more) {
  const filter = ['All topics', ...categories]
                     .map(
                         (c, i) => `<a class="filter" ${
                             (category === c || (!category && !i)) ?
                                 'aria-current="page"' :
                                 ''} href="/${i ? '?category=' + encodeURIComponent(c) : ''}">${c}</a>`)
                     .join('');
  const list =
      rows.map(
              t => `<li class="topic-row"><i class="folder" aria-hidden="true"></i><div><small>${
                  esc(t.category)}</small><a class="subject" href="${topicLink(t.id)}">${
                  esc(t.subject)}</a><span class="meta">by ${esc(t.handle)}</span></div><span class="count">${
                  t.replies} ${t.replies === 1 ? 'reply' : 'replies'}</span><time>${
                  esc(timestamp(t.updated))} PT</time></li>`)
          .join('');
  return frame(
      'Topic board', 'Topic board', member,
      `<div class="heading"><h1>Topic board</h1>${linkButton('/new', '+ New topic')}</div><div class="filters">${
          filter}</div><section class="panel">${strip('Camp discussions')}${
          list ?
              `<ul class="list">${list}</ul>` :
              '<div class="pad empty"><h2>No topics here yet.</h2><p>Kick things off with a question or an invitation.</p><a href="/new">Start a topic →</a></div>'}</section>${
          pager(category ? '/?category=' + encodeURIComponent(category) : '/', page, more)}`);
}
export function newTopic(m) {
  return frame(
      'New topic', 'Topic board', m,
      `<p class="crumb"><a href="/">← Topic board</a></p>${
          panel(
              'Start a discussion',
              '<h1>New topic</h1>' +
                  form(
                      '/new',
                      field('subject', 'Subject', 'text', 'maxlength="100"') +
                          `<label>Category<select name="category">${
                              categories.map(c => `<option>${c}</option>`).join('')}</select></label>` +
                          bodyField('Post'),
                      'Post topic'))}`);
}
function post(p) {
  return `<article class="post"><div class="byline"><b>@${esc(p.handle)}</b><time>${
      esc(timestamp(p.created))} PT</time></div><p class="prose">${esc(p.body)}</p></article>`;
}
export function thread(m, t, replies, p, more) {
  return frame(
      t.subject, 'Topic board', m,
      `<p class="crumb"><a href="/">← Topic board</a> / ${esc(t.category)}</p><h1>${
          esc(t.subject)}</h1><section class="panel">${strip('Original post')}${
          post(t)}</section><section class="panel">${strip('Replies')}${
          replies.length ? replies.map(post).join('') :
                           '<p class="pad">No replies yet.</p>'}</section>${pager(topicLink(t.id), p, more)}${
          panel('Post a reply', form(topicLink(t.id), bodyField('Your reply'), 'Post reply'))}`);
}
export const contactFields = [
  {key: 'name', label: 'Name', type: 'text', max: 80, autocomplete: 'name'},
  {key: 'playa_name', label: 'Playa Name', type: 'text', max: 80, autocomplete: 'nickname'},
  {key: 'phone', label: 'Phone Number', type: 'tel', max: 40, autocomplete: 'tel'},
  {key: 'address', label: 'Address', type: 'textarea', max: 500, autocomplete: 'street-address'},
  {key: 'email', label: 'Email', type: 'email', max: 254, autocomplete: 'email'},
  {key: 'notes', label: 'Notes', type: 'textarea', max: 2000, autocomplete: 'off'},
];

export function roster(member, campers, saved) {
  const rows = campers.map(camper => {
    const email = camper.email
        ? `<a href="mailto:${esc(encodeURIComponent(camper.email).replace('%40', '@'))}">${esc(camper.email)}</a>`
        : '—';
    return `<tr><th scope="row">${esc(camper.name)}<a class="roster-handle" href="/mail/${camper.id}" aria-label="Message @${esc(camper.handle)}">@${esc(camper.handle)}</a></th>
      <td>${esc(camper.playa_name || '—')}</td><td>${esc(camper.phone || '—')}</td>
      <td class="roster-multiline">${esc(camper.address || '—')}</td><td>${email}</td>
      <td class="roster-multiline">${esc(camper.notes || '—')}</td></tr>`;
  }).join('');
  const table = `<div class="roster-scroll" role="region" aria-label="Camp contacts" tabindex="0">
    <table class="roster-grid" aria-label="Camp Roster"><thead><tr>
    ${contactFields.map(f => `<th scope="col">${f.label}</th>`).join('')}</tr></thead>
    <tbody>${rows || `<tr><td colspan="${contactFields.length}">No other campers have joined yet.</td></tr>`}</tbody></table></div>`;
  return frame('Camp Roster', 'Camp Roster', member,
      `<div class="heading"><h1>Camp Roster</h1>${linkButton('/roster/me', 'Edit my contact details')}</div>
       ${saved ? '<p class="notice" role="status">Your contact details were saved.</p>' : ''}${table}`);
}

export function editContact(member, contact, error = '') {
  const inputs = contactFields.map(({key, label, type, max, autocomplete}) => {
    const attrs = `name="${key}" maxlength="${max}" autocomplete="${autocomplete}"`;
    const value = esc(contact[key]);
    const input = type === 'textarea' ? `<textarea ${attrs} rows="3">${value}</textarea>` :
                                        `<input type="${type}" ${attrs} value="${value}">`;
    return `<label>${label}${input}</label>`;
  }).join('');
  return frame('My contact details', 'Camp Roster', member,
      `<p class="crumb"><a href="/roster">← Camp Roster</a></p><h1>My contact details</h1>
       <p>Only signed-in campmates can see these details. Leave a field blank to keep it off the roster.</p>
       ${error ? `<p class="notice" role="alert">${esc(error)}</p>` : ''}
       ${panel('@' + esc(member.handle), form('/roster/me', inputs, 'Save contact details'))}`);
}

export function mailbox(m, peers) {
  return frame(
      'Mailbox', 'Mailbox', m,
      `<div class="heading"><h1>Mailbox</h1></div>${
          panel(
              'Private correspondence',
              `<p>Choose a member to open your conversation.</p>${
                  peers.length ?
                      `<ul class="people">${
                          peers
                              .map(
                                  v => `<li><a href="/mail/${v.id}">@${esc(v.handle)}</a><span class="meta">${
                                      v.last ? esc(timestamp(v.last)) + ' PT' : 'New conversation'}</span></li>`)
                              .join('')}</ul>` :
                      '<p>Other members will appear here as they join.</p>'}`)}`);
}
export function conversation(m, other, messages, p, more) {
  const path = '/mail/' + other.id;
  return frame(
      'Messages with ' + other.handle, 'Mailbox', m,
      `<p class="crumb"><a href="/mail">← Mailbox</a></p><h1>Messages with @${
          esc(other.handle)}</h1><section class="panel">${strip('Private conversation')}${
          messages.length ? messages.map(post).join('') :
                            '<p class="pad">This conversation is empty.</p>'}</section>${pager(path, p, more)}${
          panel('Write a message', form(path, bodyField('Message to @' + esc(other.handle)), 'Send message'))}`);
}
export function invitations(m, open, code = '') {
  const share = code ?
      `<aside class="notice"><strong>Copy this code now.</strong> Send it privately with the board address. It expires in seven days.<code>${
          esc(code)}</code></aside>` :
      '';
  return frame(
      'Invitations', 'Invitations', m,
      `<h1>Invitations</h1>${share}${
          panel(
              'Invite a campmate',
              `<p>One code admits one member. Only the board owner can issue or withdraw invitations.</p>${
                  form(
                      '/invites', field('label', 'Private reminder of who this is for', 'text', 'maxlength="60"'),
                      'Create invitation')}`)}${
          panel(
              'Outstanding invitations',
              open.length ? `<ul class="people">${
                                open.map(
                                        v => `<li><div><b>${esc(v.label)}</b><small>Expires ${
                                            esc(timestamp(v.expires))} PT</small></div>${
                                            form('/invites/' + v.id + '/revoke', '', 'Revoke')}</li>`)
                                    .join('')}</ul>` :
                            '<p>No outstanding invitations.</p>')}`);
}
export function problem(status, message, m) {
  return frame(
      'Board notice', '', m,
      panel('Board notice', `<h1>${status}</h1><p>${esc(message)}</p><a href="/">Return to the board →</a>`));
}
