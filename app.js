/* دروسي — تطبيق سلاسل الدروس (نموذج أولي)
   كل سلسلة = مجموعة دروس على ساوند كلاود، والتشغيل جوه التطبيق
   عن طريق مشغل ساوند كلاود الرسمي (Widget API). */
(function () {
  'use strict';

  var view = document.getElementById('view');
  var topbar = document.getElementById('topbar');
  var player = document.getElementById('player');
  var iframe = document.getElementById('scw');
  var seek = document.getElementById('seek');
  var posEl = document.getElementById('pos');
  var durEl = document.getElementById('dur');
  var toggleBtn = document.getElementById('toggle');
  var icoPlay = document.getElementById('icoPlay');
  var icoPause = document.getElementById('icoPause');
  var nowTitle = document.getElementById('nowTitle');
  var nowSub = document.getElementById('nowSub');
  var toastEl = document.getElementById('toast');

  var widget = null;
  var loadToken = 0;
  var state = {
    seriesIndex: -1,
    epIndex: -1,
    playing: false,
    dragging: false,
    pos: 0,
    dur: 0
  };

  /* ---------- تخزين محلي (اختياري) ---------- */
  var store = {
    read: function () {
      try { return JSON.parse(localStorage.getItem('drosi.v1') || '{}') || {}; }
      catch (e) { return {}; }
    },
    write: function (obj) {
      try { localStorage.setItem('drosi.v1', JSON.stringify(obj)); } catch (e) {}
    },
    save: function (seriesId, epIndex, posMs) {
      var all = store.read();
      all[seriesId] = { ep: epIndex, pos: Math.max(0, Math.round(posMs / 1000)) };
      store.write(all);
    },
    get: function (seriesId) {
      return store.read()[seriesId] || null;
    }
  };

  /* ---------- أدوات ---------- */
  function fmt(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var mm = h ? String(m).padStart(2, '0') : String(m);
    return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
  }
  function totalLabel(series) {
    var t = series.episodes.reduce(function (a, e) { return a + (e.dur || 0); }, 0);
    var h = Math.round(t / 3600);
    var m = Math.round((t % 3600) / 60);
    if (h >= 1) return h + ' ساعة و' + (m ? m + ' دقايق' : '');
    return m + ' دقيقة';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 3200);
  }

  /* ---------- الرسم ---------- */
  function renderTopbar(series) {
    if (!series) {
      topbar.innerHTML = '<div class="brand"><span class="dot"></span>دروسي <small>سلاسل الدروس</small></div>';
    } else {
      topbar.innerHTML =
        '<button class="back" id="backBtn" aria-label="رجوع">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' +
        '</button>' +
        '<div class="brand" style="font-size:16px;font-weight:600">' + esc(series.shortTitle || series.title) + '</div>';
      document.getElementById('backBtn').onclick = function () { location.hash = '#/'; };
    }
  }

  function renderHome() {
    renderTopbar(null);
    var html = '' +
      '<div class="home-head">' +
        '<h1>الدروس</h1>' +
        '<p>سلاسل كاملة، والدروس بتشتغل جوه التطبيق من غير ما تفتح ساوند كلاود.</p>' +
      '</div><div class="series-list">';
    SERIES.forEach(function (s, i) {
      var saved = store.get(s.id);
      var resume = '';
      if (saved && typeof saved.ep === 'number' && s.episodes[saved.ep]) {
        resume = '<span class="resume">' +
          '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72c0 .8.87 1.29 1.55.87l10.3-6.86a1.05 1.05 0 0 0 0-1.74L9.55 4.27A1.03 1.03 0 0 0 8 5.14z"/></svg>' +
          'كمّل من الدرس ' + (saved.ep + 1) + '</span>';
      }
      html += '<a class="series-card" href="#/s/' + encodeURIComponent(s.id) + '">' +
        '<img src="' + esc(s.artwork) + '" alt="" loading="lazy">' +
        '<div class="meta">' +
          '<h2>' + esc(s.title) + '</h2>' +
          '<p class="sub">' + s.episodes.length + ' درس · ' + esc(s.sheikh) + '</p>' +
          resume +
        '</div></a>';
    });
    html += '</div>' +
      '<p class="foot-note"><b>ملاحظة:</b> الدروس دي متجمعة على ساوند كلاود، والتطبيق بيشغلها بمشغل ساوند كلاود الرسمي. لو صاحب السلسلة مسح درس أو منع تشغيله، الدرس ده مش هيشتغل هنا.</p>';
    view.innerHTML = html;
    window.scrollTo(0, 0);
  }

  function renderSeries(si) {
    var s = SERIES[si];
    renderTopbar(s);
    var saved = store.get(s.id);
    var startIdx = (saved && s.episodes[saved.ep]) ? saved.ep : 0;
    var label = (saved && saved.ep > 0) ? 'كمّل من الدرس ' + (saved.ep + 1) : 'ابدأ من الأول';

    var html = '' +
      '<section class="series-hero">' +
        '<img class="cover" src="' + esc(s.artwork) + '" alt="' + esc(s.title) + '">' +
        '<h1>' + esc(s.title) + '</h1>' +
        '<p class="sub">' + s.episodes.length + ' درس · ' + totalLabel(s) + ' · ' + esc(s.sheikh) + '</p>' +
        (s.desc ? '<p class="desc">' + esc(s.desc) + '</p>' : '') +
        '<button class="primary" id="startBtn">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72c0 .8.87 1.29 1.55.87l10.3-6.86a1.05 1.05 0 0 0 0-1.74L9.55 4.27A1.03 1.03 0 0 0 8 5.14z"/></svg>' +
          esc(label) +
        '</button>' +
      '</section>' +
      '<div class="list-head"><h2>الدروس</h2><span class="count">' + s.episodes.length + ' درس</span></div>' +
      '<ol class="episodes">';

    s.episodes.forEach(function (ep, i) {
      var isResume = (saved && saved.ep === i && saved.pos > 20);
      html += '<li><button class="ep' + (isResume ? ' is-resume' : '') + '" data-i="' + i + '">' +
        '<span class="n">' + (i + 1) + '</span>' +
        '<span class="txt"><span class="t">' + esc(ep.title) + '</span>' +
        '<span class="d">' + fmt(ep.dur) + (isResume ? ' · كمّل من هنا' : '') + '</span></span>' +
        '<span class="bars"><i></i><i></i><i></i></span>' +
      '</button></li>';
    });
    html += '</ol>';
    view.innerHTML = html;

    document.getElementById('startBtn').onclick = function () {
      var from = (saved && saved.ep === startIdx && saved.pos > 20) ? saved.pos : 0;
      playEpisode(si, startIdx, true, from);
    };
    Array.prototype.forEach.call(view.querySelectorAll('.ep'), function (btn) {
      btn.onclick = function () {
        playEpisode(si, parseInt(btn.getAttribute('data-i'), 10), true);
      };
    });
    highlight();
    window.scrollTo(0, 0);
    if (saved && saved.ep > 0) {
      setTimeout(function () {
        var el = document.querySelector('.ep.is-resume');
        if (el) el.scrollIntoView({ block: 'center' });
      }, 150);
    }
  }

  function highlight() {
    Array.prototype.forEach.call(document.querySelectorAll('.ep'), function (btn) {
      var i = parseInt(btn.getAttribute('data-i'), 10);
      var active = (i === state.epIndex);
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('is-playing', active && state.playing);
    });
  }

  /* ---------- المشغل ---------- */
  function widgetUrl(trackId, autoplay) {
    return 'https://w.soundcloud.com/player/?url=' +
      encodeURIComponent('https://api.soundcloud.com/tracks/' + trackId) +
      '&color=%233cb27c&auto_play=' + (autoplay ? 'true' : 'false') +
      '&hide_related=true&show_comments=false&show_user=false&show_reposts=false&visual=false';
  }

  function setPlayingUI(playing) {
    state.playing = playing;
    icoPlay.classList.toggle('hidden', playing);
    icoPause.classList.toggle('hidden', !playing);
    toggleBtn.setAttribute('aria-label', playing ? 'إيقاف مؤقت' : 'تشغيل');
    highlight();
  }

  function playEpisode(si, idx, autoplay, startSec) {
    var s = SERIES[si];
    if (!s) return;
    var ep = s.episodes[idx];
    if (!ep) return;

    state.seriesIndex = si;
    state.epIndex = idx;
    state.pos = 0;
    state.dur = ep.dur || 0;

    player.classList.add('is-open');
    nowTitle.textContent = ep.title;
    nowSub.textContent = s.shortTitle + ' · الدرس ' + (idx + 1);
    posEl.textContent = '0:00';
    durEl.textContent = fmt(state.dur);
    setProgress(0);
    setPlayingUI(!!autoplay);
    highlight();

    var token = ++loadToken;
    iframe.onload = function () {
      if (token !== loadToken) return;
      try {
        widget = SC.Widget(iframe);
      } catch (e) { return; }
      widget.bind(SC.Widget.Events.READY, function () {
        if (token !== loadToken) return;
        widget.getDuration(function (d) {
          if (token !== loadToken) return;
          if (d && d > 0) { state.dur = Math.round(d / 1000); durEl.textContent = fmt(state.dur); }
        });
        if (startSec && startSec > 0) widget.seekTo(Math.round(startSec * 1000));
        if (autoplay) widget.play();
      });
      widget.bind(SC.Widget.Events.PLAY, function () {
        if (token !== loadToken) return;
        setPlayingUI(true);
      });
      widget.bind(SC.Widget.Events.PAUSE, function () {
        if (token !== loadToken) return;
        setPlayingUI(false);
      });
      widget.bind(SC.Widget.Events.PLAY_PROGRESS, function (e) {
        if (token !== loadToken) return;
        state.pos = (e && e.currentPosition) || 0;
        if (!state.dragging) {
          posEl.textContent = fmt(state.pos / 1000);
          setProgress(state.dur ? state.pos / 1000 / state.dur : 0);
        }
      });
      widget.bind(SC.Widget.Events.FINISH, function () {
        if (token !== loadToken) return;
        nextEpisode(true);
      });
      widget.bind(SC.Widget.Events.ERROR, function () {
        if (token !== loadToken) return;
        var btn = document.querySelector('.ep[data-i="' + idx + '"]');
        if (btn) btn.classList.add('is-error');
        setPlayingUI(false);
        toast('الدرس ده مش متاح للتشغيل على ساوند كلاود');
      });
    };
    iframe.src = widgetUrl(ep.id, !!autoplay);
  }

  function setProgress(frac) {
    frac = Math.max(0, Math.min(1, frac || 0));
    seek.value = String(Math.round(frac * 1000));
    seek.style.setProperty('--p', (frac * 100).toFixed(2) + '%');
  }

  function togglePlay() {
    if (!widget || state.epIndex < 0) return;
    if (state.playing) { widget.pause(); setPlayingUI(false); }
    else { widget.play(); setPlayingUI(true); }
  }

  function nextEpisode(auto) {
    var s = SERIES[state.seriesIndex];
    if (!s) return;
    var next = state.epIndex + 1;
    if (next >= s.episodes.length) {
      setPlayingUI(false);
      if (!auto) toast('خلصت السلسلة');
      return;
    }
    playEpisode(state.seriesIndex, next, true);
    scrollActiveIntoView();
  }

  function prevEpisode() {
    if (state.epIndex < 0) return;
    if (state.pos > 5000) { if (widget) widget.seekTo(0); return; }
    var prev = state.epIndex - 1;
    if (prev < 0) { if (widget) widget.seekTo(0); return; }
    playEpisode(state.seriesIndex, prev, true);
    scrollActiveIntoView();
  }

  function scrollActiveIntoView() {
    setTimeout(function () {
      var el = document.querySelector('.ep.is-active');
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 120);
  }

  /* ---------- أحداث الواجهة ---------- */
  toggleBtn.onclick = togglePlay;
  document.getElementById('next').onclick = function () { nextEpisode(false); };
  document.getElementById('prev').onclick = prevEpisode;

  seek.addEventListener('input', function () {
    state.dragging = true;
    var frac = parseInt(seek.value, 10) / 1000;
    seek.style.setProperty('--p', (frac * 100).toFixed(2) + '%');
    posEl.textContent = fmt(frac * state.dur);
  });
  seek.addEventListener('change', function () {
    var frac = parseInt(seek.value, 10) / 1000;
    if (widget) widget.seekTo(Math.round(frac * state.dur * 1000));
    state.dragging = false;
  });

  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); togglePlay(); }
  });

  // حفظ الموضع دورياً
  setInterval(function () {
    var s = SERIES[state.seriesIndex];
    if (s && state.epIndex >= 0 && state.pos > 0) store.save(s.id, state.epIndex, state.pos);
  }, 5000);

  /* ---------- التوجيه ---------- */
  function route() {
    var h = location.hash || '#/';
    var m = h.match(/^#\/s\/(.+)$/);
    if (m) {
      var id = decodeURIComponent(m[1]);
      var si = SERIES.findIndex(function (s) { return s.id === id; });
      if (si >= 0) { renderSeries(si); return; }
    }
    renderHome();
  }
  window.addEventListener('hashchange', route);
  route();

  // للاختبار الآلي فقط
  window.__drosi = {
    state: state,
    play: playEpisode,
    widget: function () { return widget; }
  };
})();
