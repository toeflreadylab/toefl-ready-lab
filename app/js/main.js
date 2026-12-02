// Application entry point: start-up checks, navigation and routing.

import { h, mount, $, toast } from './util.js';
import { store, getSettings, applySettings } from './store.js';
import { getIndex } from './data.js';
import { renderDashboard, renderTests, renderMock, renderPractice, renderAnalytics, renderHistory, renderSettings } from './pages.js';
import { renderReview } from './results.js';
import { renderVocab } from './vocab.js';

const NAV = [
  ['Overview', [['#/', '⌂', 'Dashboard'], ['#/tests', '☰', 'Practice Tests'], ['#/mock', '⏱', 'Full Mock Examination']]],
  ['Skills', [['#/reading', '📖', 'Reading Practice'], ['#/listening', '🎧', 'Listening Practice'], ['#/writing', '✎', 'Writing Practice'], ['#/speaking', '🎙', 'Speaking Practice'], ['#/vocab', 'Aa', 'Vocabulary Builder']]],
  ['Progress', [['#/analytics', '📈', 'Performance Analytics'], ['#/history', '🗂', 'Test History'], ['#/settings', '⚙', 'Settings']]],
];

function sidebar(active) {
  mount($('#sidebar'), h('div', { class: 'brand' }, 'TOEFL iBT Prep', h('small', null, '2026 format')),
    NAV.map(([group, links]) => [h('div', { class: 'nav-group' }, group), h('nav', { class: 'nav' }, links.map(([href, ico, label]) =>
      h('a', { href, 'aria-current': active === href ? 'page' : null }, h('span', { class: 'ico', 'aria-hidden': 'true' }, ico), label)))]),
    h('div', { class: 'sidebar-foot' }, store.backend === 'folder' ? 'Offline · data saved in this folder' : '⚠ Browser storage only', h('br'), 'Practice estimates, not ETS scores'));
}

async function route() {
  const main = $('#main');
  main.onmouseup = null;
  const parts = (location.hash || '#/').slice(2).split('/');
  const page = parts[0] || '';
  sidebar('#/' + (page === 'review' ? 'history' : page));
  window.scrollTo(0, 0);
  mount(main, h('p', { class: 'muted' }, 'Loading…'));
  try {
    switch (page) {
      case '': await renderDashboard(main); break;
      case 'tests': await renderTests(main); break;
      case 'mock': await renderMock(main); break;
      case 'reading': case 'listening': case 'writing': case 'speaking': await renderPractice(main, page); break;
      case 'vocab': await renderVocab(main, parts[1]); break;
      case 'analytics': await renderAnalytics(main); break;
      case 'history': await renderHistory(main); break;
      case 'review': await renderReview(main, parts[1], parts[2]); break;
      case 'settings': await renderSettings(main); break;
      default: mount(main, h('div', { class: 'card empty' }, 'Page not found. ', h('a', { href: '#/' }, 'Go to the dashboard')));
    }
  } catch (e) {
    console.error(e);
    mount(main, h('div', { class: 'note bad' }, h('strong', null, 'This page could not be displayed. '), String(e && e.message ? e.message : e)));
  }
  main.focus({ preventScroll: true });
}

async function boot() {
  const msg = $('#boot-msg');
  if (location.protocol === 'file:') {
    msg.textContent = 'Please start the application by double-clicking START_TOEFL.bat (opening index.html directly does not work).';
    return;
  }
  await store.init();
  applySettings(await getSettings());
  try { await getIndex(); }
  catch (e) { msg.textContent = 'The test data could not be loaded (data\\index.json). Make sure the whole folder was copied.'; return; }
  $('#boot').remove();
  $('#app').hidden = false;
  window.addEventListener('hashchange', () => { if ($('#exam').hidden) route(); });
  await route();
  if (store.backend !== 'folder') toast('The local server is not responding: progress is kept in this browser only.', true);
}

window.addEventListener('error', (e) => console.error('Unhandled error', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => console.error('Unhandled rejection', e.reason));
boot();
