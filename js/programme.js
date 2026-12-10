/*
 * OCM 2027 programme (rundown) page.
 *
 * Data: the rundown the committee edits in the Migunesia dashboard (menu Rundown),
 * read live from RUNDOWN_URL and converted to the shape below. When the API cannot
 * be reached the page falls back to js/programme-data.js, the static copy
 * GENERATED from the committee's Excel by tools/excel_to_programme.py (no longer
 * the source of truth once the dashboard rundown is live).
 *
 * URL: programme.html?day=fri&society=iots (both optional; kept in the address
 * bar so a link opens the same tab).
 */
(function () {
  'use strict';

  var EVENT_CODE = 'Ctq0tguRwzdc';
  var RUNDOWN_URL = 'https://api.migunesia-ticket.com/api/v1/public/events/' + EVENT_CODE + '/rundown';
  var FETCH_TIMEOUT_MS = 8000;
  var STATIC = window.OCM_PROGRAMME;

  var P;
  // Tracks whose speaker names are not announced yet: talks show "Speaker TBA"
  // (IOTS lists only the speaker's field, e.g. "Ortho Trauma", shown after it).
  // Set per track in the dashboard; this list is for the static fallback only.
  var SPEAKERS_TBA = ['iossa', 'iots'];
  var SOCIETIES = ['iossa', 'iots', 'iopis', 'iombs'];

  var daysEl = document.querySelector('[data-days]');
  var panel = document.querySelector('[data-day-panel]');
  var bar = document.querySelector('[data-bar]');
  var themeEl = document.querySelector('[data-theme]');

  if (!daysEl || !panel) return;

  var params = new URLSearchParams(location.search);
  var state;

  panel.innerHTML = '<p class="prog-note">Loading the programme…</p>';
  loadRundown().then(start, function () { start(STATIC); });

  function start(data) {
    if (!data || !data.days || !data.days.length) {
      if (data !== STATIC && STATIC) return start(STATIC);
      panel.innerHTML = '<p class="prog-note">The programme will be announced.</p>';
      return;
    }
    P = data;
    SOCIETIES = P.tracks.map(function (t) { return t.key; });
    if (P.speakersTba) SPEAKERS_TBA = P.speakersTba;
    state = {
      day: pick(params.get('day'), P.days.map(function (d) { return d.key; }), defaultDay()),
      society: pick(params.get('society'), SOCIETIES, SOCIETIES[0]),
    };

    if (themeEl && P.general.theme) themeEl.textContent = P.general.theme;

    renderDayTabs();
    render();
    syncBarHeight();
  }

  // ---------- live rundown (dashboard) ----------
  function rundownUrl() {
    // ?rundown=<url> for local testing only (localhost or a file next to the page)
    var override = params.get('rundown');
    if (override && /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/|file:|[\w.-]+\.json$)/.test(override)) return override;
    return RUNDOWN_URL;
  }

  function loadRundown() {
    if (!window.fetch) return Promise.reject(new Error('no fetch'));
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, FETCH_TIMEOUT_MS);
    return fetch(rundownUrl(), { signal: ctrl ? ctrl.signal : undefined, headers: { Accept: 'application/json' } })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        clearTimeout(timer);
        return fromApi(json);
      }, function (err) {
        clearTimeout(timer);
        throw err;
      });
  }

  // API rundown -> the shape of window.OCM_PROGRAMME used by the renderer below
  function fromApi(api) {
    var keys = {};
    var used = {};
    // days: [{date, label}]; label = day label set in the dashboard (null = automatic)
    var days = (api.days || []).map(function (d) {
      var date = typeof d === 'string' ? d : d.date;
      var key = dateParts(date).short.toLowerCase();
      if (used[key]) key = date; // same weekday twice: use the date itself
      used[key] = true;
      keys[date] = key;
      return { key: key, date: date, label: (d && d.label) || '' };
    });

    var tracks = (api.tracks || []).map(function (t) {
      return { key: t.code, name: t.name, full: t.full_name || '', theme: t.theme || '', location: t.location || '', days: {} };
    });
    var byCode = {};
    tracks.forEach(function (t) { byCode[t.key] = t; });

    var general = [];
    (api.sessions || []).forEach(function (s) {
      var day = keys[s.date];
      if (!day) return;
      if (!s.track || !byCode[s.track]) {
        general.push({
          day: day, time: s.time_label, title: s.title || s.label || '', participant: s.audience || '',
          note: s.note || '', kind: s.kind, details: s.details || [], zoom: s.zoom_url || '',
        });
        return;
      }
      var list = byCode[s.track].days[day] || (byCode[s.track].days[day] = []);
      if (s.type === 'block') {
        list.push({
          type: 'block', label: s.label || '', title: s.title || '', time: s.time_label, person: s.person || '',
          note: s.note || '', zoom: s.zoom_url || '',
          items: (s.items || []).map(function (i) {
            return { time: i.time_label, title: i.title, speaker: i.speaker || '', kind: i.kind };
          }),
        });
      } else if (s.type === 'parallel') {
        list.push({ type: 'parallel', room: s.room || '', time: s.time_label, lines: [s.title || s.label || ''].concat(s.details || []), zoom: s.zoom_url || '' });
      } else {
        list.push({
          type: 'item', time: s.time_label, title: s.title || s.label || '', speaker: s.person || '', kind: s.kind,
          details: s.details || [], zoom: s.zoom_url || '',
        });
      }
    });

    return {
      days: days,
      general: { title: STATIC ? STATIC.general.title : '', theme: STATIC ? STATIC.general.theme : '', items: general },
      tracks: tracks,
      speakersTba: (api.tracks || []).filter(function (t) { return t.speakers_tba; }).map(function (t) { return t.code; }),
    };
  }

  function zoomLink(url) {
    if (!/^https:\/\//.test(url || '')) return '';
    return '<p class="zoom"><a href="' + esc(url) + '" target="_blank" rel="noopener">Join via Zoom</a></p>';
  }

  // the society tabs stick right under the sticky day bar
  function syncBarHeight() {
    if (bar) document.documentElement.style.setProperty('--bar-h', bar.offsetHeight + 'px');
  }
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

  // label set in the dashboard first, otherwise guessed from the day's general items
  function dayLabel(day) {
    var set = P.days.filter(function (d) { return d.key === day; })[0];
    if (set && set.label) return set.label;
    var sci = generalFor(day).filter(function (g) { return /scientific day/i.test(g.title); })[0];
    if (sci) return sci.title.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    var items = generalFor(day);
    if (items.length && items.every(function (g) { return g.zoom || /webinar/i.test(g.title); })) return 'Webinar';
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
          (g.details || []).map(function (d) { return '<p class="it-detail">' + esc(d) + '</p>'; }).join('') +
          zoomLink(g.zoom) +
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
        zoomLink(b.zoom) +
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
        zoomLink(e.zoom) +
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
          zoomLink(p.zoom) +
          '</div>';
      }).join('') + '</div></li>';
  }
})();
