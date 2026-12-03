/* الشريط الإسلامي — تطبيق سلاسل دروس صوتية
   كل شيخ له كارت، جواه سلاسله، وكل سلسلة فيها قائمة دروسها.
   التشغيل جوه التطبيق بمشغل ساوند كلاود الرسمي، بشكل شريط كاسيت متحرك. */
window.__SHARIT_V = '13';

(function () {
  'use strict';

  var view = document.getElementById('view');
  var topbar = document.getElementById('topbar');
  var player = document.getElementById('player');
  var cassette = document.querySelector('.cassette');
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
  var state = { seriesIndex: -1, epIndex: -1, playing: false, buffering: false, dragging: false, cancelled: false, pos: 0, dur: 0 };
  var retryTimers = [];

  function clearRetries() {
    retryTimers.forEach(function (t) { clearTimeout(t); });
    retryTimers = [];
  }

  var store = {
    read: function () {
      try { return JSON.parse(localStorage.getItem('sharit.v1') || '{}') || {}; } catch (e) { return {}; }
    },
    write: function (o) { try { localStorage.setItem('sharit.v1', JSON.stringify(o)); } catch (e) {} },
    save: function (seriesId, epIndex, posMs) {
      var all = store.read();
      all[seriesId] = { ep: epIndex, pos: Math.max(0, Math.round(posMs / 1000)) };
      store.write(all);
    },
    get: function (seriesId) { return store.read()[seriesId] || null; }
  };

  function fmt(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var mm = h ? String(m).padStart(2, '0') : String(m);
    return (h ? h + ':' : '') + mm + ':' + String(s).padStart(2, '0');
  }
  function totalLabel(series) {
    var t = series.episodes.reduce(function (a, e) { return a + (e.dur || 0); }, 0);
    var h = Math.round(t / 3600), m = Math.round((t % 3600) / 60);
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
  function seriesById(id) {
    for (var i = 0; i < SERIES.length; i++) if (SERIES[i].id === id) return { s: SERIES[i], i: i };
    return null;
  }
  function sheikhIdOf(seriesId) {
    for (var i = 0; i < SHEIKHS.length; i++) {
      if ((SHEIKHS[i].series || []).indexOf(seriesId) >= 0) return SHEIKHS[i].id;
    }
    return '';
  }

  /* ---------- top bar ---------- */
  function brandHtml(sub) {
    return '<div class="brand"><span class="logo"><i></i><i></i><i></i></span>الشريط الإسلامي' +
      (sub ? ' <small>' + esc(sub) + '</small>' : '') + '</div>';
  }
  function renderTopbar(title, backTo) {
    if (!title) {
      topbar.innerHTML = brandHtml('سلاسل الدروس');
      return;
    }
    topbar.innerHTML =
      '<button class="back" id="backBtn" aria-label="رجوع">' +
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' +
      '</button><div class="bar-title">' + esc(title) + '</div>';
    document.getElementById('backBtn').onclick = function () {
      /* بنروح للأب المنطقي للصفحة (السلسلة ← الشيخ ← الرئيسية) بدل history.back،
         عشان يشتغل حتى لو الصفحة اتفتحت على طول من لينك أو بعد إعادة تحميل */
      location.hash = backTo || '#/';
    };
  }

  /* ---------- كاروسيل الهيرو ---------- */
  var heroTimer = null, heroResumeT = null, heroIdx = 0, heroCount = 0, heroPaused = false;
  var heroLast = 0, HERO_MS = 6000;

  function stopHero() {
    if (heroTimer) { clearInterval(heroTimer); heroTimer = null; }
    if (heroResumeT) { clearTimeout(heroResumeT); heroResumeT = null; }
  }
  function heroShow(i) {
    if (!heroCount) return;
    heroIdx = ((i % heroCount) + heroCount) % heroCount;
    Array.prototype.forEach.call(document.querySelectorAll('.hero-slide'), function (el, n) {
      el.classList.toggle('on', n === heroIdx);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.hero-dots button'), function (el, n) {
      el.classList.toggle('on', n === heroIdx);
    });
  }
  function heroStart() {
    stopHero();
    heroPaused = false;
    heroLast = Date.now();
    if (heroCount < 2) return;
    /* بنحسب الوقت الفعلي بدل ما نعتمد على عدد النبضات، عشان الدوران يشتغل
       حتى لو المتصفح أخّر التايمرز (تاب في الخلفية، جهاز بطيء، إلخ) */
    heroTimer = setInterval(function () {
      if (document.hidden) { heroLast = Date.now(); return; }
      if (heroPaused) return;
      if (Date.now() - heroLast >= HERO_MS) { heroLast = Date.now(); heroShow(heroIdx + 1); }
    }, 500);
  }
  /* وقف مؤقت وقت التفاعل بس (لمس/سحب/زرار)، وبيرجع لوحده بعد 4 ثواني سكون.
     الوقوف بالماوس من غير حركة مش بيوقف الدوران خلاص. */
  function heroHold(ms) {
    heroPaused = true;
    heroLast = Date.now();
    if (heroResumeT) clearTimeout(heroResumeT);
    heroResumeT = setTimeout(function () { heroPaused = false; heroLast = Date.now(); }, ms || 4000);
  }

  /* ---------- الرئيسية (تصميم جديد): هيرو + أرقام + كروت المشايخ ---------- */
  function renderHome() {
    renderTopbar(null);
    document.querySelector('.wrap').classList.add('wide');

    var totalLessons = 0, totalMins = 0;
    SERIES.forEach(function (s) {
      totalLessons += s.episodes.length;
      s.episodes.forEach(function (e) { totalMins += (e.dur || 0); });
    });

    /* السلسلة المميزة: آخر سلسلة اتسمعت، وإلا أكبر سلسلة */
    var saved = store.read();
    var resume = null;
    Object.keys(saved).forEach(function (sid) {
      var hit = seriesById(sid);
      if (!hit) return;
      var rec = saved[sid] || {};
      if (!resume || (rec.ep || 0) > resume.ep) {
        resume = { s: hit.s, i: hit.i, ep: rec.ep || 0, pos: rec.pos || 0 };
      }
    });
    var feat = resume;
    if (!feat) {
      var best = 0;
      SERIES.forEach(function (s, i) { if (s.episodes.length > SERIES[best].episodes.length) best = i; });
      feat = { s: SERIES[best], i: best, ep: 0, pos: 0 };
    }
    var featSheikh = null;
    SHEIKHS.forEach(function (sh) {
      if ((sh.series || []).indexOf(feat.s.id) >= 0) featSheikh = sh;
    });

    var pct = feat.s.episodes.length ? Math.round(((feat.ep + (feat.pos > 20 ? 0.5 : 0)) / feat.s.episodes.length) * 100) : 0;

    /* --- شرائح الهيرو: بتدور على الشيوخ (شيخ في كل شريحة) --- */
    var slides = [];
    SHEIKHS.forEach(function (sh) {
      var list = sh.series.map(seriesById).filter(Boolean);
      var res = null;
      list.forEach(function (x) {
        var rec = saved[x.s.id];
        if (rec && ((rec.ep || 0) > 0 || (rec.pos || 0) > 20)) {
          if (!res || (rec.ep || 0) > res.ep) res = { s: x.s, ep: rec.ep || 0, pos: rec.pos || 0 };
        }
      });
      var lessons = list.reduce(function (a, x) { return a + x.s.episodes.length; }, 0);
      var mins = list.reduce(function (a, x) {
        return a + x.s.episodes.reduce(function (b, e) { return b + (e.dur || 0); }, 0);
      }, 0);
      slides.push({ sh: sh, list: list, res: res, lessons: lessons, mins: mins });
    });
    /* اللي عنده سلسلة مكمّلة يظهر الأول */
    slides.sort(function (a, b) { return (b.res ? 1 : 0) - (a.res ? 1 : 0); });

    var html = '';

    /* --- الهيرو (كاروسيل الشيوخ) --- */
    html += '<section class="hero" id="hero"><div class="hero-slides">';
    slides.forEach(function (sl, n) {
      var sh = sl.sh;
      var one = sl.list.length === 1 ? sl.list[0].s : null;
      var primary, secondary = null;
      if (sl.res) {
        primary = { href: '#/s/' + encodeURIComponent(sl.res.s.id), label: 'كمّل الدرس ' + (sl.res.ep + 1) };
        if (sl.list.length > 1) secondary = { href: '#/sh/' + encodeURIComponent(sh.id), label: 'كل السلاسل' };
      } else if (one) {
        primary = { href: '#/s/' + encodeURIComponent(one.id), label: 'شغّل السلسلة' };
        secondary = { href: '#/sh/' + encodeURIComponent(sh.id), label: 'صفحة الشيخ' };
      } else {
        primary = { href: '#/sh/' + encodeURIComponent(sh.id), label: 'تصفح السلاسل' };
        if (sl.list[0]) secondary = {
          href: '#/s/' + encodeURIComponent(sl.list[0].s.id),
          label: 'شغّل «' + (sl.list[0].s.shortTitle || sl.list[0].s.title) + '»'
        };
      }
      var pct = sl.res && sl.res.s.episodes.length
        ? Math.round(((sl.res.ep + (sl.res.pos > 20 ? 0.5 : 0)) / sl.res.s.episodes.length) * 100) : 0;

      html += '<div class="hero-slide' + (n === 0 ? ' on' : '') + '" data-i="' + n + '">' +
        '<div class="hero-bg" style="background-image:url(\'' + esc(sh.photo) + '\')"></div>' +
        '<div class="hero-in">' +
          '<span class="hero-tag">' + (sl.res ? 'كمّل سلسلتك' : esc(sh.role || 'شيخ')) + '</span>' +
          '<h1>' + esc(sh.name) + '</h1>' +
          '<p class="hero-sub">' + sl.list.length + ' سلسلة · ' + sl.lessons + ' درس · ' +
            Math.round(sl.mins / 3600) + ' ساعة</p>' +
          (sl.res ? '<div class="hero-prog"><i style="width:' + pct + '%"></i></div>' +
            '<p class="hero-pos">' + esc(sl.res.s.shortTitle || sl.res.s.title) + ' · الدرس ' +
            (sl.res.ep + 1) + ' من ' + sl.res.s.episodes.length +
            (sl.res.pos > 20 ? ' · وقفت عند ' + fmt(sl.res.pos) : '') + '</p>' : '') +
          '<div class="hero-actions">' +
            '<a class="btn-gold" href="' + primary.href + '">' +
              '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72c0 .8.87 1.29 1.55.87l10.3-6.86a1.05 1.05 0 0 0 0-1.74L9.55 4.27A1.03 1.03 0 0 0 8 5.14z"/></svg>' +
              esc(primary.label) + '</a>' +
            (secondary ? '<a class="btn-ghost" href="' + secondary.href + '">' + esc(secondary.label) + '</a>' : '') +
          '</div>' +
        '</div>' +
        '<div class="hero-art"><img src="' + esc(sh.photo) + '" alt="' + esc(sh.name) + '"></div>' +
      '</div>';
    });
    html += '</div></section><div class="hero-dots">';
    slides.forEach(function (sl, n) {
      html += '<button type="button" data-i="' + n + '"' + (n === 0 ? ' class="on"' : '') +
        ' aria-label="' + esc(sl.sh.name) + '"></button>';
    });
    html += '</div>';

    /* --- أرقام المكتبة --- */
    html += '<div class="stats">' +
      '<div><b>' + SHEIKHS.length + '</b><span>شيخ</span></div>' +
      '<div><b>' + SERIES.length + '</b><span>سلسلة</span></div>' +
      '<div><b>' + totalLessons + '</b><span>درس</span></div>' +
      '<div><b>' + Math.round(totalMins / 3600) + '</b><span>ساعة</span></div>' +
    '</div>';

    /* --- المشايخ --- */
    html += '<div class="sec-head"><h2>المشايخ</h2><span class="count">' + SHEIKHS.length + ' مشايخ</span></div>';
    html += '<div class="sheikh-grid">';
    SHEIKHS.forEach(function (sh) {
      var list = sh.series.map(seriesById).filter(Boolean);
      var lessons = list.reduce(function (a, x) { return a + x.s.episodes.length; }, 0);
      var mins = list.reduce(function (a, x) {
        return a + x.s.episodes.reduce(function (b, e) { return b + (e.dur || 0); }, 0);
      }, 0);
      html += '<a class="poster-card" href="#/sh/' + encodeURIComponent(sh.id) + '">' +
        '<div class="pc-img"><img src="' + esc(sh.photo) + '" alt="' + esc(sh.name) + '">' +
        '<div class="pc-grad"></div>' +
        '<div class="pc-name"><h2>' + esc(sh.name) + '</h2>' +
        '<div class="role">' + esc(sh.role || '') + '</div></div></div>' +
        '<div class="pc-meta"><span><b>' + list.length + '</b> سلسلة</span>' +
        '<span><b>' + lessons + '</b> درس</span>' +
        '<span><b>' + Math.round(mins / 3600) + '</b> ساعة</span></div></a>';
    });
    html += '</div>';

    html += '<p class="foot-note"><b>ملاحظة:</b> الدروس متجمعة على ساوند كلاود، والتطبيق بيشغلها بمشغل ساوند كلاود الرسمي. لو صاحب السلسلة مسح درس أو منع تشغيله، الدرس ده مش هيشتغل هنا.</p>';
    view.innerHTML = html;
    window.scrollTo(0, 0);

    /* تشغيل الكاروسيل + اللمس/السحب */
    heroCount = slides.length;
    heroIdx = 0;
    heroStart();
    var hero = document.getElementById('hero');
    if (hero && heroCount > 1) {
      var sx = 0, sy = 0, dragging = false;
      Array.prototype.forEach.call(document.querySelectorAll('.hero-dots button'), function (b) {
        b.addEventListener('click', function () {
          heroShow(parseInt(b.getAttribute('data-i'), 10));
          heroHold(4000);
        });
      });
      hero.addEventListener('touchstart', function (e) {
        var t = e.touches[0];
        sx = t.clientX; sy = t.clientY; dragging = true;
        heroPaused = true;
        heroLast = Date.now();
      }, { passive: true });
      hero.addEventListener('touchmove', function () { heroPaused = true; heroLast = Date.now(); }, { passive: true });
      hero.addEventListener('touchend', function (e) {
        if (!dragging) return;
        dragging = false;
        var t = e.changedTouches[0];
        var dx = t.clientX - sx, dy = t.clientY - sy;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) heroShow(heroIdx + (dx < 0 ? 1 : -1));
        heroHold(4000);
      }, { passive: true });
      hero.addEventListener('pointerdown', function () { heroPaused = true; heroLast = Date.now(); });
      hero.addEventListener('pointerup', function () { heroHold(4000); });
    }
  }

  /* ---------- صفحة الشيخ: سلاسله ---------- */
  function renderSheikh(shId) {
    var sh = null;
    for (var i = 0; i < SHEIKHS.length; i++) if (SHEIKHS[i].id === shId) sh = SHEIKHS[i];
    if (!sh) { renderHome(); return; }
    stopHero();
    document.querySelector('.wrap').classList.remove('wide');
    renderTopbar(sh.name, '#/');
    var list = sh.series.map(seriesById).filter(Boolean);
    var html = '<div class="list-head"><h2>سلاسل ' + esc(sh.name) + '</h2>' +
      '<span class="count">' + list.length + ' سلسلة</span></div>';
    list.forEach(function (x) {
      var saved = store.get(x.s.id);
      var pct = 0;
      if (saved && x.s.episodes.length) pct = Math.min(100, Math.round(((saved.ep + 1) / x.s.episodes.length) * 100));
      html += '<a class="ser-card" href="#/s/' + encodeURIComponent(x.s.id) + '">' +
        '<img src="' + esc(x.s.artwork) + '" alt="">' +
        '<div class="meta"><h3>' + esc(x.s.title) + '</h3>' +
        '<p class="sub">' + x.s.episodes.length + ' درس · ' + totalLabel(x.s) + '</p>' +
        (pct ? '<div class="prog"><i style="width:' + pct + '%"></i></div>' : '') +
        '</div></a>';
    });
    view.innerHTML = html;
    window.scrollTo(0, 0);
  }

  /* ---------- صفحة السلسلة: قائمة الدروس ---------- */
  function renderSeries(si) {
    var s = SERIES[si];
    stopHero();
    document.querySelector('.wrap').classList.remove('wide');
    var owner = sheikhIdOf(s.id);
    renderTopbar(s.title, owner ? '#/sh/' + encodeURIComponent(owner) : '#/');
    var saved = store.get(s.id);
    var startIdx = (saved && s.episodes[saved.ep]) ? saved.ep : 0;
    var label = (saved && saved.ep > 0) ? 'كمّل من الدرس ' + (saved.ep + 1) : 'شغّل السلسلة';

    var html = '<div class="tape-head">' +
      '<img src="' + esc(s.artwork) + '" alt="">' +
      '<div class="info"><h1>' + esc(s.title) + '</h1>' +
      '<p class="sub"><b>' + s.episodes.length + '</b> درس · ' + totalLabel(s) + '</p>' +
      '<button class="play-all" id="startBtn">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72c0 .8.87 1.29 1.55.87l10.3-6.86a1.05 1.05 0 0 0 0-1.74L9.55 4.27A1.03 1.03 0 0 0 8 5.14z"/></svg>' +
        esc(label) + '</button>' +
      '</div></div>' +
      '<div class="list-head"><h2>قائمة الدروس</h2><span class="count">' + s.episodes.length + ' درس</span></div>' +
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
      btn.onclick = function () { playEpisode(si, parseInt(btn.getAttribute('data-i'), 10), true); };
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

  /* ---------- player ---------- */
  var watchTimer = null;
  function stopWatch() { if (watchTimer) { clearInterval(watchTimer); watchTimer = null; } }

  /* iframe جديد كل مرة: مشغل ساوند كلاود بيفضل ماسك الفريم القديم،
     فبعد أول درس الأحداث (READY/PLAY) ما كانتش بترجع تشتغل والزرار يفضل يلف */
  function mountFrame() {
    var old = document.getElementById('scw');
    var nf = document.createElement('iframe');
    nf.id = 'scw';
    nf.width = '100%'; nf.height = '166';
    nf.scrolling = 'no'; nf.frameBorder = 'no';
    nf.setAttribute('allow', 'autoplay');
    nf.title = 'مشغل ساوند كلاود';
    if (old && old.parentNode) old.parentNode.replaceChild(nf, old);
    else document.querySelector('.sc-holder').appendChild(nf);
    iframe = nf;
    return nf;
  }

  /* بنقفل الفريم تماماً: الصوت بيقف فوراً حتى لو المشغل لسه بيحمّل */
  function killFrame() {
    loadToken++;
    clearRetries();
    stopWatch();
    widget = null;
    var old = document.getElementById('scw');
    if (old) { try { old.src = 'about:blank'; } catch (e) {} }
  }

  /* شبكة أمان: بنقرا الموضع من المشغل نفسه كل شوية، فالشكل بيتظبط
     حتى لو حدث PLAY ضاع أو المشغل اتأخر في الإرسال */
  function startWatch() {
    stopWatch();
    var last = -1;
    watchTimer = setInterval(function () {
      var w = widget;
      if (!w || state.cancelled) return;
      w.getPosition(function (p) {
        if (state.cancelled || w !== widget || typeof p !== 'number') return;
        if (p > last + 150) {
          last = p;
          state.pos = p;
          if (state.buffering) setBuffering(false);
          if (!state.playing) setPlayingUI(true);
          if (!state.dragging) {
            posEl.textContent = fmt(p / 1000);
            setProgress(state.dur ? (p / 1000) / state.dur : 0);
          }
          return;
        }
        w.isPaused(function (pz) {
          if (state.cancelled || w !== widget) return;
          if (pz && state.playing && !state.buffering && state.pos > 800) setPlayingUI(false);
        });
      });
    }, 700);
  }

  function widgetUrl(trackId, autoplay) {
    return 'https://w.soundcloud.com/player/?url=' +
      encodeURIComponent('https://api.soundcloud.com/tracks/' + trackId) +
      '&color=%23d4af37&auto_play=' + (autoplay ? 'true' : 'false') +
      '&hide_related=true&show_comments=false&show_user=false&show_reposts=false&visual=false';
  }

  function setBuffering(on) {
    state.buffering = !!on;
    toggleBtn.classList.toggle('is-loading', !!on);
    if (on) toggleBtn.setAttribute('aria-label', 'بيحمّل الدرس');
  }

  function setPlayingUI(playing) {
    state.playing = playing;
    icoPlay.classList.toggle('hidden', playing);
    icoPause.classList.toggle('hidden', !playing);
    toggleBtn.setAttribute('aria-label', playing ? 'إيقاف مؤقت' : 'تشغيل');
    cassette.classList.toggle('playing', playing);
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
    nowSub.textContent = s.title + ' · الدرس ' + (idx + 1);
    posEl.textContent = '0:00';
    durEl.textContent = fmt(state.dur);
    setProgress(0);
    setPlayingUI(false);
    setBuffering(!!autoplay);
    state.cancelled = false;
    clearRetries();
    highlight();

    var token = ++loadToken;
    var frame = mountFrame();
    frame.onload = function () {
      if (token !== loadToken) return;
      try { widget = SC.Widget(frame); } catch (e) { return; }
      var w = widget;
      w.bind(SC.Widget.Events.READY, function () {
        if (token !== loadToken) return;
        w.getDuration(function (d) {
          if (token !== loadToken) return;
          if (d && d > 0) { state.dur = Math.round(d / 1000); durEl.textContent = fmt(state.dur); }
        });
        if (startSec && startSec > 0) w.seekTo(Math.round(startSec * 1000));
        if (autoplay && !state.cancelled) {
          try { w.play(); } catch (e) {}
          clearRetries();
          retryTimers.push(setTimeout(function () {
            if (token !== loadToken || !state.buffering || state.cancelled) return;
            if (state.pos > 500) return;
            try { w.play(); } catch (e) {}
          }, 2500));
          retryTimers.push(setTimeout(function () {
            if (token !== loadToken || !state.buffering || state.cancelled) return;
            if (state.pos > 500) return;
            setBuffering(false);
            setPlayingUI(false);
            toast('المتصفح منع التشغيل التلقائي، دوس زرار التشغيل');
          }, 7000));
        }
      });
      w.bind(SC.Widget.Events.PLAY, function () {
        if (token !== loadToken || state.cancelled) return;
        setBuffering(false);
        setPlayingUI(true);
      });
      w.bind(SC.Widget.Events.PAUSE, function () {
        if (token !== loadToken) return;
        if (state.buffering && state.pos < 500) return;
        setBuffering(false);
        setPlayingUI(false);
      });
      w.bind(SC.Widget.Events.PLAY_PROGRESS, function (e) {
        if (token !== loadToken) return;
        state.pos = (e && e.currentPosition) || 0;
        if (state.cancelled) { try { w.pause(); } catch (err) {} return; }
        if (state.pos > 500) {
          if (state.buffering) setBuffering(false);
          if (!state.playing) setPlayingUI(true);
        }
        if (!state.dragging) {
          posEl.textContent = fmt(state.pos / 1000);
          setProgress(state.dur ? state.pos / 1000 / state.dur : 0);
        }
      });
      w.bind(SC.Widget.Events.FINISH, function () { if (token === loadToken) nextEpisode(true); });
      w.bind(SC.Widget.Events.ERROR, function () {
        if (token !== loadToken) return;
        var btn = document.querySelector('.ep[data-i="' + idx + '"]');
        if (btn) btn.classList.add('is-error');
        clearRetries();
        setBuffering(false);
        setPlayingUI(false);
        toast('الدرس ده مش متاح للتشغيل على ساوند كلاود');
      });
      startWatch();
    };
    frame.src = widgetUrl(ep.id, !!autoplay);
  }

  function setProgress(frac) {
    frac = Math.max(0, Math.min(1, frac || 0));
    seek.value = String(Math.round(frac * 1000));
    seek.style.setProperty('--p', (frac * 100).toFixed(2) + '%');
  }

  function togglePlay() {
    if (state.epIndex < 0) return;
    /* لسه بيحمّل: الضغط بيلغي التحميل ويقفل الصوت خالص، مش يشغّله */
    if (state.buffering) {
      state.cancelled = true;
      killFrame();
      setBuffering(false);
      setPlayingUI(false);
      posEl.textContent = fmt(state.pos / 1000);
      return;
    }
    if (state.playing) { pausePlayback(); return; }
    if (!widget) { playEpisode(state.seriesIndex, state.epIndex, true, state.pos > 2000 ? state.pos / 1000 : 0); return; }
    state.cancelled = false;
    setBuffering(true);
    try { widget.play(); } catch (e) {}
    startWatch();
  }

  /* إيقاف مؤقت عادي: بيفضل واقف على نفس الموضع */
  function pausePlayback() {
    setBuffering(false);
    setPlayingUI(false);
    if (widget) { try { widget.pause(); } catch (e) {} }
  }

  /* بنوقف التشغيل ونلغي أي تحميل لسه ما بدأش (عشان الصوت ما يشتغلش لوحده بعدين) */
  function stopPlayback() {
    state.cancelled = true;
    killFrame();
    setBuffering(false);
    setPlayingUI(false);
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

  setInterval(function () {
    var s = SERIES[state.seriesIndex];
    if (s && state.epIndex >= 0 && state.pos > 0) store.save(s.id, state.epIndex, state.pos);
  }, 5000);

  /* ---------- routing ---------- */
  function route() {
    var h = location.hash || '#/';
    var mS = h.match(/^#\/s\/(.+)$/);
    var mH = h.match(/^#\/sh\/(.+)$/);
    if (mS) {
      var hit = seriesById(decodeURIComponent(mS[1]));
      if (hit) { renderSeries(hit.i); return; }
    }
    /* التنقل بين الصفحات ما بيلمسش الصوت: الدرس بيفضل شغال زي ما هو،
       وشريط الكاسيت بيفضل ظاهر بحالته. التحكم بس من زرار التشغيل/الإيقاف.
       لو كان واقف، بيفضل واقف (مافيش تشغيل تلقائي لما نرجع للرئيسية). */
    if (mH) { renderSheikh(decodeURIComponent(mH[1])); return; }
    renderHome();
  }
  window.addEventListener('hashchange', route);
  route();

  window.__sharit = { state: state, play: playEpisode, widget: function () { return widget; }, hero: function () { return { show: heroShow, idx: function () { return heroIdx; }, count: heroCount, hold: heroHold }; } };
})();
