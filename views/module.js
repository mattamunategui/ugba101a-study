import { HUB } from '../hub.js?v=06c056e3ae';
import { h, md, mdInline, resourceEl, put, foldCallouts, placeFigures } from '../lib/render.js?v=06c056e3ae';
import * as store from '../lib/store.js?v=06c056e3ae';
import { setChatContext } from '../lib/chat.js?v=06c056e3ae';

const PRIO = { 1: 'Not in the slides' };
export const GSI_LEVEL = { 3: 'Exam question', 2: 'Emphasized', 1: 'Covered' };
export const levelPill = (l) => h('span', { class: 'gsi-lv lv' + l, title: HUB.focus.short + ' level ' + l + ' of 3' }, GSI_LEVEL[l] || 'Covered');

export function render(ctx) {
  const [id] = ctx.params;
  const mod = ctx.mods.get(id);
  const { root } = ctx;
  if (!mod) { put(root, h('div', { class: 'wrap' }, h('p', null, 'Module not found. '), h('a', { href: '#/' }, 'Back home'))); return; }
  const part = ctx.course.parts.find((p) => p.modules.includes(id));
  const order = part ? part.modules : [];
  const pos = order.indexOf(id);
  const prev = pos > 0 ? ctx.mods.get(order[pos - 1]) : null;
  const next = pos >= 0 && pos < order.length - 1 ? ctx.mods.get(order[pos + 1]) : null;
  document.title = mod.title + ' · ' + HUB.short;

  const allSecs = byLecture(mod);
  const sections = allSecs.filter((x) => !x.end);   // content sections: numbered, in the TOC, counted as read
  const endSecs = allSecs.filter((x) => x.end);     // after-content sections: grouped under "Review & exam prep"
  const target = new URLSearchParams((location.hash.split('?')[1] || '')).get('s');
  const targetIdx = sections.findIndex((x) => x.id === target);
  const readEls = new Map(); // sectionId -> {toc, btn, sec, sentinel}
  const updateProgress = () => {
    const n = sections.filter((x) => store.isRead(id, x.id)).length;
    progText.textContent = `${n} of ${sections.length} sections read`;
    progFill.style.width = (sections.length ? (100 * n) / sections.length : 0) + '%';
  };
  const paint = (sid) => {
    const e = readEls.get(sid); const on = store.isRead(id, sid);
    e.toc.classList.toggle('read', on);
    e.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    e.btn.textContent = on ? 'Read' : 'Mark read';
    e.btn.classList.toggle('on', on);
    updateProgress();
  };

  const progText = h('span', null), progFill = h('div', { class: 'progress-fill' });
  const q = (mod.questions || []).filter((x) => x.priority !== 1).length; // extras stay hidden

  // header
  const head = h('header', { class: 'mod-head' },
    h('a', { class: 'back', href: '#/' }, 'All modules'),
    h('div', { class: 'lec' }, modLabel(mod)),
    mod.whole && h('p', { class: 'muted small' }, 'Whole module. Study it lecture by lecture: ', ...[...ctx.mods.values()].filter((m) => m.parent === mod.id).flatMap((m, i) => [i ? ' · ' : '', h('a', { href: '#/m/' + m.id }, lectureLabel(m.lecture))])),
    h('h1', null, mod.title),
    mod.summary && h('p', { class: 'lede', html: mdInline(mod.summary) }),
    h('div', { class: 'mini-progress' }, h('div', { class: 'progress' }, progFill), progText),
    (mod.objectives || []).length > 0 && h('section', { class: 'objectives' }, h('h2', null, 'Learning objectives'),
      h('ul', null, mod.objectives.map((o) => h('li', { html: mdInline(o) })))),
    (mod.textbookRefs || []).length > 0 && h('p', { class: 'muted small' }, 'Textbook: ' + mod.textbookRefs.join(', ')));

  // sections
  const main = h('div', { class: 'mod-main' });
  const toc = h('ol', { class: 'toc' });
  let lastG;
  sections.forEach((s, i) => {
    const g = groupLabel(mod, s);
    if (g && g !== lastG) { lastG = g; main.append(h('h2', { class: 'lec-group' }, g)); toc.append(h('li', { class: 'toc-group' }, g)); }
    const sid = 'sec-' + s.id;
    const btn = h('button', { class: 'btn small read-toggle', type: 'button', 'aria-pressed': 'false', onclick: () => { store.setRead(id, s.id, !store.isRead(id, s.id)); paint(s.id); } }, 'Mark read');
    const sec = h('section', { class: 'sec', id: sid, 'aria-labelledby': sid + '-h' },
      h('div', { class: 'sec-head' }, h('h2', { id: sid + '-h' }, h('span', { class: 'sec-n' }, String(i + 1)), s.heading, PRIO[s.priority] && h('span', { class: 'prio-tag p' + s.priority }, PRIO[s.priority])), btn),
      ...sectionParts(s));
    if (s.priority === 1) { // not in the slides: fold it away
      const d = h('details', { class: 'sec-skip' }, h('summary', null, 'Not in the slides: skip unless you have spare time'));
      while (sec.children.length > 1) d.append(sec.children[1]);
      sec.append(d);
    }
    const sentinel = h('div', { class: 'sentinel', 'aria-hidden': 'true', 'data-sid': s.id });
    sec.append(sentinel);
    main.append(sec);
    const tl = h('a', { href: '#/m/' + id + '?s=' + s.id, onclick: (e) => { e.preventDefault(); sec.scrollIntoView({ behavior: smooth(), block: 'start' }); } },
      h('span', { class: 'toc-n', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'toc-t' }, s.heading));
    const li = h('li', null, tl);
    toc.append(li);
    readEls.set(s.id, { toc: li, btn, sec, sentinel });
  });

  // everything after the content: one wrapper, one TOC entry
  const subEls = new Map(); // end-section id -> subsection element (deep-link targets)
  const review = reviewEl();
  let reviewLi = null;
  if (review) {
    main.append(review);
    reviewLi = h('li', { class: 'toc-review' }, h('a', { href: '#/m/' + id + '?s=review', onclick: (e) => { e.preventDefault(); review.scrollIntoView({ behavior: smooth(), block: 'start' }); } },
      h('span', { class: 'toc-n', 'aria-hidden': 'true' }), h('span', { class: 'toc-t' }, 'Review & exam prep')));
    toc.append(reviewLi);
  }

  main.append(q > 0
    ? h('div', { class: 'cta' }, h('a', { class: 'btn primary', href: '#/practice/' + id }, `Practice ${q} question${q > 1 ? 's' : ''}`), h('span', { class: 'muted small' }, scoreText(store.moduleScore(mod))))
    : h('p', { class: 'muted' }, 'No practice questions yet.'));
  main.append(h('nav', { class: 'pn', 'aria-label': 'Module navigation' },
    prev ? h('a', { class: 'pn-link', href: '#/m/' + prev.id }, 'Previous: ' + prev.title) : h('span'),
    next ? h('a', { class: 'pn-link next', href: '#/m/' + next.id }, 'Next: ' + next.title) : h('span')));

  const tocScroll = h('nav', { class: 'toc-scroll', 'aria-label': 'Sections' }, toc);
  const side = h('aside', { class: 'mod-side' }, h('div', { class: 'toc-box' }, h('div', { class: 'toc-title' }, 'On this page'), tocScroll,
    q > 0 && h('a', { class: 'btn primary small', href: '#/practice/' + id }, 'Practice')));

  main.prepend(head);
  put(root, h('div', { class: 'wrap wide' }, h('div', { class: 'mod-layout' }, main, side)));
  sections.forEach((s) => paint(s.id));
  setChatContext({ kind: 'module', module: mod, sectionId: sections[Math.max(0, targetIdx)]?.id });

  // deep link: #/m/<module>?s=<section> scrolls to that section (twice, since lazy figures shift the layout)
  const endTarget = subEls.get(target) || (target === 'review' ? review : null);
  if (targetIdx >= 0 || endTarget) {
    const el = targetIdx >= 0 ? readEls.get(sections[targetIdx].id).sec : endTarget;
    const go = () => { if (el.isConnected) el.scrollIntoView({ block: 'start' }); };
    el.classList.add('flash-target');
    requestAnimationFrame(go);
    const t1 = setTimeout(go, 400), t2 = setTimeout(() => { go(); el.classList.remove('flash-target'); }, 1200);
    ctx.onCleanup(() => { clearTimeout(t1); clearTimeout(t2); });
  }
  // "Review & exam prep": end sections, key takeaways, more resources as h3 subsections of one card
  function reviewEl() {
    const subs = [];
    const sub = (key, title, ...kids) => { const e = h('section', { class: 'sub', id: 'sec-' + key, 'aria-labelledby': 'sec-' + key + '-h' }, h('h3', { id: 'sec-' + key + '-h' }, title), ...kids); subEls.set(key, e); subs.push(e); };
    endSecs.forEach((s) => sub(s.id, s.heading, ...sectionParts(s)));
    if ((mod.keyTakeaways || []).length) sub('takeaways', 'Key takeaways', h('ul', { class: 'takeaway-list' }, mod.keyTakeaways.map((t) => h('li', { html: mdInline(t) }))));
    if ((mod.resources || []).length) sub('resources', 'More resources', h('div', { class: 'res-list' }, mod.resources.map(resourceEl)));
    return subs.length ? h('section', { class: 'sec review', id: 'sec-review', 'aria-labelledby': 'sec-review-h' }, h('h2', { id: 'sec-review-h' }, 'Review & exam prep'), subs) : null;
  }
  // print with every fold open
  const openAll = () => document.querySelectorAll('details.fold').forEach((d) => { d.dataset.wasOpen = d.open ? '1' : ''; d.open = true; });
  const restore = () => document.querySelectorAll('details.fold').forEach((d) => { d.open = d.dataset.wasOpen === '1'; });
  addEventListener('beforeprint', openAll); addEventListener('afterprint', restore);
  ctx.onCleanup(() => { removeEventListener('beforeprint', openAll); removeEventListener('afterprint', restore); });
  // auto-mark read when scrolled through
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting || en.boundingClientRect.top < 0) {
          const sid = en.target.dataset.sid;
          if (!store.isRead(id, sid)) { store.setRead(id, sid, true); paint(sid); }
          io.unobserve(en.target);
        }
      }
    }, { threshold: 0 });
    // let layout settle (figures lazy-load) before observing
    const t = setTimeout(() => { let i = 0; readEls.forEach((e) => { if (i++ >= (endTarget ? sections.length : targetIdx)) io.observe(e.sentinel); }); }, 600);
    ctx.onCleanup(() => { clearTimeout(t); io.disconnect(); });
  }
  // highlight current section in the TOC and keep it in view inside the (scrollable) sidebar
  function setCurrent(sid) {
    const lis = [...readEls.values()].map((e) => e.toc); if (reviewLi) lis.push(reviewLi);
    lis.forEach((l) => { l.classList.remove('current'); l.firstChild.removeAttribute('aria-current'); });
    const li = sid === '__review' ? reviewLi : readEls.get(sid)?.toc; if (!li) return;
    li.classList.add('current'); li.firstChild.setAttribute('aria-current', 'location');
    const box = tocScroll, top = li.offsetTop - box.offsetTop, bottom = top + li.offsetHeight;
    if (top < box.scrollTop + 8 || bottom > box.scrollTop + box.clientHeight - 8) box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: smooth() });
  }
  if (sections.length || review) {
    const track = sections.map((s) => ({ id: s.id, el: readEls.get(s.id).sec })); if (review) track.push({ id: '__review', el: review });
    // current = last section whose top has passed 30% of the viewport (scroll listener, rAF-throttled)
    let raf = 0, last = null;
    const onScroll = () => { if (raf) return; raf = requestAnimationFrame(() => {
      raf = 0; const line = innerHeight * 0.3; let sid = track[0].id;
      for (const t of track) { if (t.el.getBoundingClientRect().top <= line) sid = t.id; else break; }
      if (sid !== last) { last = sid; setCurrent(sid); setChatContext({ kind: 'module', module: mod, sectionId: sid === '__review' ? endSecs[0]?.id : sid }); }
    }); };
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
    ctx.onCleanup(() => { removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); });
  }
}
// one section's body: markdown (callouts folded, slides placed inline), leftover figures, focus bars, resources
function sectionParts(s) {
  const body = h('div', { class: 'md', html: md(s.body) });
  foldCallouts(body);
  const parts = [body, ...placeFigures(body, s.figures)];
  const gsi = (s.gsiFocus || []).filter((g) => g && g.text);
  if (gsi.length) {
    const top = Math.max(...gsi.map((g) => g.level || 1));
    parts.push(h('details', { class: 'fold gsi-focus' },
      h('summary', null, h('span', { class: 'fold-label' }, `${HUB.focus.label} (${gsi.length})`), levelPill(top)),
      h('ul', { class: 'gf-list' }, [...gsi].sort((a, b) => (b.level || 1) - (a.level || 1)).map((g) => h('li', null,
        h('span', { class: 'gf-text', html: mdInline(g.text) }),
        h('span', { class: 'gf-meta' }, levelPill(g.level || 1), g.source && h('span', { class: 'gf-src' }, g.source)))))));
  }
  const emph = s.profEmphasis || [];
  if (emph.length) parts.push(h('details', { class: 'fold prof-emph' },
    h('summary', null, h('span', { class: 'fold-label' }, `Professor emphasis (${emph.length})`)),
    h('ul', { class: 'pe-list' }, emph.map((e) => h('li', null,
      h('span', { class: 'pe-text', html: mdInline(e.text) }),
      e.source && h('span', { class: 'pe-src' }, e.source))))));
  if ((s.resources || []).length) parts.push(h('div', { class: 'res-list' }, h('h3', null, 'Watch or read'), s.resources.map(resourceEl)));
  return parts;
}
function smooth() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }
export function lectureLabel(l) {
  if (!l || !l.length) return 'Module';
  return l.length === 1 ? `Lecture ${l[0]}` : `Lectures ${Math.min(...l)}–${Math.max(...l)}`;
}
// sections grouped by the lecture (handout "Class N") that taught them; untagged sections go last
function byLecture(mod) {
  const s = mod.sections || [], L = mod.lectures || [];
  if (!L.length) return s;
  const rank = (x) => { const i = L.findIndex((l) => l.n === x.lecture); return i < 0 ? L.length : i; };
  const num = (x) => parseInt(String(x.id).replace(/\D/g, ''), 10) || 0; // ids were appended in teaching order
  return [...s].sort((a, b) => rank(a) - rank(b) || num(a) - num(b));
}
function groupLabel(mod, s) {
  if (!(mod.lectures || []).length) return null;
  const l = mod.lectures.find((x) => x.n === s.lecture);
  return l ? `Lecture ${l.n} · ${l.date}: ${l.title}` : 'Across lectures: exam synthesis';
}
export function scoreText(s) {
  if (!s.attempted) return 'Not started';
  return `${s.correct} of ${s.total} correct, ${s.attempted} attempted`;
}
export const modLabel = (m) => [lectureLabel(m.lecture), m.lectureDate, m.parentTitle].filter(Boolean).join(' · ');
