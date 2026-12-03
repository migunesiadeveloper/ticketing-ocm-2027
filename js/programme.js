/*
 * OCM 2027 programme (rundown) page.
 *
 * Data: js/programme-data.js, GENERATED from the committee's Excel by
 * tools/excel_to_programme.py (shown as is, apart from internal columns such as
 * fees, which the script never reads). Re-run the script for a revised Excel.
 *
 * URL: programme.html?day=fri&society=iots (both optional; kept in the address
 * bar so a link opens the same tab).
 */
(function () {
  'use strict';

  var P = window.OCM_PROGRAMME;

  // Tracks whose speaker names are not in the Excel yet: talks show "Speaker TBA"
  // (IOTS lists only the speaker's field, e.g. "Ortho Trauma", shown after it).
  var SPEAKERS_TBA = ['iossa', 'iots'];

  var SOCIETIES = ['iossa', 'iots', 'iopis', 'iombs'];

  var daysEl = document.querySelector('[data-days]');
  var panel = document.querySelector('[data-day-panel]');
  var bar = document.querySelector('[data-bar]');
  var themeEl = document.querySelector('[data-theme]');

  if (!P || !daysEl || !panel) return;

  var params = new URLSearchParams(location.search);
  var state = {
    day: pick(params.get('day'), P.days.map(function (d) { return d.key; }), defaultDay()),
    society: pick(params.get('society'), SOCIETIES, 'iossa'),
  };

  if (themeEl) themeEl.textContent = P.general.theme;

  renderDayTabs();
  render();

  // the society tabs stick right under the sticky day bar
  function syncBarHeight() {
    if (bar) document.documentElement.style.setProperty('--bar-h', bar.offsetHeight + 'px');
  }
  syncBarHeight();
  window.addEventListener('resize', syncBarHeight);

  // ---------- helpers ----------
  function pick(value, allowed, fallback) {
    return allowed.indexOf(value) >= 0 ? value : fallback;
  }

  // during the meeting open today's tab, otherwise the first day
  function defaultDay() {
    var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    var match = P.days.filter(function (d) { return d.date === today; })[0];
    return match ? match.key : P.days[0].key;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function dateParts(iso) {
    var p = iso.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    var f = function (opts) { return new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'UTC' }, opts)).format(d); };
    return { weekday: f({ weekday: 'long' }), short: f({ weekday: 'short' }), day: f({ day: 'numeric' }), month: f({ month: 'short' }) };
  }

  function generalFor(day) {
    return P.general.items.filter(function (g) { return g.day === day; });
  }

  function dayLabel(day) {
    var sci = generalFor(day).filter(function (g) { return /scientific day/i.test(g.title); })[0];
    if (sci) return sci.title.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    return 'Workshops';
  }

  function isScientific(day) {
    return P.tracks.some(function (t) { return (t.days[day] || []).length; });
  }

  function clocks(text) {
    return (String(text || '').match(/\d{2}\.\d{2}/g) || []);
  }

  // time span of a session block: header time up to the end of its last talk
  function blockTime(block) {
    var all = clocks(block.time);
    block.items.forEach(function (i) { all = all.concat(clocks(i.time)); });
    if (!all.length) return block.time || '';
    all.sort();
    return all[0] === all[all.length - 1] ? all[0] : all[0] + ' – ' + all[all.length - 1];
  }

  function participantChip(text) {
    if (!text) return '';
    var soc = SOCIETIES.filter(function (s) { return text.toLowerCase().indexOf(s) === 0; })[0];
    var label = /^all$/i.test(text) ? 'All participants' : text;
    return '<span class="chip' + (soc ? ' s-' + soc : '') + '">' + esc(label) + '</span>';
  }

  // ---------- day tabs ----------
  function renderDayTabs() {
    daysEl.innerHTML = P.days.map(function (d) {
      var p = dateParts(d.date);
      return '<button type="button" class="day-tab" data-day="' + d.key + '">' +
        '<span class="day-date"><abbr title="' + p.weekday + '">' + p.short + '</abbr> ' + p.day + ' ' + p.month + '</span>' +
        '<span class="day-label">' + esc(dayLabel(d.key)) + '</span>' +
        '</button>';
    }).join('');
    daysEl.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-day]');
      if (!btn || btn.dataset.day === state.day) return;
      state.day = btn.dataset.day;
      render(true);
    });
  }

  // ---------- panel ----------
  function render(scroll) {
    Array.prototype.forEach.call(daysEl.querySelectorAll('[data-day]'), function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.day === state.day));
    });

    var html = overview(state.day);
    if (isScientific(state.day)) html += tracks(state.day);
    else html += '<p class="prog-note">The detailed workshop programme will be announced.</p>';
    panel.innerHTML = html;

    var socTabs = panel.querySelector('[data-societies]');
    if (socTabs) {
      socTabs.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-society]');
        if (!btn || btn.dataset.society === state.society) return;
        state.society = btn.dataset.society;
        render(true);
      });
    }

    var q = new URLSearchParams(location.search);
    q.set('day', state.day);
    if (isScientific(state.day)) q.set('society', state.society); else q.delete('society');
    history.replaceState(null, '', location.pathname + '?' + q.toString() + location.hash);

    if (scroll) keepInView();
  }

  // after switching tabs, bring the top of the new content back under the sticky bar
  function keepInView() {
    var top = panel.getBoundingClientRect().top + window.scrollY - (bar ? bar.offsetHeight : 0) - 8;
    if (window.scrollY > top) window.scrollTo(0, top);
  }

  function overview(day) {
    var p = dateParts(P.days.filter(function (d) { return d.key === day; })[0].date);
    var items = generalFor(day);
    return '<section class="overview" aria-labelledby="ov-title">' +
      '<h3 class="sec-title" id="ov-title">' + esc(p.weekday + ', ' + p.day + ' ' + p.month + ' 2027') + '</h3>' +
      '<ol class="ov-list">' + items.map(function (g) {
        return '<li class="ov k-' + g.kind + '">' +
          '<span class="time">' + esc(g.time) + '</span>' +
          '<div><p class="ov-title">' + esc(g.title) + '</p>' +
          (g.participant || g.note ? '<p class="ov-meta">' + participantChip(g.participant) +
            (g.note ? '<span class="ov-note">' + esc(g.note) + '</span>' : '') + '</p>' : '') +
          '</div></li>';
      }).join('') + '</ol></section>';
  }

  function tracks(day) {
    var track = P.tracks.filter(function (t) { return t.key === state.society; })[0];
    var tabs = '<div class="soc-tabs" role="group" aria-label="Society" data-societies>' +
      P.tracks.map(function (t) {
        return '<button type="button" class="soc-tab s-' + t.key + '" data-society="' + t.key + '" aria-pressed="' + (t.key === track.key) + '">' +
          esc(t.name) + '</button>';
      }).join('') + '</div>';

    var tba = SPEAKERS_TBA.indexOf(track.key) >= 0;
    var head = '<header class="track-head s-' + track.key + '">' +
      '<p class="track-name">' + esc(track.name) + ' <span>' + esc(track.full) + '</span></p>' +
      (track.theme ? '<p class="track-theme">' + esc(track.theme) + '</p>' : '') +
      (track.location || tba ? '<p class="track-meta">' +
        (track.location ? '<span>Venue: ' + esc(track.location) + '</span>' : '') +
        (tba ? '<span>Speakers to be announced</span>' : '') + '</p>' : '') +
      '</header>';

    return '<section class="tracks" aria-label="Scientific sessions">' +
      '<h3 class="sec-title">Scientific sessions</h3>' + tabs + head +
      '<ol class="tl s-' + track.key + '">' + timeline(track.days[day] || [], tba) + '</ol>' +
      '</section>';
  }

  function timeline(entries, tba) {
    var out = [];
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.type === 'parallel') {
        // rooms running at the same time sit side by side
        var group = [e];
        while (entries[i + 1] && entries[i + 1].type === 'parallel' && entries[i + 1].time === e.time) group.push(entries[++i]);
        out.push(parallel(group));
      } else if (e.type === 'block') {
        out.push(block(e, tba));
      } else {
        out.push(item(e));
      }
    }
    return out.join('');
  }

  function speakerLine(speaker, tba, kind) {
    if (kind === 'discussion') return '';
    // the track header already says "Speakers to be announced"; repeat it only next to a field (IOTS)
    if (tba && kind === 'talk') return speaker ? '<p class="spk">Speaker TBA · ' + esc(speaker) + '</p>' : '';
    return speaker ? '<p class="spk">' + esc(speaker) + '</p>' : '';
  }

  function block(b, tba) {
    return '<li class="tl-row">' +
      '<span class="tl-time">' + esc(blockTime(b)) + '</span>' +
      '<div class="blk">' +
        '<p class="blk-label">' + esc(b.label) + (b.note ? ' <span class="chip">' + esc(b.note) + '</span>' : '') + '</p>' +
        (b.title ? '<h4 class="blk-title">' + esc(b.title) + '</h4>' : '') +
        (b.person ? '<p class="blk-person">' + esc(b.person) + '</p>' : '') +
        '<ol class="talks">' + b.items.map(function (t) {
          return '<li class="talk k-' + t.kind + '">' +
            '<span class="time">' + esc(t.time) + '</span>' +
            '<div><p class="talk-title">' + esc(t.title) + '</p>' + speakerLine(t.speaker, tba, t.kind) + '</div>' +
            '</li>';
        }).join('') + '</ol>' +
      '</div></li>';
  }

  function item(e) {
    return '<li class="tl-row tl-item k-' + e.kind + '">' +
      '<span class="tl-time">' + esc(e.time) + '</span>' +
      '<div class="it"><p class="it-title">' + esc(e.title) + '</p>' +
        (e.speaker ? '<p class="spk">' + esc(e.speaker) + '</p>' : '') +
        (e.details || []).map(function (d) { return '<p class="it-detail">' + esc(d) + '</p>'; }).join('') +
      '</div></li>';
  }

  function parallel(group) {
    return '<li class="tl-row">' +
      '<span class="tl-time">' + esc(group[0].time) + '</span>' +
      '<div class="par-grid">' + group.map(function (p) {
        return '<div class="par">' +
          '<span class="room">' + esc(p.room) + '</span>' +
          '<p class="par-title">' + esc(p.lines[0]) + '</p>' +
          p.lines.slice(1).map(function (l) { return '<p class="par-line">' + esc(l) + '</p>'; }).join('') +
          '</div>';
      }).join('') + '</div></li>';
  }
})();
