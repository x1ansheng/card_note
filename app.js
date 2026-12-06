/* ==================================================================
   app.js —— 界面逻辑
   ================================================================== */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var R = window.NoteRender;

  // 界面版本号：手机上用它确认是不是拿到了最新代码
  // ⚠ 每次大改都要升！2026-10-11：上一轮忘了升，用户在手机上分不清新旧（显示的还是 10-10-9）
  var APP_VERSION = '2026-12-06-1';

  /* 分类颜色跟着主题走：
     宣纸用传统矿物色（赭石/花青/藤黄/胭脂/松绿/黛…），和纸感统一；
     琉璃用参考图那套"珊瑚橙 / 天蓝 / 薄荷绿 / 淡紫"的柔和彩色，压在玻璃上很亮；
     清透用低饱和的粉彩（蓝/珊瑚/薄荷/淡紫…），只做点缀、不抢内容；
     极简用灰阶，不出现任何彩色。
     —— 上一版是六七个鲜亮的糖果色，在纸感底子上很跳，用户明确说"和背景冲突"。 */
  var PALETTES = {
    xuan: ['#8c5a3c', '#4f6b74', '#96702a', '#8f4453', '#556b4d', '#5a5f78', '#8a5a5a', '#6b6a3f'],
    li:   ['#e0836a', '#5b8def', '#3fae8a', '#9a7de0', '#c99a3f', '#4aa8c9', '#c96a8e', '#6f8aa6'],
    jian: ['#2f2f2f', '#5a5a56', '#7d7d78', '#3f3f3c', '#6a6a65', '#4a4a46', '#8a8a85', '#222220'],
    qing: ['#5d7fd0', '#d9816a', '#44a58c', '#9382cf', '#c79a44', '#4f9db5', '#c76d92', '#6b83a3']
  };
  function palette() {
    var t = document.documentElement.dataset.theme || 'xuan';
    return PALETTES[t] || PALETTES.xuan;
  }

  /* 卡片墙密度：每档对应 style.css 里的 .board.d-xxx（字号 / 行数 / 留白会一起变） */
  var DENSITY = [
    { key: 'xs', label: '紧凑' },
    { key: 's', label: '小' },
    { key: 'm', label: '中' },
    { key: 'l', label: '大' },
    { key: 'xl', label: '特大' },
    { key: 'full', label: '单列' }
  ];
  /* 阅读区大小：面板宽度 + 正文字号基准（A+/A- 的倍数再叠乘上去） */
  var RSIZES = [
    { key: 'rs-0', label: '舒适', fs: 16.4 },
    { key: 'rs-1', label: '宽', fs: 17.4 },
    { key: 'rs-2', label: '全屏', fs: 18.6 }
  ];

  /* ---------------- 主题（四套，侧栏底部切换，记住选择） ---------------- */
  /* 每套主题对应的浏览器界面色（手机/平板顶上那条状态栏、地址栏的颜色）。
     这里以前是 index.html 里写死的 <meta name="theme-color" content="#12b8a6">，
     换主题它不跟着变 —— 手机上永远是顶上一道旧青绿。现在跟着主题走。 */
  var THEME_META = { xuan: '#f7f2e7', li: '#f1f4fa', jian: '#f2f2f0', qing: '#ececee' };
  var THEMES = { xuan: 1, li: 1, jian: 1, qing: 1 };
  function applyTheme(t) {
    if (!THEMES[t]) {
      // 认不出的主题名一律回落到宣纸，但**要出声**：静默回落踩过坑 ——
      // 改主题名时漏改了一处调用，页面看着"正常"，其实一直在用宣纸，很难发现。
      if (window.console && console.warn) console.warn('[卡片笔记] 未知主题「' + t + '」，已回落到宣纸');
      t = 'xuan';
    }
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('cn.theme', t); } catch (e) { /* 隐私模式写不进就算了 */ }
    var mt = document.querySelector('meta[name="theme-color"]');
    if (mt) mt.setAttribute('content', THEME_META[t] || THEME_META.xuan);
    $$('#themeDots .tdot').forEach(function (b) { b.classList.toggle('on', b.dataset.theme === t); });
    // 分类颜色是跟着主题走的一套色，换主题要重新映射并重画
    if (state.categories.length) refreshColors();
  }
  function currentTheme() {
    try {
      var t = localStorage.getItem('cn.theme') || 'xuan';
      return THEMES[t] ? t : 'xuan';
    } catch (e) { return 'xuan'; }
  }

  function readInt(key, def, min, max) {
    var v = parseInt(localStorage.getItem(key), 10);
    return (isFinite(v) && v >= min && v <= max) ? v : def;
  }

  var state = {
    cards: [],
    categories: [],
    current: '__all__',
    sort: localStorage.getItem('cn.sort') || 'updated',
    view: localStorage.getItem('cn.view') || 'grid',
    density: readInt('cn.density', 2, 0, DENSITY.length - 1),
    readerSize: readInt('cn.readerSize', 0, 0, RSIZES.length - 1),
    query: '',
    hits: null,          // 搜索结果
    selected: {},        // 被勾选的卡片 id
    selectMode: false,
    loading: false,
    sig: '',
    booted: false,
    lastSync: ''
  };

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- 拖动排序：顺序存在本机 ----------------
     顺序只是"看起来的偏好"，不写进 .md、也不进云同步 —— 和排序方式、视图、
     卡片大小一样存在 localStorage 里，每台设备各管各的。 */
  function readJson(key, def) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? def : v; }
    catch (e) { return def; }
  }
  function catOrderNames() {
    var a = readJson('cn.catOrder', []);
    return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : [];
  }
  function saveCatOrder(names) {
    try { localStorage.setItem('cn.catOrder', JSON.stringify(names)); } catch (e) { /* 隐私模式写不进就算了 */ }
  }
  function cardOrderMap() {
    var m = readJson('cn.cardOrder', {});
    return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {};
  }
  function cardOrderFor(cat) {
    var a = cardOrderMap()[cat];
    return (Array.isArray(a) && a.length) ? a : null;
  }
  function saveCardOrder(cat, ids) {
    var m = cardOrderMap();
    m[cat] = ids;
    try { localStorage.setItem('cn.cardOrder', JSON.stringify(m)); } catch (e) { /* 同上 */ }
  }
  /** 侧栏显示顺序：拖过的按拖的顺序排；没记录过的（新类别）跟在最后，保持"卡片多的在前" */
  function displayCategories() {
    var order = catOrderNames();
    if (!order.length) return state.categories;
    var pos = {};
    order.forEach(function (n, i) { pos[n] = i; });
    return state.categories.slice().sort(function (a, b) {
      var ia = pos[a.name], ib = pos[b.name];
      if (ia === undefined && ib === undefined) return 0;   // 都排过：维持服务器的默认序
      if (ia === undefined) return 1;
      if (ib === undefined) return -1;
      return ia - ib;
    });
  }
  /** 卡片能不能拖动排序：只在某一个类别视图下（「全部卡片」里跨类别拖动没有意义） */
  function canReorderCards() {
    return state.current !== '__all__' && !state.hits;
  }

  /* ---------------- 拖动排序引擎 ----------------
     鼠标：按住直接拖（移动 5px 以上才算拖动，否则仍当作点击）。
     触摸：按住不动 0.22 秒后进入拖动（否则当作滚动 / 点击）—— 手机上不这样
           就没法和"上下滚动列表"区分开。
     拖动时直接改 DOM 里的顺序；松手后把新顺序交给 onCommit 保存。 */
  function makeReorder(container, opts) {
    var itemSel = opts.itemSelector;
    var ignoreSel = opts.ignore || '.cat-more,.card-more';
    var scroller = opts.scroller || container;
    var drag = null;          // { el, started, moved, travel, sx, sy, touch, timer }
    var rafId = 0, step = 0, swallowT = null;

    function items() {
      var arr = Array.prototype.slice.call(container.children).filter(function (el) {
        return el.matches && el.matches(itemSel) && !(opts.pinned && opts.pinned(el));
      });
      // 层级固定的列表（类别树）：只跟同一层的兄弟排，跨层拖不动，
      // 否则子节点会被拖到根层显示出错位，刷新后又弹回去。
      if (opts.levelOf && drag) {
        var lv = opts.levelOf(drag.el);
        arr = arr.filter(function (el) { return opts.levelOf(el) === lv; });
      }
      return arr;
    }
    function idOf(el) { return opts.getId ? opts.getId(el) : el.dataset.id; }

    function begin(el, x, y, touch, ev) {
      if (drag) return;
      var ign = ev.target.closest && ev.target.closest(ignoreSel);
      if (ign && ign !== el) return;            // 点的是"⋯"之类的按钮，不当作拖动
      drag = { el: el, started: false, moved: false, travel: 0, sx: x, sy: y, touch: !!touch, timer: null };
      if (touch) {
        drag.timer = setTimeout(function () { if (drag && drag.el === el) activate(); }, 220);
      }
    }

    function activate() {
      if (!drag || drag.started) return;
      if (opts.canDrag && !opts.canDrag(drag.el)) {
        if (opts.onBlocked) opts.onBlocked(drag.el);
        clear();
        return;
      }
      drag.started = true;
      if (drag.timer) { clearTimeout(drag.timer); drag.timer = null; }
      drag.el.classList.add('dragging');
      container.classList.add('reorder-active');
      document.body.classList.add('reordering');
      scroller.style.scrollBehavior = 'auto';
      if (!rafId) rafId = requestAnimationFrame(autoScroll);
    }

    function clear() {
      if (!drag) return;
      if (drag.timer) clearTimeout(drag.timer);
      drag.el.classList.remove('dragging');
      container.classList.remove('reorder-active');
      document.body.classList.remove('reordering');
      scroller.style.scrollBehavior = '';
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      step = 0;
      drag = null;
    }

    function place(x, y) {
      var els = items();
      var d = drag.el;
      // 先把矩形量出来，并顺便判断是不是"多列网格"：
      // 单列（清单视图 / 单列密度 / 手机）里同一行的左边界都相同；出现不同左边界就是多列。
      // 注意要把被拖的那张排除在外：它带 scale 变换，矩形会偏，不能拿来判断列数。
      var rects = [], grid = false, rowTop = null, rowLeft = null;
      for (var i = 0; i < els.length; i++) {
        if (els[i] === d) continue;
        var rr0 = els[i].getBoundingClientRect();
        rects.push({ el: els[i], r: rr0 });
        if (rowTop === null) { rowTop = rr0.top; rowLeft = rr0.left; }
        else if (Math.abs(rr0.top - rowTop) <= 8 && Math.abs(rr0.left - rowLeft) > 8) grid = true;
      }
      var best = null, bestD = Infinity, before = true;
      for (var k = 0; k < rects.length; k++) {
        var r = rects[k].r;
        var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        // 网格里取"最近的一块"（纵向权重更高，免得同一行左右晃就乱跳）；单列里就只看上下
        var dist = grid ? Math.abs(cy - y) * 1.15 + Math.abs(cx - x) * 0.28 : Math.abs(cy - y);
        if (dist < bestD) {
          bestD = dist; best = rects[k].el;
          if (grid) {
            var sameRow = y >= r.top && y <= r.bottom;
            before = sameRow ? (x < cx) : (y < cy);
          } else {
            before = y < cy;
          }
        }
      }
      if (!best) { if (container.lastElementChild !== d) { container.appendChild(d); drag.moved = true; } return; }
      var kids = els.filter(function (el) { return el !== d; });
      var bi = kids.indexOf(best);
      var ref = before ? kids[bi] : (kids[bi + 1] || null);
      if (ref === d.nextElementSibling) return;     // 已经在这个位置了，不动 DOM（免得白抖一下）
      if (!ref && !d.nextElementSibling) return;
      container.insertBefore(d, ref);
      drag.moved = true;
    }

    function autoScroll() {
      rafId = 0;
      if (!drag || !drag.started) return;
      if (step) scroller.scrollTop += step;
      rafId = requestAnimationFrame(autoScroll);
    }
    function setScroll(y) {   // 靠近上下边缘时自动滚，方便把卡片拖到看不见的地方
      var r = scroller.getBoundingClientRect();
      var m = 72, v = 0;
      if (y < r.top + m) v = (y - r.top - m) / 3;
      else if (y > r.bottom - m) v = (r.bottom - m - y) / 3;
      step = Math.max(-26, Math.min(26, v));
    }

    function geo(e) {
      if (e.touches && e.touches.length) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
      return { x: e.clientX, y: e.clientY };
    }
    function track(a) { drag.travel = Math.max(drag.travel, Math.abs(a.x - drag.sx) + Math.abs(a.y - drag.sy)); }

    function onMouseMove(e) {
      if (!drag || drag.touch) return;
      if (!drag.started) {
        if (Math.abs(e.clientX - drag.sx) < 5 && Math.abs(e.clientY - drag.sy) < 5) return;
        activate();
        if (!drag) return;                      // activate 里可能因为不允许拖动而中止
      }
      e.preventDefault();
      track({ x: e.clientX, y: e.clientY });
      place(e.clientX, e.clientY);
      setScroll(e.clientY);
    }
    function onTouchMove(e) {
      if (!drag || !drag.touch) return;
      var a = geo(e);
      if (!drag.started) {
        if (Math.abs(a.x - drag.sx) > 8 || Math.abs(a.y - drag.sy) > 8) clear();   // 先划动 = 想滚动，放弃拖动
        return;
      }
      if (e.cancelable) e.preventDefault();      // 拖动中别让页面跟着滚
      track(a);
      place(a.x, a.y);
      setScroll(a.y);
    }
    function onEnd() {
      if (!drag) return;
      var d = drag;
      if (!d.started) { clear(); return; }
      var ids = items().map(idOf);
      var moved = d.moved, travel = d.travel;
      clear();
      if (moved && opts.onCommit) opts.onCommit(ids);
      if (moved || travel > 12) swallowClick();  // 真拖过就别再触发"打开卡片 / 切换类别"
    }
    function swallowClick() {
      var h = function (ev) { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', h, true);
      clearTimeout(swallowT);
      swallowT = setTimeout(function () { document.removeEventListener('click', h, true); }, 400);
    }

    container.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      var el = e.target.closest && e.target.closest(itemSel);
      if (!el || !container.contains(el)) return;
      begin(el, e.clientX, e.clientY, false, e);
    });
    container.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      var el = e.target.closest && e.target.closest(itemSel);
      if (!el || !container.contains(el)) return;
      begin(el, e.touches[0].clientX, e.touches[0].clientY, true, e);
    }, { passive: true });
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('mouseup', onEnd);
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', clear);
  }

  /* ---------------- 小工具 ---------------- */
  function catColor(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    var p = palette();
    return p[h % p.length];
  }

  /** 按类别在列表里的顺序分配颜色，保证相邻类别颜色差别明显 */
  function buildColorMap() {
    state.colorMap = {};
    var p = palette();
    state.categories.forEach(function (c, i) { state.colorMap[c.name] = p[i % p.length]; });
  }
  /** 换主题时分类颜色也要跟着换一套，所以要重新映射并重画 */
  function refreshColors() {
    buildColorMap();
    renderSidebar();
    renderBoard();
  }
  function colorOf(name) {
    return (state.colorMap && state.colorMap[name]) || catColor(name || '未分类');
  }

  function parseTime(s) {
    if (!s) return null;
    var m = String(s).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) { var d = new Date(s); return isNaN(d) ? null : d; }
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  }

  function relTime(s) {
    var d = parseTime(s);
    if (!d) return s || '';
    var diff = (Date.now() - d.getTime()) / 1000;
    if (diff < -60) return fmtDate(d);
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
    if (diff < 86400 * 2) return '昨天';
    if (diff < 86400 * 30) return Math.floor(diff / 86400) + ' 天前';
    if (diff < 86400 * 365) return Math.floor(diff / 86400 / 30) + ' 个月前';
    return fmtDate(d);
  }
  function fmtDate(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fmtDateTime(d) {
    return fmtDate(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function toast(msg, kind) {
    var wrap = $('#toastWrap');
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { el.remove(); }, 260);
    }, kind === 'err' ? 3600 : 2200);
  }

  function svgIcon(id) { return '<svg><use href="#' + id + '"/></svg>'; }

  /* ---------------- API ---------------- */
  // 两种运行模式：
  //   api   —— 电脑上跑着 Node 服务，数据是硬盘上的真实 .md 文件（原样不变）
  //   local —— 手机/Pad/纯网页，没有服务，数据存在浏览器本地，靠同步与云端对齐
  var MODE = { local: false };

  function detectMode() {
    // 调试/演示用：网址后加 ?local=1 可以强制走本地存储模式
    if (/[?&]local=1/.test(location.search)) { MODE.local = true; return Promise.resolve(); }
    if (location.protocol === 'file:') { MODE.local = true; return Promise.resolve(); }
    return fetch('/api/ping', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { MODE.local = !(j && j.ok); })
      .catch(function () { MODE.local = true; });
  }

  function api(path, opts) {
    opts = opts || {};
    // 任何"写操作"成功后，都安排一次延迟自动推送（改完 20 秒推到云端）
    var mutating = (opts.method || 'GET') === 'POST' && /^\/api\/(card|category|import)/.test(path);
    var done = function (j) {
      if (mutating) scheduleAutoSync();
      return j;
    };
    if (MODE.local && window.LocalAPI) {
      return Promise.resolve()
        .then(function () { return window.LocalAPI.handle(path, opts); })
        .then(done)
        .catch(function (e) { throw new Error(e && e.message ? e.message : String(e)); });
    }
    var init = { method: opts.method || 'GET', headers: {} };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('请求失败 ' + r.status));
        return j;
      });
    }).then(done);
  }

  /* ---------------- 加载 & 渲染 ---------------- */
  function load(silent) {
    if (state.loading) return Promise.resolve();
    // 正在拖动排序时别重画（会把拖到一半的元素换掉）
    if (silent && document.body.classList.contains('reordering')) return Promise.resolve();
    state.loading = true;
    return api('/api/state').then(function (d) {
      var cards = d.cards || [];
      var sig = cards.map(function (c) { return c.id + ':' + c.updated + ':' + c.title + ':' + c.cat; }).join('|');
      var changed = sig !== state.sig;
      state.cards = cards;
      state.categories = d.categories || [];
      buildColorMap();
      // 注意：这里要的是"云端同步时间"，不是"刚刚刷新数据的时间"。
      // 电脑版由服务返回真实同步时间；手机版读本地记录的。
      state.lastSync = MODE.local ? (localStorage.getItem('cn.lastSync') || '') : (d.lastSync || '');
      state.sig = sig;
      state.loading = false;
      $('#brandSub').textContent = (MODE.local ? '本地存储 · ' : '文件夹 · ') +
        state.cards.length + ' 张 · ' + state.categories.length + ' 类';
      if (silent && !changed) {
        $('#toolsRight').innerHTML = state.lastSync ? ('云端同步 ' + state.lastSync.slice(11)) : '尚未同步';
        return;
      }
      renderSidebar();
      renderBoard();
      if (!state.booted) { state.booted = true; openFromHash(); }
    }).catch(function (e) {
      state.loading = false;
      $('#brandSub').textContent = '连接断开';
      boardMessage('无法连接到本地服务', '请确认后台的黑色命令行窗口还开着。如果已经关掉，双击「启动卡片笔记.bat」重新打开。');
    });
  }

  function currentCards() {
    if (state.hits) {
      var map = {};
      state.cards.forEach(function (c) { map[c.id] = c; });
      return state.hits.map(function (h) {
        var c = map[h.id] || { id: h.id, title: h.title, cat: h.cat, tags: [], updated: '' };
        return Object.assign({}, c, { _snippet: h.snippet, _count: h.count });
      });
    }
    var list = state.current === '__all__' ? state.cards.slice()
      : state.cards.filter(function (c) { return c.cat === state.current; });
    return sortCards(list);
  }

  function sortCards(list) {
    var s = state.sort;
    // 手动排序：只认本机记下来的顺序。没记过的（后来新建、或刚从别的类别移过来）
    // 一律放最上面，免得新卡片沉到长长的列表底部看不见。
    if (s === 'manual') {
      var saved = state.current === '__all__' ? null : cardOrderFor(state.current);
      if (saved) {
        var pos = {};
        saved.forEach(function (id, i) { pos[id] = i; });
        var known = [], fresh = [];
        list.forEach(function (c) { (pos[c.id] === undefined ? fresh : known).push(c); });
        known.sort(function (a, b) { return pos[a.id] - pos[b.id]; });
        fresh.sort(function (a, b) { return (a.updated || '') < (b.updated || '') ? 1 : -1; });
        return fresh.concat(known);
      }
      s = 'updated';
    }
    return list.slice().sort(function (a, b) {
      if (s === 'pinned') {
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
        return a.updated < b.updated ? 1 : -1;
      }
      if (s === 'title') return String(a.title).localeCompare(String(b.title), 'zh');
      if (s === 'created') return (a.created || '') < (b.created || '') ? 1 : -1;
      return (a.updated || '') < (b.updated || '') ? 1 : -1;
    });
  }

  /* ---------------- 类别树 ----------------
     类别名用 / 表示父子两级（「神经网络/Transformer」），磁盘上就是真嵌套目录。
     这里把它组织成树，侧栏按层级缩进显示。 */
  function collapsedCats() {
    var a = readJson('cn.catCollapsed', []);
    return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : [];
  }
  function setCatCollapsed(name, fold) {
    var a = collapsedCats().filter(function (n) { return n !== name; });
    if (fold) a.push(name);
    try { localStorage.setItem('cn.catCollapsed', JSON.stringify(a)); } catch (e) { /* 同上 */ }
  }

  function buildCatTree() {
    var map = {}, roots = [];
    // 先按用户拖过的顺序走一遍，兄弟节点的先后就跟这个顺序一致
    displayCategories().forEach(function (c) {
      map[c.name] = { name: c.name, count: c.count || 0, total: c.count || 0, depth: c.depth || 1, children: [] };
    });
    // 父类目录不存在时（只在磁盘上建了子目录）补一个占位父节点，否则子类会凭空消失
    Object.keys(map).forEach(function (n) {
      var i = n.lastIndexOf('/');
      if (i > 0) {
        var p = n.slice(0, i);
        if (!map[p]) map[p] = { name: p, count: 0, total: 0, depth: 1, children: [], ghost: true };
      }
    });
    Object.keys(map).forEach(function (n) {
      var node = map[n];
      var i = n.lastIndexOf('/');
      var parent = i > 0 ? map[n.slice(0, i)] : null;
      if (parent) parent.children.push(node); else roots.push(node);
    });
    // 「未分类」放该层最后：它是兜底容器，不该夹在 Transformer、Mamba 中间
    Object.keys(map).forEach(function (n) {
      map[n].children.sort(function (a, b) {
        var an = /\/未分类$/.test(a.name) ? 1 : 0;
        var bn = /\/未分类$/.test(b.name) ? 1 : 0;
        return an - bn;
      });
    });
    // 总数含子类：父类上显示 7 + 13 = 20，比只显示 7 更符合"包含"的直觉
    var sum = function (n) {
      n.total = n.count;
      n.children.forEach(function (c) { n.total += sum(c); });
      return n.total;
    };
    roots.forEach(sum);
    return roots;
  }

  function renderSidebar() {
    var list = $('#catList');
    var frag = document.createDocumentFragment();
    var collapsed = collapsedCats();

    var mk = function (node, depth) {
      var name = node.name;
      var label = name.slice(name.lastIndexOf('/') + 1);
      var hasKids = node.children.length > 0;
      var folded = collapsed.indexOf(name) >= 0;
      var b = document.createElement('button');
      b.className = 'cat-item' + (state.current === name ? ' on' : '') + (hasKids ? ' has-kids' : '');
      b.dataset.cat = name;
      b.dataset.depth = depth;
      b.style.setProperty('--d', depth);
      b.title = hasKids ? (node.total + ' 张（含 ' + node.children.length + ' 个子类）') : (node.count + ' 张');
      b.innerHTML =
        (hasKids
          ? '<span class="cat-caret' + (folded ? ' folded' : '') + '" data-fold="' + name + '" role="button" title="展开 / 折叠">' + svgIcon('i-chev') + '</span>'
          : '<span class="cat-caret cat-caret-none"></span>') +
        '<span class="cat-dot" style="background:' + (node.ghost ? 'var(--line-2)' : colorOf(name)) + '"></span>' +
        '<span class="cat-name"></span>' +
        '<span class="cat-count">' + node.total + '</span>' +
        '<span class="cat-more" data-more="' + name + '" title="重命名 / 移动 / 删除">' + svgIcon('i-menu') + '</span>';
      b.querySelector('.cat-name').textContent = label;
      b.addEventListener('click', function (ev) {
        var fold = ev.target.closest('[data-fold]');
        if (fold) { ev.stopPropagation(); setCatCollapsed(name, collapsed.indexOf(name) < 0); renderSidebar(); return; }
        if (ev.target.closest('[data-more]')) { openCatMenu(ev.target.closest('[data-more]'), name); return; }
        state.current = name;
        state.query = '';
        $('#searchInput').value = '';
        $('#btnClearSearch').hidden = true;
        clearSearch();
        clearSelection();
        renderSidebar();
        renderBoard();
        $('#board').scrollTop = 0;
      });
      b.addEventListener('contextmenu', function (ev) {
        ev.preventDefault();
        openCatMenu(b, name);
      });
      return b;
    };

    var allCount = state.cards.length;
    var all = document.createElement('button');
    all.className = 'cat-item cat-all' + (state.current === '__all__' ? ' on' : '');
    all.dataset.cat = '__all__';
    all.dataset.depth = '0';
    all.style.setProperty('--d', 0);
    all.innerHTML =
      '<span class="cat-caret cat-caret-none"></span>' +
      '<span class="cat-dot" style="background:var(--accent)"></span>' +
      '<span class="cat-name">全部卡片</span>' +
      '<span class="cat-count">' + allCount + '</span>';
    all.addEventListener('click', function () {
      state.current = '__all__';
      state.query = '';
      $('#searchInput').value = '';
      $('#btnClearSearch').hidden = true;
      clearSearch();
      clearSelection();
      renderSidebar();
      renderBoard();
      $('#board').scrollTop = 0;
    });
    frag.appendChild(all);

    var walk = function (nodes, depth) {
      nodes.forEach(function (n) {
        frag.appendChild(mk(n, depth));
        if (n.children.length && collapsed.indexOf(n.name) < 0) walk(n.children, depth + 1);
      });
    };
    walk(buildCatTree(), 0);

    list.innerHTML = '';
    list.appendChild(frag);
  }

  /* 选父类：只列顶层类别，外加一个「移到顶层」。
     和移动卡片共用同一个弹窗，只是把底部"新建"输入框藏起来（这里不需要）。 */
  function pickCategoryParent(catName) {
    return new Promise(function (resolve) {
      pickerResolve = resolve;
      var label = catName.slice(catName.lastIndexOf('/') + 1);
      $('#pickerTitle').textContent = '把「' + label + '」放到哪里？';
      $('#pickerSub').textContent = '选一个类别，它就变成那个类别的子类；选「移到顶层」回到最外层。';
      var list = $('#pickerList');
      list.innerHTML = '';
      var frag = document.createDocumentFragment();

      var mkItem = function (name, text, isRoot) {
        var b = document.createElement('button');
        b.className = 'picker-item';
        b.innerHTML = '<span class="cat-dot" style="background:' + (isRoot ? 'var(--line-2)' : colorOf(name)) + '"></span>' +
          '<span class="cat-name"></span>';
        b.querySelector('.cat-name').textContent = text;
        b.addEventListener('click', function () { closePicker(name); });
        frag.appendChild(b);
      };

      mkItem('', '移到顶层（不放在任何类别下面）', true);
      state.categories
        .filter(function (c) {
          return c.depth !== 2 && c.name !== catName && c.name.indexOf(catName + '/') !== 0;
        })
        .forEach(function (c) { mkItem(c.name, c.name, false); });

      list.appendChild(frag);
      var newBox = $('.picker-new');
      if (newBox) newBox.hidden = true;
      $('#pickerNew').value = '';
      var el = $('#picker');
      el.hidden = false;
      requestAnimationFrame(function () { el.classList.add('open'); });
    });
  }

  function moveCatInto(name, parent) {
    api('/api/category/move', { method: 'POST', body: { from: name, parent: parent || '' } })
      .then(function (r) {
        var newName = r.name || name;
        remapCategoryOrder(name, newName);
        if (state.current === name || state.current.indexOf(name + '/') === 0) {
          state.current = newName + state.current.slice(name.length);
        }
        toast(parent ? '已移入「' + parent + '」' : '已移到顶层', 'ok');
        return load(true);
      })
      .catch(function (e) { toast('移动失败：' + e.message, 'err'); });
  }

  function newSubCategory(parent) {
    if (parent.indexOf('/') > 0) { toast('已经是最深一级，不能再往下建', 'err'); return; }
    var v = prompt('在「' + parent + '」下面新建子类别：\n例如：未分类、Transformer', '');
    if (!v) return;
    api('/api/category', { method: 'POST', body: { name: parent + '/' + v } }).then(function (r) {
      toast('子类别「' + r.name + '」已创建', 'ok');
      setCatCollapsed(parent, false);
      return load(true);
    }).catch(function (e) { toast('创建失败：' + e.message, 'err'); });
  }

  function openCatMenu(anchor, name) {
    closeCatMenu();
    var r = anchor.getBoundingClientRect();
    var menu = document.createElement('div');
    menu.className = 'popmenu';
    var isChild = name.indexOf('/') > 0;
    menu.innerHTML =
      '<button data-act="rename">' + svgIcon('i-edit') + '<span>重命名类别</span></button>' +
      (isChild ? '' : '<button data-act="sub">' + svgIcon('i-folder') + '<span>新建子类别…</span></button>') +
      '<button data-act="new">' + svgIcon('i-plus') + '<span>在此类别新建卡片</span></button>' +
      '<button data-act="into">' + svgIcon('i-move') + '<span>移入其他类别…</span></button>' +
      (isChild ? '<button data-act="top">' + svgIcon('i-chev') + '<span>移到顶层</span></button>' : '') +
      '<button data-act="delete" class="danger">' + svgIcon('i-trash') + '<span>删除类别</span></button>';
    document.body.appendChild(menu);
    menu.style.left = Math.min(r.left, window.innerWidth - 200) + 'px';
    menu.style.top = Math.min(r.bottom + 6, window.innerHeight - 290) + 'px';
    menu.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button');
      if (!btn) return;
      var act = btn.dataset.act;
      closeCatMenu();
      if (act === 'rename') renameCategory(name);
      if (act === 'sub') newSubCategory(name);
      if (act === 'new') openEditor(null, name);
      if (act === 'into') {
        pickCategoryParent(name).then(function (parent) {
          if (parent === null) return;          // 取消
          moveCatInto(name, parent);
        });
      }
      if (act === 'top') moveCatInto(name, '');
      if (act === 'delete') deleteCategory(name);
    });
    setTimeout(function () { document.addEventListener('click', closeCatMenu, { once: true }); }, 0);
  }
  function closeCatMenu() {
    var m = $('.popmenu');
    if (m) m.remove();
  }

  /* ---------------- 手机端的抽屉侧栏 ----------------
     body 上挂 side-open 是为了两件事：
       1. 让遮罩淡入（CSS 里 body.side-open .side-backdrop）
       2. 抽屉打开时锁住底层页面滚动，手指在遮罩上乱划不会把卡片墙带动   */
  function openSide() {
    $('#sidebar').classList.add('open');
    document.body.classList.add('side-open', 'locked');
  }
  function closeSide() {
    var el = $('#sidebar');
    if (!el || !el.classList.contains('open')) return;
    el.classList.remove('open');
    document.body.classList.remove('side-open');
    // locked 是共用的：只有阅读页/编辑弹窗/设置弹窗都没开时才解开
    var busy = ed.open || !$('#reader').hidden || !$('#settings').hidden || !$('#modal').hidden;
    if (!busy) document.body.classList.remove('locked');
  }

  function boardMessage(title, sub, btnText, btnFn) {
    var board = $('#board');
    board.innerHTML = '';
    var el = document.createElement('div');
    el.className = 'empty';
    el.innerHTML = emptyArt() + '<h3></h3><p></p>';
    el.querySelector('h3').textContent = title;
    el.querySelector('p').textContent = sub || '';
    if (btnText) {
      var b = document.createElement('button');
      b.className = 'primary-btn';
      b.innerHTML = svgIcon('i-plus') + '<span></span>';
      b.querySelector('span').textContent = btnText;
      b.addEventListener('click', btnFn);
      el.appendChild(b);
    }
    board.appendChild(el);
  }

  /* 空状态插画：颜色全部交给 style.css 的 .empty-art 系列规则（走语义变量），
     JS 里不再写死任何色值 —— 以前这里写死了青绿，四套主题下都泛蓝。 */
  function emptyArt() {
    return '<svg class="empty-art" viewBox="0 0 120 120" fill="none">' +
      '<rect x="18" y="26" width="66" height="80" rx="10"/>' +
      '<rect x="28" y="18" width="66" height="80" rx="10" stroke-width="2"/>' +
      '<circle cx="44" cy="40" r="6"/>' +
      '<rect x="56" y="36" width="26" height="5" rx="2.5"/>' +
      '<rect x="40" y="56" width="42" height="5" rx="2.5"/>' +
      '<rect x="40" y="69" width="34" height="5" rx="2.5"/>' +
      '<rect x="40" y="82" width="24" height="5" rx="2.5"/>' +
      '<circle cx="96" cy="86" r="15"/>' +
      '<path d="M96 79v14M89 86h14" stroke-width="2.6" stroke-linecap="round"/>' +
      '</svg>';
  }

  /* ---------------- 卡片大小（密度） ---------------- */
  function applyDensity() {
    var board = $('#board');
    var d = DENSITY[state.density];
    DENSITY.forEach(function (x) { board.classList.remove('d-' + x.key); });
    board.classList.add('d-' + d.key);
    var label = $('#densLabel');
    if (label) label.textContent = d.label;
    var minus = $('#densMinus'), plus = $('#densPlus');
    if (minus) minus.disabled = state.density === 0;
    if (plus) plus.disabled = state.density === DENSITY.length - 1;
    var wrap = $('#densityWrap');
    if (wrap) wrap.hidden = state.view === 'list';   // 列表视图下没有"卡片大小"可言
    localStorage.setItem('cn.density', String(state.density));
  }

  function stepDensity(delta) {
    var next = Math.min(DENSITY.length - 1, Math.max(0, state.density + delta));
    if (next === state.density) return;
    state.density = next;
    applyDensity();
  }

  function renderBoard() {
    var board = $('#board');
    board.className = 'board ' + (state.view === 'list' ? 'list' : 'grid') +
      (canReorderCards() ? ' board--sortable' : '');
    applyDensity();

    var list = currentCards();
    var title = state.current === '__all__' ? '全部卡片' : state.current;

    if (state.hits) {
      $('#boardTitle').textContent = '搜索：' + state.query;
      $('#boardSub').textContent = '找到 ' + state.hits.length + ' 张相关卡片';
      $('#toolsRight').innerHTML = '按相关度排序 · 清空搜索可返回';
      $('#boardCount').textContent = state.hits.length + ' 张';
    } else {
      $('#boardTitle').textContent = title;
      var sub = list.length + ' 张卡片';
      if (state.current !== '__all__') {
        var cat = state.categories.filter(function (c) { return c.name === state.current; })[0];
        if (cat) sub = cat.count + ' 张卡片 · 文件夹：笔记/' + state.current + '/';
      }
      $('#boardSub').textContent = sub;
      $('#toolsRight').innerHTML = state.lastSync ? ('云端同步 ' + state.lastSync.slice(11)) : '尚未同步';
      // 手机上顶栏副标题被隐藏，卡片数量放到工具条里显示
      $('#boardCount').textContent = list.length + ' 张';
    }

    board.innerHTML = '';
    if (!list.length) {
      if (state.hits) boardMessage('没有找到匹配的内容', '换个关键词试试，或者清空搜索框。');
      else if (state.current === '__all__') {
        boardMessage('还没有任何卡片', '点击「新建卡片」写下第一张，它会自动保存成 笔记/类别/标题.md 文件。', '新建第一张卡片', function () { openEditor(null, ''); });
      } else {
        boardMessage('这个类别还是空的', '在这个类别下写第一张卡片吧。', '新建卡片', function () { openEditor(null, state.current); });
      }
      return;
    }

    var frag = document.createDocumentFragment();
    list.forEach(function (card, i) {
      var el = document.createElement('article');
      el.className = 'card';
      el.dataset.id = card.id;
      el.style.setProperty('--cat-color', colorOf(card.cat || '未分类'));
      el.style.animationDelay = Math.min(i * 26, 340) + 'ms';

      var tags = (card.tags || []).slice(0, 3).map(function (t) {
        return '<span class="tag">' + R.escapeHtml(t) + '</span>';
      }).join('');

      var main = document.createElement('div');
      main.className = 'card-main';
      main.innerHTML =
        '<div class="card-top">' +
          '<span class="card-cat"></span>' +
          (card.pinned ? '<span class="card-pin" title="已置顶">' + svgIcon('i-star') + '</span>' : '') +
          (card.annotCount ? '<span class="card-an" title="' + card.annotCount + ' 处批注"></span>' : '') +
          '<span class="card-date"></span>' +
        '</div>' +
        '<h3 class="card-title"></h3>' +
        '<p class="card-sum"></p>';
      // 属性贴只显示最后一段（「神经网络/Transformer」→「Transformer」），
      // 全路径放在 title 里，免得把卡片顶栏撑开
      var catFull = card.cat || '未分类';
      var catShort = catFull.slice(catFull.lastIndexOf('/') + 1);
      var catEl = main.querySelector('.card-cat');
      catEl.textContent = catShort;
      catEl.title = catFull;
      main.querySelector('.card-date').textContent = relTime(card.updated);
      main.querySelector('.card-title').textContent = card.title;
      var sumEl = main.querySelector('.card-sum');
      if (card._snippet) {
        sumEl.textContent = card._snippet;
        // 列表视图平时只显示标题，搜索命中时把这段正文显示出来
        el.classList.add('has-snippet');
      } else {
        sumEl.textContent = card.summary || '（还没有内容）';
      }

      var foot = document.createElement('div');
      foot.className = 'card-foot';
      foot.innerHTML = '<div class="tags">' + tags + '</div>' +
        '<span class="card-open">展开' + svgIcon('i-chev') + '</span>';

      // 右上角「⋯」：编辑 / 移动 / 复制 / 置顶 / 删除
      var more = document.createElement('button');
      more.className = 'card-more';
      more.title = '更多操作（也可以右键卡片）';
      more.innerHTML = svgIcon('i-dots');
      more.addEventListener('click', function (ev) {
        ev.stopPropagation();
        openCardMenu(more, card);
      });

      var badge = document.createElement('span');
      badge.className = 'sel-badge';
      badge.innerHTML = svgIcon('i-check');

      if (state.selected[card.id]) el.classList.add('selected');
      el.appendChild(main);
      el.appendChild(foot);
      el.appendChild(more);
      el.appendChild(badge);
      el.addEventListener('click', function (ev) {
        if (ev.target.closest('.card-more')) return;
        if (state.selectMode || ev.ctrlKey || ev.metaKey) {
          ev.preventDefault();
          toggleSelect(card.id, el);
          return;
        }
        openCard(card, el);
      });
      el.addEventListener('contextmenu', function (ev) {
        ev.preventDefault();
        openCardMenu(el, card);
      });
      frag.appendChild(el);
    });
    board.appendChild(frag);
    updateSelBar();
  }

  /* ---------------- 勾选 / 移动 / 复制 ---------------- */
  var MENU_ICON = { open: 'i-chev' };

  function selectedIds() { return Object.keys(state.selected); }

  function toggleSelect(id, el) {
    if (state.selected[id]) delete state.selected[id];
    else state.selected[id] = true;
    if (el) el.classList.toggle('selected', !!state.selected[id]);
    updateSelBar();
  }

  function updateSelBar() {
    var n = selectedIds().length;
    var bar = $('#selbar');
    if (!bar) return;
    bar.hidden = n === 0;
    $('#selCount').textContent = '已选 ' + n + ' 张';
    var total = currentCards().length;
    $('#selAll').textContent = (n > 0 && n >= total) ? '取消全选' : '全选';
  }

  function clearSelection() {
    state.selected = {};
    state.selectMode = false;
    var btn = $('#btnSelectMode');
    if (btn) btn.classList.remove('on');
    $$('.card.selected').forEach(function (c) { c.classList.remove('selected'); });
    updateSelBar();
  }

  function positionMenu(menu, r, width) {
    var w = width || 210;
    var h = menu.offsetHeight || 250;
    var left = Math.max(10, Math.min(r.left, window.innerWidth - w - 12));
    var top = r.bottom + 6;
    if (top + h > window.innerHeight - 12) top = Math.max(10, r.top - h - 6);
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }

  function openCardMenu(anchor, card) {
    closeCatMenu();
    var ids = state.selected[card.id] ? selectedIds() : [card.id];
    var menu = document.createElement('div');
    menu.className = 'popmenu';
    var multi = ids.length > 1;
    menu.innerHTML =
      '<button data-act="open">' + svgIcon(MENU_ICON.open) + '<span>打开阅读</span></button>' +
      '<button data-act="edit">' + svgIcon('i-edit') + '<span>编辑</span></button>' +
      '<button data-act="move">' + svgIcon('i-move') + '<span>' + (multi ? '把选中的 ' + ids.length + ' 张移到…' : '移动到其他类别…') + '</span></button>' +
      '<button data-act="copy">' + svgIcon('i-copy') + '<span>' + (multi ? '把选中的 ' + ids.length + ' 张复制到…' : '复制到其他类别…') + '</span></button>' +
      '<button data-act="pin">' + svgIcon('i-star') + '<span>' + (card.pinned ? '取消置顶' : '置顶') + '</span></button>' +
      '<button data-act="delete" class="danger">' + svgIcon('i-trash') + '<span>' + (multi ? '删除选中的 ' + ids.length + ' 张' : '删除（进回收站）') + '</span></button>';
    document.body.appendChild(menu);
    positionMenu(menu, anchor.getBoundingClientRect());
    menu.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button');
      if (!btn) return;
      var act = btn.dataset.act;
      closeCatMenu();
      if (act === 'open') openCard(card, $('.card[data-id="' + cssEsc(card.id) + '"]'));
      if (act === 'edit') openCardThenEdit(card);
      if (act === 'move') moveOrCopy(ids, 'move');
      if (act === 'copy') moveOrCopy(ids, 'copy');
      if (act === 'pin') togglePin(card);
      if (act === 'delete') { if (multi) deleteSelected(); else deleteCard(card.id, card.title); }
    });
    setTimeout(function () {
      document.addEventListener('click', closeCatMenu, { once: true });
      document.addEventListener('contextmenu', closeCatMenu, { once: true });
    }, 0);
  }

  function openCardThenEdit(card) {
    api('/api/card?id=' + encodeURIComponent(card.id)).then(function (d) {
      openEditor(d);
    }).catch(function (e) { toast('打不开：' + e.message, 'err'); });
  }

  function togglePin(card) {
    api('/api/card/update', { method: 'POST', body: { id: card.id, pinned: !card.pinned } }).then(function () {
      toast(card.pinned ? '已取消置顶' : '已置顶', 'ok');
      load(true);
    }).catch(function (e) { toast('操作失败：' + e.message, 'err'); });
  }

  /* ---------------- 选择目标类别 ---------------- */
  var pickerResolve = null;

  function pickCategory(title, sub) {
    return new Promise(function (resolve) {
      pickerResolve = resolve;
      $('#pickerTitle').textContent = title;
      $('#pickerSub').textContent = sub || '';
      var list = $('#pickerList');
      list.innerHTML = '';
      var newBox = $('.picker-new');
      if (newBox) newBox.hidden = false;      // 上一个弹窗可能是"选父类"，把它藏起来过
      var frag = document.createDocumentFragment();
      state.categories.forEach(function (c) {
        var b = document.createElement('button');
        b.className = 'picker-item';
        b.innerHTML = '<span class="cat-dot" style="background:' + colorOf(c.name) + '"></span>' +
          '<span class="cat-name"></span><span class="cat-count">' + c.count + ' 张</span>';
        b.querySelector('.cat-name').textContent = (c.depth === 2 ? '　└ ' : '') + c.name;
        b.addEventListener('click', function () { closePicker(c.name); });
        frag.appendChild(b);
      });
      list.appendChild(frag);
      if (!state.categories.length) {
        list.innerHTML = '<p class="picker-empty">还没有任何类别，在下面输入一个名字就会自动新建</p>';
      }
      $('#pickerNew').value = '';
      var el = $('#picker');
      el.hidden = false;
      requestAnimationFrame(function () { el.classList.add('open'); });
      setTimeout(function () { $('#pickerNew').focus(); }, 140);
    });
  }

  function closePicker(value) {
    var el = $('#picker');
    if (!el || el.hidden) return;
    el.classList.remove('open');
    setTimeout(function () { el.hidden = true; }, 190);
    var r = pickerResolve;
    pickerResolve = null;
    if (r) r(value === undefined ? null : value);
  }

  function moveOrCopy(ids, mode) {
    if (!ids || !ids.length) return;
    var isMove = mode === 'move';
    pickCategory(
      (isMove ? '移动' : '复制') + ' ' + ids.length + ' 张卡片到…',
      isMove ? '原类别里就不再有这些卡片了（文件会被搬走）'
             : '原类别里的卡片保留，目标类别里多出一份副本'
    ).then(function (cat) {
      if (!cat) return;
      return api('/api/card/' + mode, { method: 'POST', body: { ids: ids, to: cat } }).then(function (r) {
        var msg = (isMove ? '已移动 ' : '已复制 ') + r.ok + ' 张卡片到「' + r.category + '」';
        if (r.failed && r.failed.length) msg += '，' + r.failed.length + ' 张失败';
        toast(msg, (r.failed && r.failed.length) ? 'err' : 'ok');
        clearSelection();
        load(true);
      });
    }).catch(function (e) { toast('操作失败：' + e.message, 'err'); });
  }

  function deleteSelected() {
    var ids = selectedIds();
    if (!ids.length) return;
    if (!confirm('把选中的 ' + ids.length + ' 张卡片移入回收站？\n（文件会移动到 电子笔记/_回收站/，随时可以找回来）')) return;
    var chain = Promise.resolve();
    ids.forEach(function (id) {
      chain = chain.then(function () {
        return api('/api/card/delete', { method: 'POST', body: { id: id } }).catch(function () { /* 单张失败不打断 */ });
      });
    });
    chain.then(function () {
      toast('已把 ' + ids.length + ' 张卡片移入回收站', 'ok');
      clearSelection();
      load(true);
    });
  }

  /* ---------------- 搜索 ---------------- */
  var searchTimer = null;
  function onSearchInput() {
    var v = $('#searchInput').value.trim();
    $('#btnClearSearch').hidden = !v;
    clearTimeout(searchTimer);
    if (!v) { clearSearch(); renderBoard(); return; }
    searchTimer = setTimeout(function () {
      state.query = v;
      api('/api/search?q=' + encodeURIComponent(v)).then(function (d) {
        state.hits = d.hits || [];
        renderBoard();
      }).catch(function (e) { toast(e.message, 'err'); });
    }, 220);
  }
  function clearSearch() {
    state.hits = null;
    state.query = '';
  }

  /* ---------------- 阅读浮层 ---------------- */
  var reader = {
    el: null, panel: null, scroll: null, body: null,
    card: null, fontSize: parseFloat(localStorage.getItem('cn.fs') || '1')
  };

  function openCard(meta, originEl) {
    api('/api/card?id=' + encodeURIComponent(meta.id)).then(function (d) {
      try { history.replaceState(null, '', '#card=' + encodeURIComponent(meta.id)); } catch (e) { /* */ }
      showReader(d, originEl);
    }).catch(function (e) { toast('打不开这张卡片：' + e.message, 'err'); });
  }

  /** 支持用 .../#card=类别/标题.md 直接打开某张卡片（收藏夹、分享都用得上） */
  function openFromHash() {
    if (/^#new$/i.test(location.hash || '')) { openEditor(null, state.current === '__all__' ? '' : state.current); return true; }
    var m = /card=([^&]+)/.exec(location.hash || '');
    if (!m) return false;
    var id = decodeURIComponent(m[1]);
    var meta = state.cards.filter(function (c) { return c.id === id; })[0];
    if (!meta) { toast('没找到卡片：' + id, 'err'); return false; }
    openCard(meta, $('.card[data-id="' + cssEsc(id) + '"]'));
    return true;
  }

  function showReader(card, originEl) {
    reader.card = card;
    var el = reader.el || (reader.el = $('#reader'));
    reader.panel = reader.panel || $('#readerPanel');
    reader.scroll = reader.scroll || $('#readerScroll');
    reader.body = reader.body || $('#readerBody');
    var panel = reader.panel;

    $('#readerCat').textContent = card.cat || '未分类';
    $('#readerTitle').textContent = card.title;
    reader.scroll.scrollTop = 0;

    var w = R.countWords(card.content);
    var mins = Math.max(1, Math.round(w.total / 380));
    var metaHtml = [];
    metaHtml.push('<span>' + R.escapeHtml(card.cat || '未分类') + '</span>');
    metaHtml.push('<span class="dot"></span>');
    metaHtml.push('<span>创建于 ' + R.escapeHtml(card.created || card.mtime || '') + '</span>');
    metaHtml.push('<span class="dot"></span>');
    metaHtml.push('<span>最后修改 ' + R.escapeHtml(card.updated || '') + '</span>');
    metaHtml.push('<span class="dot"></span>');
    metaHtml.push('<span>' + w.total + ' 字 · 约 ' + mins + ' 分钟读完</span>');
    (card.tags || []).forEach(function (t) {
      metaHtml.push('<span class="tag">' + R.escapeHtml(t) + '</span>');
    });
    $('#readerMeta').innerHTML = metaHtml.join('');

    R.renderMarkdown(card.content, reader.body, { basePath: card.cat, collapsible: true });
    applyAnnots(reader.body, card.annot || []);
    resolveLocalImages(reader.body);
    applyReaderSize();

    $('#readerFoot').innerHTML =
      '<button class="ghost-btn" data-act="edit">' + svgIcon('i-edit') + '<span>编辑</span></button>' +
      '<button class="ghost-btn" data-act="move">' + svgIcon('i-move') + '<span>移动到…</span></button>' +
      '<button class="ghost-btn" data-act="copy2">' + svgIcon('i-copy') + '<span>复制到…</span></button>' +
      '<button class="ghost-btn" data-act="reveal">' + svgIcon('i-folder') + '<span>文件夹</span></button>' +
      '<button class="ghost-btn" data-act="print"><span>打印 / 存 PDF</span></button>' +
      '<button class="ghost-btn" data-act="copy"><span>复制正文</span></button>' +
      '<button class="ghost-btn danger" data-act="delete" style="margin-left:auto">' + svgIcon('i-trash') + '<span>删除</span></button>';

    // 打开
    el.hidden = false;
    document.body.classList.add('locked');
    var target = panel.getBoundingClientRect();
    var from = originEl ? originEl.getBoundingClientRect() : null;

    if (from && !reduced) {
      panel.classList.add('flying');
      panel.style.transition = 'none';
      panel.style.transformOrigin = 'top left';
      panel.style.transform = 'translate(' + (from.left - target.left) + 'px,' + (from.top - target.top) + 'px) scale(' +
        Math.max(0.04, from.width / target.width) + ',' + Math.max(0.04, from.height / target.height) + ')';
      panel.style.opacity = '0.25';
      el.classList.add('open');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          panel.style.transition = 'transform .46s cubic-bezier(.16,1,.3,1), opacity .34s ease';
          panel.style.transform = 'none';
          panel.style.opacity = '1';
          setTimeout(function () { panel.classList.remove('flying'); }, 300);
          setTimeout(function () { clearInline(panel); }, 520);
        });
      });
    } else {
      panel.style.transform = '';
      panel.style.opacity = '';
      el.classList.add('open');
    }
  }

  function clearInline(panel) {
    panel.style.transition = '';
    panel.style.transform = '';
    panel.style.transformOrigin = '';
    panel.style.opacity = '';
  }

  function closeReader() {
    var el = reader.el;
    if (!el || el.hidden) return;
    var panel = reader.panel;
    var origin = reader.card ? $('.card[data-id="' + cssEsc(reader.card.id) + '"]') : null;
    var target = panel.getBoundingClientRect();

    if (origin && !reduced) {
      var r = origin.getBoundingClientRect();
      panel.classList.add('flying');
      panel.style.transformOrigin = 'top left';
      panel.style.transition = 'transform .38s cubic-bezier(.4,0,.2,1), opacity .3s ease';
      panel.style.transform = 'translate(' + (r.left - target.left) + 'px,' + (r.top - target.top) + 'px) scale(' +
        Math.max(0.04, r.width / target.width) + ',' + Math.max(0.04, r.height / target.height) + ')';
      panel.style.opacity = '0.15';
    }
    el.classList.remove('open');
    document.body.classList.remove('locked');
    // 关掉阅读页时把画笔和工具条一起收掉，免得下次打开还挂在那儿
    if (drawMode) toggleDraw(false);
    closeAnBar();
    pendingSel = null;
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* */ }
    setTimeout(function () {
      el.hidden = true;
      clearInline(panel);
      panel.classList.remove('flying');
      reader.card = null;
    }, origin && !reduced ? 380 : 200);
  }

  function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }

  function applyFontSize() {
    var fs = Math.min(1.5, Math.max(0.8, reader.fontSize));
    reader.fontSize = fs;
    var base = RSIZES[state.readerSize].fs;   // 阅读区越大，正文字号基准也越大，行宽才不至于拉得太长
    if (reader.body) reader.body.style.setProperty('--fs', (base * fs).toFixed(2) + 'px');
    localStorage.setItem('cn.fs', String(fs));
  }

  /** 阅读区：舒适 / 宽 / 全屏 */
  function applyReaderSize() {
    var panel = $('#readerPanel');
    RSIZES.forEach(function (s) { panel.classList.remove(s.key); });
    panel.classList.add(RSIZES[state.readerSize].key);
    var btn = $('#btnReaderSize');
    if (btn) btn.querySelector('span').textContent = RSIZES[state.readerSize].label;
    localStorage.setItem('cn.readerSize', String(state.readerSize));
    applyFontSize();
  }

  function cycleReaderSize() {
    state.readerSize = (state.readerSize + 1) % RSIZES.length;
    applyReaderSize();
    toast('阅读区：' + RSIZES[state.readerSize].label, 'ok');
  }

  /* ---------------- 编辑弹窗 ---------------- */
  var ed = { open: false, id: null, preview: false };

  function openEditor(card, presetCat) {
    ed.open = true;
    ed.id = card ? card.id : null;
    $('#modalTitle').textContent = card ? '编辑卡片' : '新建卡片';
    $('#fTitle').value = card ? card.title : '';
    $('#fCat').value = card ? (card.cat || '') : (presetCat || (state.current !== '__all__' ? state.current : ''));
    $('#fTags').value = card ? (card.tags || []).join(', ') : '';
    $('#fPinned').checked = card ? !!card.pinned : false;
    $('#fBody').value = card ? card.content : '';

    var dl = $('#catOptions');
    dl.innerHTML = state.categories.map(function (c) { return '<option value="' + R.escapeHtml(c.name) + '">'; }).join('');

    if (!card) {
      var draft = localStorage.getItem('cn.draft');
      if (draft) {
        try {
          var d = JSON.parse(draft);
          if (d && (d.title || d.body)) {
            $('#fTitle').value = d.title || $('#fTitle').value;
            $('#fBody').value = d.body || '';
            $('#fTags').value = d.tags || '';
            $('#fCat').value = d.cat || $('#fCat').value;
            setTimeout(function () { toast('已恢复上次未保存的草稿'); }, 260);
          }
        } catch (e) { /* ignore */ }
      }
    }

    var m = $('#modal');
    m.hidden = false;
    requestAnimationFrame(function () { m.classList.add('open'); });
    document.body.classList.add('locked');
    setTimeout(function () { $('#fTitle').focus(); }, 120);
    if (ed.preview) updatePreview();
  }

  function closeEditor(force) {
    if (!ed.open) return;
    if (!force && !ed.id) saveDraft();
    ed.open = false;
    var m = $('#modal');
    m.classList.remove('open');
    document.body.classList.remove('locked');
    setTimeout(function () { m.hidden = true; }, 220);
  }

  function saveDraft() {
    var t = $('#fTitle').value, b = $('#fBody').value;
    if (!t && !b) { localStorage.removeItem('cn.draft'); return; }
    localStorage.setItem('cn.draft', JSON.stringify({
      title: t, body: b, tags: $('#fTags').value, cat: $('#fCat').value
    }));
  }

  function collect() {
    return {
      id: ed.id,
      title: $('#fTitle').value.trim(),
      category: $('#fCat').value.trim(),
      tags: $('#fTags').value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean),
      content: $('#fBody').value,
      pinned: $('#fPinned').checked
    };
  }

  function saveCard() {
    var d = collect();
    if (!d.title) { toast('给卡片起个标题吧', 'err'); $('#fTitle').focus(); return; }
    if (!d.category) { toast('填写一个类别，例如「自动控制原理」', 'err'); $('#fCat').focus(); return; }
    if (!d.content.trim()) { toast('内容还是空的', 'err'); $('#fBody').focus(); return; }

    var btn = $('#btnSave');
    btn.disabled = true;
    var p = d.id ? api('/api/card/update', { method: 'POST', body: d })
                 : api('/api/card', { method: 'POST', body: d });
    p.then(function (res) {
      btn.disabled = false;
      localStorage.removeItem('cn.draft');
      var card = res.card;
      toast(d.id ? '已保存' : '卡片已创建', 'ok');
      ed.id = card.id;
      closeEditor(true);
      return load(true).then(function () {
        var el = $('.card[data-id="' + cssEsc(card.id) + '"]');
        showReader(card, el);
      });
    }).catch(function (e) {
      btn.disabled = false;
      toast('保存失败：' + e.message, 'err');
    });
  }

  function deleteCard(id, title) {
    if (!confirm('把「' + title + '」移入回收站？\n（文件会移动到 电子笔记/_回收站/，随时可以找回来）')) return;
    api('/api/card/delete', { method: 'POST', body: { id: id } }).then(function () {
      toast('已移入回收站', 'ok');
      closeReader();
      load(true);
    }).catch(function (e) { toast('删除失败：' + e.message, 'err'); });
  }

  /** 类别改名后，把本机记的"类别顺序"和"类内卡片顺序"一起改到新名字下（否则会被当成新类别排到最后） */
  /** 类别改名 / 移动后，本机的顺序记录要跟着改；子类路径一起改（B/A → C/A） */
  function remapCategoryOrder(oldName, newName) {
    var pre = oldName + '/';
    var swap = function (n) {
      if (n === oldName) return newName;
      if (n.indexOf(pre) === 0) return newName + '/' + n.slice(pre.length);
      return n;
    };
    var names = catOrderNames();
    if (names.length) saveCatOrder(names.map(swap));

    var m = cardOrderMap(), changed = false;
    Object.keys(m).forEach(function (k) {
      var nk = swap(k);
      if (nk === k) return;
      m[nk] = m[k].map(function (id) { return id.indexOf(pre) === 0 ? newName + '/' + id.slice(pre.length) : id; });
      delete m[k];
      changed = true;
    });
    if (changed) { try { localStorage.setItem('cn.cardOrder', JSON.stringify(m)); } catch (e) { /* 同上 */ } }

    var col = collapsedCats().map(swap);
    try { localStorage.setItem('cn.catCollapsed', JSON.stringify(col)); } catch (e) { /* 同上 */ }
  }
  /** 类别被删掉后，本机记的那份顺序也一起清掉 */
  function forgetCategoryOrder(name) {
    var names = catOrderNames();
    if (names.length) saveCatOrder(names.filter(function (n) { return n !== name && n.indexOf(name + '/') !== 0; }));
    var m = cardOrderMap(), changed = false;
    Object.keys(m).forEach(function (k) {
      if (k === name || k.indexOf(name + '/') === 0) { delete m[k]; changed = true; }
    });
    if (changed) { try { localStorage.setItem('cn.cardOrder', JSON.stringify(m)); } catch (e) { /* 同上 */ } }
  }

  function renameCategory(name) {
    var cut = name.lastIndexOf('/');
    var short = cut > 0 ? name.slice(cut + 1) : name;
    var parent = cut > 0 ? name.slice(0, cut) : '';
    var v = prompt('重命名类别「' + short + '」为：', short);
    if (!v || v === short) return;
    var to = parent ? parent + '/' + v : v;
    api('/api/category/rename', { method: 'POST', body: { from: name, to: to } }).then(function (r) {
      remapCategoryOrder(name, r.name);
      if (state.current === name) state.current = r.name;
      toast('已重命名', 'ok');
      load(true);
    }).catch(function (e) { toast('重命名失败：' + e.message, 'err'); });
  }

  function deleteCategory(name) {
    var cut = name.lastIndexOf('/');
    var short = cut > 0 ? name.slice(cut + 1) : name;
    var kids = state.categories.filter(function (c) { return c.name.indexOf(name + '/') === 0; });
    var extra = kids.length ? '\n注意：它下面的 ' + kids.length + ' 个子类会一起被移走。' : '';
    if (!confirm('删除类别「' + short + '」？\n整个文件夹会被移动到 电子笔记/_回收站/，不会真的丢失。' + extra)) return;
    api('/api/category/delete', { method: 'POST', body: { name: name } }).then(function () {
      forgetCategoryOrder(name);
      if (state.current === name || state.current.indexOf(name + '/') === 0) state.current = '__all__';
      toast('类别已移入回收站', 'ok');
      load(true);
    }).catch(function (e) { toast('删除失败：' + e.message, 'err'); });
  }

  function newCategory() {
    var hint = '新建类别（就是笔记文件夹里的一个子文件夹）：\n\n' +
      '· 直接写名字 → 顶层类别\n' +
      '· 写成「父类别/子类别」→ 放进某个类别里面，例如 神经网络/Transformer\n';
    var v = prompt(hint, '');
    if (!v) return;
    api('/api/category', { method: 'POST', body: { name: v } }).then(function (r) {
      toast('类别「' + r.name + '」已创建', 'ok');
      state.current = r.name;
      if (r.name.indexOf('/') > 0) setCatCollapsed(r.name.slice(0, r.name.lastIndexOf('/')), false);
      return load(true);
    }).catch(function (e) { toast('创建失败：' + e.message, 'err'); });
  }

  /* ---------------- 编辑器：插入语法 / 图片 ---------------- */
  /** 在光标处插入 Markdown 片段；片段里的 $1 表示「光标最终停在 / 选中文字填入」的位置 */
  function insertAtCursor(snippet) {
    var ta = $('#fBody');
    var s = ta.selectionStart, e = ta.selectionEnd, val = ta.value;
    var sel = val.slice(s, e);
    var marker = snippet.indexOf('$1');
    var out, caretOffset;
    if (marker >= 0) {
      out = snippet.replace('$1', sel);
      caretOffset = sel ? out.length : marker;
    } else {
      out = snippet;
      caretOffset = out.length;
    }
    ta.value = val.slice(0, s) + out + val.slice(e);
    ta.focus();
    ta.setSelectionRange(s + caretOffset, s + caretOffset);
    schedulePreview();
  }

  var MD_SNIPPETS = {
    h2: '\n## $1\n',
    bold: '**$1**',
    ul: '\n- 第一点\n- 第二点\n',
    todo: '\n- [ ] 还没弄懂的点\n- [x] 已经想通的点\n',
    quote: '\n> $1\n',
    inlineMath: '$$1$',
    blockMath: '\n$$\n$1\n$$\n',
    code: '\n```python\n$1\n```\n',
    table: '\n| 项目 | 说明 |\n| --- | --- |\n| $1 |  |\n'
  };

  function handlePasteImage(e) {
    var items = (e.clipboardData && e.clipboardData.items) || [];
    var files = [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].kind === 'file' && /^image\//.test(items[i].type)) {
        var f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (!files.length) return;
    e.preventDefault();
    files.forEach(uploadImage);
  }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result)); };
      fr.onerror = function () { reject(fr.error || new Error('读取失败')); };
      fr.readAsDataURL(file);
    });
  }

  function uploadImage(file) {
    toast('正在保存图片…');
    var url = '/api/upload?name=' + encodeURIComponent(file.name || 'paste.png');
    var p;
    if (MODE.local && window.LocalAPI) {
      p = fileToDataUrl(file).then(function (dataUrl) {
        return window.LocalAPI.handle(url, { method: 'POST', body: dataUrl });
      });
    } else {
      p = fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file
      }).then(function (r) { return r.json(); });
    }
    p.then(function (d) {
      if (d.error) throw new Error(d.error);
      var cat = $('#fCat').value.trim();
      var rel = (cat ? '../' : '') + '_附件/' + d.name;
      insertAtCursor('\n![图片](' + rel + ')\n');
      toast(MODE.local ? '图片已存入本地并插入正文' : '图片已存入 笔记/_附件/ 并插入正文', 'ok');
    }).catch(function (e) { toast('图片保存失败：' + e.message, 'err'); });
  }

  /** 本地模式下，正文里的图片路径要换成存在浏览器里的那张图 */
  function resolveLocalImages(root) {
    if (!MODE.local || !window.LocalAPI || !root) return;
    $$('img', root).forEach(function (img) {
      var src = img.getAttribute('src') || '';
      if (src.indexOf('/files/') !== 0) return;
      var name = decodeURIComponent(src.split('/').pop());
      window.LocalAPI.getBlob(name).then(function (b) {
        if (b && b.data) img.src = b.data;
      }).catch(function () { /* 图片没同步过来就先空着 */ });
    });
  }

  /* ==================================================================
     批注：高亮 + 手绘
     ------------------------------------------------------------------
     存在卡片的 front matter（annot 字段），不写进正文，不动 updated。
     高亮用「原文 + 前后各 24 字」定位，笔记改过也能重新对上；对不上就不画，不报错。
     手绘绑在段落上、存相对段落的百分比坐标，窗口宽度变了也跟着段落走。
     ================================================================== */
  var AN_COLORS = ['y', 'g', 'b', 'p'];
  var anBar = null;        // 选中文字后浮出来的小工具条
  var pendingSel = null;   // 点工具条时选区已经塌了，所以提前存一份
  var drawMode = false;    // 画笔模式

  function anId() {
    return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /** 把正文里的文本节点摊平成一个字符串，并记住每个节点占的区间 —— 定位全靠它 */
  function flatText(root) {
    var text = '', nodes = [], i = 0;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode;
        if (!p || !n.nodeValue) return NodeFilter.FILTER_REJECT;
        if (p.nodeName === 'SCRIPT' || p.nodeName === 'STYLE' || p.nodeName === 'NOSCRIPT') {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) {
      nodes.push({ node: n, start: i, end: i + n.nodeValue.length });
      text += n.nodeValue;
      i += n.nodeValue.length;
    }
    return { text: text, nodes: nodes };
  }

  function clearAnnots(root) {
    Array.prototype.forEach.call(root.querySelectorAll('mark.an-mark'), function (m) {
      var p = m.parentNode;
      if (!p) return;
      while (m.firstChild) p.insertBefore(m.firstChild, m);
      p.removeChild(m);
      p.normalize();
    });
    Array.prototype.forEach.call(root.querySelectorAll('.an-ink'), function (s) { s.remove(); });
    Array.prototype.forEach.call(root.querySelectorAll('.an-host'), function (el) {
      el.classList.remove('an-host');
      el.removeAttribute('data-an-ink');
    });
  }

  /** 优先用「前文 + 原文 + 后文」整段匹配，找不到再退化成只找原文 */
  function findRange(flat, a) {
    var t = String(a.t || '');
    if (!t) return null;
    var text = flat.text;
    if (a.b || a.a) {
      var combo = (a.b || '') + t + (a.a || '');
      var i = text.indexOf(combo);
      if (i >= 0) {
        var s0 = i + (a.b || '').length;
        return [s0, s0 + t.length];
      }
    }
    var j = text.indexOf(t);
    return j < 0 ? null : [j, j + t.length];
  }

  /** 把 [s,e) 这段文本包进 mark；跨多个文本节点也能拆开分别包 */
  function wrapRange(flat, s, e, a) {
    var hits = flat.nodes.filter(function (n) { return n.end > s && n.start < e; });
    for (var k = hits.length - 1; k >= 0; k--) {
      var it = hits[k], node = it.node;
      var ls = Math.max(0, s - it.start);
      var le = Math.min(node.nodeValue.length, e - it.start);
      var target = node;
      if (ls > 0) target = target.splitText(ls);
      var len = le - ls;
      if (len < target.nodeValue.length) target.splitText(len);
      var mark = document.createElement('mark');
      mark.className = 'an-mark an-' + (a.c || 'y');
      mark.dataset.an = a.id;
      if (a.n) mark.title = a.n;
      target.parentNode.insertBefore(mark, target);
      mark.appendChild(target);
    }
  }

  /** 手绘：绑在正文的块级元素上，viewBox 用 0–100，线宽不跟着缩放 */
  function drawInk(root, a) {
    // 这个选择器和保存时的 INK_SEL 必须完全一致：blk 存的是元素在这个列表里的下标
    var blocks = root.querySelectorAll(INK_SEL);
    var host = blocks[a.blk];
    if (!host || !a.pts || a.pts.length < 2) return;
    host.classList.add('an-host');
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'an-ink col-' + (a.c || 'r'));
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.dataset.an = a.id;
    var poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    poly.setAttribute('points', a.pts.map(function (p) {
      return (Math.round(p[0] * 100) / 100) + ',' + (Math.round(p[1] * 100) / 100);
    }).join(' '));
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', 'currentColor');
    poly.setAttribute('stroke-width', '2.2');
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');
    poly.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(poly);
    host.appendChild(svg);
  }

  function applyAnnots(root, list) {
    clearAnnots(root);
    if (!list || !list.length) return;
    // 每标一个都重新摊平：包过一次 mark 之后文本偏移就不准了
    list.filter(function (a) { return a.k === 'hl'; }).forEach(function (a) {
      var flat = flatText(root);
      var r = findRange(flat, a);
      if (r) wrapRange(flat, r[0], r[1], a);
    });
    list.filter(function (a) { return a.k === 'ink'; }).forEach(function (a) { drawInk(root, a); });
  }

  /** 把选区换算成「原文 + 前后文」——这是唯一能跨版本对得上的定位信息 */
  function captureSelection() {
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !reader.body) return null;
    var text = sel.toString();
    if (!text || !text.trim()) return null;
    var range = sel.getRangeAt(0);
    if (!reader.body.contains(range.commonAncestorContainer)) return null;
    var flat = flatText(reader.body);
    var s = -1, e = -1;
    for (var i = 0; i < flat.nodes.length; i++) {
      if (flat.nodes[i].node === range.startContainer) s = flat.nodes[i].start + range.startOffset;
      if (flat.nodes[i].node === range.endContainer) e = flat.nodes[i].start + range.endOffset;
    }
    if (s < 0 || e < 0 || e <= s) return null;
    return {
      text: flat.text.slice(s, e),
      before: flat.text.slice(Math.max(0, s - 24), s),
      after: flat.text.slice(e, Math.min(flat.text.length, e + 24))
    };
  }

  function closeAnBar() {
    if (anBar && anBar.parentNode) anBar.parentNode.removeChild(anBar);
    anBar = null;
  }

  function showAnBar(cap, rect) {
    closeAnBar();
    pendingSel = cap;
    anBar = document.createElement('div');
    anBar.className = 'an-bar';
    anBar.innerHTML =
      AN_COLORS.map(function (c) {
        return '<button class="an-dot an-' + c + '" data-color="' + c + '" title="高亮"></button>';
      }).join('') +
      '<button class="an-mini" data-act="note" title="高亮并加备注">' + svgIcon('i-edit') + '</button>' +
      '<button class="an-mini" data-act="cancel" title="取消">' + svgIcon('i-close') + '</button>';
    document.body.appendChild(anBar);
    var bw = 208, bh = 40;
    var left = Math.min(Math.max(8, rect.left + rect.width / 2 - bw / 2), window.innerWidth - bw - 8);
    var top = rect.top - bh - 10;
    if (top < 8) top = rect.bottom + 10;
    anBar.style.left = left + 'px';
    anBar.style.top = top + 'px';
  }

  function persistAnnots(card, list, tip) {
    card.annot = list;
    if (reader.body) applyAnnots(reader.body, list);
    return api('/api/card/annot', { method: 'POST', body: { id: card.id, annot: list } })
      .then(function () {
        syncCardBadge(card);
        if (tip) toast(tip, 'ok');
      })
      .catch(function (e) { toast('批注没保存上：' + e.message, 'err'); });
  }

  /** 卡片墙上的"有批注"小圆点，加完标记立刻出现，不用刷新 */
  function syncCardBadge(card) {
    var n = (card.annot || []).length;
    var meta = state.cards.filter(function (c) { return c.id === card.id; })[0];
    if (meta) meta.annotCount = n;
    var el = $('.card[data-id="' + cssEsc(card.id) + '"]');
    if (!el) return;
    var top = el.querySelector('.card-top');
    if (!top) return;
    var b = top.querySelector('.card-an');
    if (!n) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('span');
      b.className = 'card-an';
      var date = top.querySelector('.card-date');
      if (date) top.insertBefore(b, date); else top.appendChild(b);
    }
    b.title = n + ' 处批注';
  }

  function addHighlight(card, color, note) {
    if (!pendingSel) return;
    var item = { id: anId(), k: 'hl', t: pendingSel.text, c: color, at: nowStamp() };
    if (pendingSel.before) item.b = pendingSel.before;
    if (pendingSel.after) item.a = pendingSel.after;
    if (note) item.n = note;
    var list = (card.annot || []).slice();
    list.push(item);
    pendingSel = null;
    closeAnBar();
    var sel = window.getSelection();
    if (sel) sel.removeAllRanges();
    persistAnnots(card, list, '已高亮');
  }

  function removeAnnot(card, id) {
    var list = (card.annot || []).filter(function (a) { return a.id !== id; });
    persistAnnots(card, list, '已取消标记');
  }

  function nowStamp() {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
      p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /** 点已有的标记：改颜色 / 改备注 / 取消 */
  function openAnnotMenu(el) {
    var card = reader.card;
    if (!card) return;
    var id = el.dataset.an;
    var list0 = card.annot || [];
    var a = list0.filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    closeAnBar();
    var menu = document.createElement('div');
    menu.className = 'popmenu an-menu';
    menu.innerHTML =
      AN_COLORS.map(function (c) {
        return '<button data-color="' + c + '"><span class="an-dot an-' + c + '"></span><span>' +
          (c === a.c ? '当前颜色' : '换成这个') + '</span></button>';
      }).join('') +
      '<button data-act="note">' + svgIcon('i-edit') + '<span>' + (a.n ? '改备注' : '加备注') + '</span></button>' +
      '<button data-act="del" class="danger">' + svgIcon('i-trash') + '<span>取消标记</span></button>';
    document.body.appendChild(menu);
    var r = el.getBoundingClientRect();
    menu.style.left = Math.min(Math.max(8, r.left), window.innerWidth - 210) + 'px';
    menu.style.top = Math.min(r.bottom + 6, window.innerHeight - 250) + 'px';
    setTimeout(function () {
      document.addEventListener('click', function h(ev) {
        if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('click', h); }
      });
    }, 0);
    menu.addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      var list = (card.annot || []).slice();
      var idx = -1;
      for (var i = 0; i < list.length; i++) { if (list[i].id === id) { idx = i; break; } }
      if (idx < 0) { menu.remove(); return; }
      if (b.dataset.color) {
        list[idx].c = b.dataset.color;
        menu.remove();
        persistAnnots(card, list);
        return;
      }
      if (b.dataset.act === 'del') {
        list.splice(idx, 1);
        menu.remove();
        persistAnnots(card, list, '已取消标记');
        return;
      }
      if (b.dataset.act === 'note') {
        var v = prompt('备注：', list[idx].n || '');
        if (v === null) return;
        list[idx].n = v.trim();
        menu.remove();
        persistAnnots(card, list, '备注已保存');
      }
    });
  }

  /* ---------------- 画笔：在正文上圈画 ----------------
     画的时候是一层透明 canvas 盖在正文上；松手后把笔迹换算成"相对某一段落"的百分比坐标，
     存进批注、用 SVG 画回去。这样换窗口宽度时，圈会跟着段落走，不会飘到别的段落上。 */
  var inkCanvas = null, inkCtx = null, inkPts = null, inkDown = false;
  var INK_SEL = 'p,h1,h2,h3,h4,li,blockquote,pre,td,th,figcaption';

  function destroyInkCanvas() {
    if (inkCanvas && inkCanvas.parentNode) inkCanvas.parentNode.removeChild(inkCanvas);
    inkCanvas = null; inkCtx = null; inkPts = null; inkDown = false;
  }

  function buildInkCanvas() {
    destroyInkCanvas();
    var inner = $('#readerInner');
    if (!inner) return;
    var w = inner.clientWidth, h = inner.scrollHeight;
    var dpr = window.devicePixelRatio || 1;
    var c = document.createElement('canvas');
    c.className = 'ink-canvas';
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    c.style.width = w + 'px';
    c.style.height = h + 'px';
    var ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.strokeStyle = '#d0453a';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    inner.appendChild(c);
    inkCanvas = c; inkCtx = ctx;
    c.addEventListener('pointerdown', inkStart);
    c.addEventListener('pointermove', inkMove);
    c.addEventListener('pointerup', inkEnd);
    c.addEventListener('pointercancel', inkEnd);
  }

  function inkPos(e) {
    var r = inkCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function inkStart(e) {
    if (!inkCtx) return;
    e.preventDefault();
    try { inkCanvas.setPointerCapture(e.pointerId); } catch (err) { /* 老浏览器 */ }
    inkDown = true;
    inkPts = [inkPos(e)];
    inkCtx.beginPath();
    inkCtx.moveTo(inkPts[0].x, inkPts[0].y);
  }

  function inkMove(e) {
    if (!inkDown || !inkPts) return;
    e.preventDefault();
    var p = inkPos(e);
    var last = inkPts[inkPts.length - 1];
    if (Math.abs(p.x - last.x) < 1.2 && Math.abs(p.y - last.y) < 1.2) return;   // 太密的点不要
    inkPts.push(p);
    inkCtx.lineTo(p.x, p.y);
    inkCtx.stroke();
  }

  function inkEnd() {
    if (!inkDown) return;
    inkDown = false;
    var pts = inkPts;
    inkPts = null;
    if (!pts || pts.length < 4) { clearInkCanvas(); return; }
    saveInk(pts);
  }

  function clearInkCanvas() {
    if (inkCtx && inkCanvas) inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  }

  function saveInk(pts) {
    var card = reader.card, inner = $('#readerInner');
    if (!card || !inner || !reader.body) return;
    // 必须以 reader.body 为准：drawInk 也是在 body 里找第 blk 个元素，两边容器不一致就会错位
    var blocks = reader.body.querySelectorAll(INK_SEL);
    var ir = inner.getBoundingClientRect();
    var cx = 0, cy = 0;
    pts.forEach(function (p) { cx += p.x; cy += p.y; });
    cx /= pts.length; cy /= pts.length;

    // 落笔中心落在哪个段落里，就绑哪个；嵌套时取面积最小的那个（最具体）
    var best = -1, bestArea = Infinity;
    for (var i = 0; i < blocks.length; i++) {
      var r = blocks[i].getBoundingClientRect();
      var l = r.left - ir.left, t = r.top - ir.top;
      if (cx >= l && cx <= l + r.width && cy >= t && cy <= t + r.height) {
        var area = r.width * r.height;
        if (area < bestArea) { bestArea = area; best = i; }
      }
    }
    if (best < 0) {
      toast('没找到落笔的段落，画在文字上再试', 'err');
      clearInkCanvas();
      return;
    }
    var rr = blocks[best].getBoundingClientRect();
    var bl = rr.left - ir.left, bt = rr.top - ir.top;
    var rel = pts.map(function (p) {
      return [
        Math.round((p.x - bl) / rr.width * 1000) / 10,
        Math.round((p.y - bt) / rr.height * 1000) / 10
      ];
    });
    var list = (card.annot || []).slice();
    list.push({ id: anId(), k: 'ink', blk: best, c: 'r', pts: rel, at: nowStamp() });
    clearInkCanvas();
    persistAnnots(card, list, '笔画已保存');
  }

  function toggleDraw(on) {
    drawMode = (on === undefined) ? !drawMode : !!on;
    document.body.classList.toggle('draw-mode', drawMode);
    var btn = $('#btnDraw');
    if (btn) btn.classList.toggle('on', drawMode);
    closeAnBar();
    pendingSel = null;
    var s = window.getSelection();
    if (s) s.removeAllRanges();
    if (drawMode) {
      buildInkCanvas();
      toast('画笔已打开：直接在正文上圈画，松开就保存', 'ok');
    } else {
      destroyInkCanvas();
    }
  }

  /* ---------------- 选中文字 → 浮出工具条 ---------------- */
  function onTextPickUp() {
    if (drawMode) return;
    setTimeout(function () {
      var cap = captureSelection();
      if (!cap) { closeAnBar(); return; }
      var sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      showAnBar(cap, sel.getRangeAt(0).getBoundingClientRect());
    }, 12);
  }

  /* ---------------- 导入 .md 文件 ---------------- */
  /** 读文本文件：先按 UTF-8 解，出现乱码字符就改用 GBK（Windows 上中文 md 常是 GBK） */
  function decodeTextFile(file) {
    return file.arrayBuffer().then(function (buf) {
      var text = '';
      try { text = new TextDecoder('utf-8', { fatal: false }).decode(buf); } catch (e) { text = ''; }
      var bad = (text.match(/\uFFFD/g) || []).length;
      if (bad > 0) {
        try {
          var alt = new TextDecoder('gbk', { fatal: false }).decode(buf);
          if ((alt.match(/\uFFFD/g) || []).length < bad) text = alt;
        } catch (e) { /* 浏览器不支持 gbk 就维持原样 */ }
      }
      return text.replace(/^\uFEFF/, '');
    });
  }

  function isMarkdownFile(f) {
    return /\.(md|markdown|txt)$/i.test(f.name || '') || /^text\/(markdown|plain)$/.test(f.type || '');
  }

  /** 从拖拽事件里取文件：优先 files，取不到就退回 items（不同来源行为不一样） */
  function filesFromDataTransfer(dt) {
    if (!dt) return [];
    if (dt.files && dt.files.length) return Array.prototype.slice.call(dt.files);
    var out = [];
    if (dt.items && dt.items.length) {
      for (var i = 0; i < dt.items.length; i++) {
        var it = dt.items[i];
        if (it.kind === 'file') {
          var f = it.getAsFile ? it.getAsFile() : null;
          if (f) out.push(f);
        }
      }
    }
    return out;
  }

  function postText(url, text) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      body: text
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('导入失败 ' + r.status));
        return j;
      });
    });
  }

  /** 单个文件 → 解析后填进编辑表单，让用户过一眼再保存 */
  var fillSeq = 0;
  function fillFromMd(file) {
    var seq = ++fillSeq;
    return decodeTextFile(file).then(function (text) {
      var url = '/api/parse?name=' + encodeURIComponent(file.name || '') +
        '&mtime=' + (file.lastModified || '');
      return postText(url, text);
    }).then(function (j) {
      if (seq !== fillSeq) return;   // 期间又导入了别的文件，丢弃这次结果，避免旧结果覆盖新结果
      $('#fTitle').value = j.title || '';
      $('#fTags').value = (j.tags || []).join(', ');
      $('#fPinned').checked = !!j.pinned;
      $('#fBody').value = j.content || '';
      if (!$('#fCat').value.trim() && state.current !== '__all__') $('#fCat').value = state.current;
      schedulePreview();
      toast('已解析，检查后点「保存卡片」', 'ok');
    });
  }

  /** 多个文件 → 直接批量建卡 */
  function importMdFiles(files, category) {
    var ok = 0, fail = 0;
    toast('正在导入 ' + files.length + ' 个文件…');
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return decodeTextFile(f).then(function (text) {
          var url = '/api/import?name=' + encodeURIComponent(f.name || '') +
            '&category=' + encodeURIComponent(category || '未分类') +
            '&mtime=' + (f.lastModified || '');
          return postText(url, text);
        }).then(function () { ok++; })
          .catch(function (e) { fail++; console.error('导入失败:', f.name, e); });
      });
    });
    return chain.then(function () {
      return load(true);
    }).then(function () {
      if (ok && !fail) toast('已导入 ' + ok + ' 张卡片到「' + (category || '未分类') + '」', 'ok');
      else if (ok && fail) toast('导入成功 ' + ok + ' 张，失败 ' + fail + ' 张', 'err');
      else toast('导入失败，请检查文件', 'err');
    });
  }

  /** 拖拽进来的文件：.md 直接导入，图片则开一张新卡片把图放进去 */
  function handleDroppedFiles(files) {
    var mds = files.filter(isMarkdownFile);
    var imgs = files.filter(function (f) { return /^image\//.test(f.type || ''); });
    var cat = state.current === '__all__' ? '' : state.current;

    if (mds.length) {
      if (!cat) cat = (prompt('这些卡片放到哪个类别？（例如：自动控制原理）', '') || '未分类').trim();
      importMdFiles(mds, cat);
    }
    if (imgs.length) {
      openEditor(null, cat);
      imgs.forEach(uploadImage);
    }
    if (!mds.length && !imgs.length) toast('只认识 .md 笔记和图片文件', 'err');
  }

  var dragDepth = 0;
  function hasFiles(e) {
    var t = e.dataTransfer && e.dataTransfer.types;
    if (!t) return false;
    return Array.prototype.indexOf.call(t, 'Files') >= 0;
  }
  function showDrop(on) {
    var dz = $('#dropzone');
    if (!dz) return;
    if (on) {
      var cat = state.current === '__all__' ? '' : state.current;
      $('#dropzoneHint').textContent = cat
        ? '松手后自动导入到「' + cat + '」'
        : '松手后自动解析成卡片（会先问你放进哪个类别）';
    }
    dz.hidden = !on;
  }

  /* ---------------- 编辑器预览 ---------------- */
  var previewTimer = null;
  function schedulePreview() {
    if (!ed.preview) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, 220);
  }
  function updatePreview() {
    var pane = $('#previewPane');
    var cat = $('#fCat').value.trim();
    R.renderMarkdown($('#fBody').value, pane, { basePath: cat, collapsible: false });
    resolveLocalImages(pane);
  }

  /* ---------------- 图片灯箱 ----------------
     图片本来只用 max-width/height 铺满屏幕，手机上放大不了（正文里的小图根本看不清）。
     这里补上：双指捏合缩放、放大后单指拖动、双击放大/还原、桌面滚轮缩放。 */
  var lbG = { s: 1, tx: 0, ty: 0, d0: 0, s0: 1, x0: 0, y0: 0, drag: false, moved: false };

  function lbDist(t) {
    var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY;
    return Math.sqrt(dx * dx + dy * dy) || 1;
  }
  function lbApply() {
    var img = $('#lightboxImg');
    if (!img) return;
    img.style.transform = 'translate(' + lbG.tx + 'px,' + lbG.ty + 'px) scale(' + lbG.s + ')';
  }
  /** 放大后限制拖动范围，别把图拖到屏幕外找不着 */
  function lbClamp() {
    var img = $('#lightboxImg');
    if (!img) return;
    var w = img.offsetWidth * lbG.s, h = img.offsetHeight * lbG.s;
    var mx = Math.max(0, (w - img.offsetWidth) / 2);
    var my = Math.max(0, (h - img.offsetHeight) / 2);
    lbG.tx = Math.min(mx, Math.max(-mx, lbG.tx));
    lbG.ty = Math.min(my, Math.max(-my, lbG.ty));
  }
  function lbReset() {
    lbG.s = 1; lbG.tx = 0; lbG.ty = 0; lbG.d0 = 0; lbG.s0 = 1;
    lbG.drag = false; lbG.moved = false;
    var img = $('#lightboxImg');
    if (img) img.style.transform = '';
  }
  function openLightbox(src) {
    var lb = $('#lightbox');
    lbReset();
    $('#lightboxImg').src = src;
    lb.hidden = false;
    var hint = $('#lbHint');
    if (hint) {
      hint.classList.remove('fade');
      clearTimeout(hint._t);
      hint._t = setTimeout(function () { hint.classList.add('fade'); }, 2200);
    }
  }
  function closeLightbox() {
    var lb = $('#lightbox');
    lb.hidden = true;
    $('#lightboxImg').src = '';
    lbReset();
  }
  function lbZoomTo(s) {
    lbG.s = Math.min(6, Math.max(1, s));
    if (lbG.s <= 1.02) { lbG.s = 1; lbG.tx = 0; lbG.ty = 0; }
    lbClamp();
    lbApply();
  }

  function bindLightboxGestures() {
    var lb = $('#lightbox');
    if (!lb) return;

    var closeBtn = $('#lbClose');
    if (closeBtn) {
      closeBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        closeLightbox();
      });
    }

    lb.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) {
        lbG.d0 = lbDist(e.touches);
        lbG.s0 = lbG.s;
        lbG.drag = false;
      } else if (e.touches.length === 1) {
        lbG.moved = false;
        if (lbG.s > 1.02) {
          lbG.drag = true;
          lbG.x0 = e.touches[0].clientX - lbG.tx;
          lbG.y0 = e.touches[0].clientY - lbG.ty;
        }
      }
    }, { passive: true });

    lb.addEventListener('touchmove', function (e) {
      if (e.touches.length === 2 && lbG.d0) {
        e.preventDefault();
        lbZoomTo(lbG.s0 * (lbDist(e.touches) / lbG.d0));
        lbG.moved = true;
      } else if (lbG.drag && e.touches.length === 1) {
        e.preventDefault();
        lbG.tx = e.touches[0].clientX - lbG.x0;
        lbG.ty = e.touches[0].clientY - lbG.y0;
        lbG.moved = true;
        lbClamp();
        lbApply();
      }
    }, { passive: false });

    lb.addEventListener('touchend', function (e) {
      if (e.touches.length === 0) lbG.drag = false;
    }, { passive: true });

    // 双击放大 / 还原（两次 tap 间隔 300ms 内）
    var lastTap = 0;
    lb.addEventListener('touchend', function (e) {
      if (e.touches.length) return;
      var now = Date.now();
      if (now - lastTap < 300 && !lbG.moved) {
        if (lbG.s > 1.2) { lbReset(); lbApply(); }
        else { lbG.s = 2.4; lbG.tx = 0; lbG.ty = 0; lbClamp(); lbApply(); }
        e.preventDefault();
      }
      lastTap = now;
    }, { passive: false });

    // 桌面滚轮缩放
    lb.addEventListener('wheel', function (e) {
      e.preventDefault();
      lbZoomTo(lbG.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    }, { passive: false });

    // 桌面拖动（放大后按住移动）
    var mdrag = false, mx0 = 0, my0 = 0;
    lb.addEventListener('mousedown', function (e) {
      if (lbG.s <= 1.02 || e.target !== $('#lightboxImg')) return;
      mdrag = true;
      mx0 = e.clientX - lbG.tx;
      my0 = e.clientY - lbG.ty;
      e.preventDefault();
    });
    window.addEventListener('mousemove', function (e) {
      if (!mdrag) return;
      lbG.tx = e.clientX - mx0;
      lbG.ty = e.clientY - my0;
      lbClamp();
      lbApply();
    });
    window.addEventListener('mouseup', function () { mdrag = false; });

    // 只有点背景才关闭：点图片本身、或者刚拖动完，都不关
    lb.addEventListener('click', function (e) {
      if (e.target === lb && !lbG.moved) closeLightbox();
      lbG.moved = false;
    });
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    // 「新建卡片」只有侧栏那一颗（2026-10-11 按用户要求去掉了顶栏与手机底部的重复入口）
    $('#btnNewSide').addEventListener('click', function () { openEditor(null, state.current === '__all__' ? '' : state.current); });
    $('#btnNewCat').addEventListener('click', newCategory);
    $('#btnRefresh').addEventListener('click', function () {
      load(true).then(function () { toast('已重新读取文件夹', 'ok'); });
    });
    $('#btnReveal').addEventListener('click', function () {
      api('/api/reveal', { method: 'POST', body: {} }).catch(function (e) { toast(e.message, 'err'); });
    });

    // 主题切换（外观色点）
    var dots = $('#themeDots');
    if (dots) {
      dots.addEventListener('click', function (e) {
        var b = e.target.closest('.tdot');
        if (b) applyTheme(b.dataset.theme);
      });
      applyTheme(currentTheme());
    }

    // 云同步
    $('#btnSync').addEventListener('click', function () { doSync(false); });
    $('#btnSettings').addEventListener('click', openSettings);
    $('#btnSettingsClose').addEventListener('click', closeSettings);
    $('#btnSettingsCancel').addEventListener('click', closeSettings);
    $('#settingsBackdrop').addEventListener('click', closeSettings);
    $('#btnSettingsSave').addEventListener('click', saveSettings);
    $('#btnTestConn').addEventListener('click', testConn);
    $('#btnCreateRepo').addEventListener('click', createRepoAndUpload);

    $('#searchInput').addEventListener('input', onSearchInput);
    $('#btnClearSearch').addEventListener('click', function () {
      $('#searchInput').value = '';
      $('#btnClearSearch').hidden = true;
      clearSearch();
      renderBoard();
    });
    $('#searchInput').addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { this.value = ''; $('#btnClearSearch').hidden = true; clearSearch(); renderBoard(); this.blur(); }
    });

    // 批量整理（多选后移动 / 复制）
    $('#btnSelectMode').addEventListener('click', function () {
      state.selectMode = !state.selectMode;
      this.classList.toggle('on', state.selectMode);
      if (state.selectMode) {
        toast('勾选卡片，然后一起移动或复制', 'ok');
      } else {
        clearSelection();
      }
    });
    $('#selClear').addEventListener('click', clearSelection);
    $('#selMove').addEventListener('click', function () { moveOrCopy(selectedIds(), 'move'); });
    $('#selCopy').addEventListener('click', function () { moveOrCopy(selectedIds(), 'copy'); });
    $('#selDelete').addEventListener('click', deleteSelected);
    $('#selAll').addEventListener('click', function () {
      var list = currentCards();
      var all = selectedIds().length >= list.length;
      state.selected = {};
      if (!all) list.forEach(function (c) { state.selected[c.id] = true; });
      $$('.card').forEach(function (el) { el.classList.toggle('selected', !!state.selected[el.dataset.id]); });
      updateSelBar();
    });

    // 类别选择弹窗
    $('#pickerCancel').addEventListener('click', function () { closePicker(null); });
    $('#pickerBackdrop').addEventListener('click', function () { closePicker(null); });
    $('#pickerNewBtn').addEventListener('click', function () {
      var v = $('#pickerNew').value.trim();
      if (!v) { $('#pickerNew').focus(); return; }
      closePicker(v);
    });
    $('#pickerNew').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('#pickerNewBtn').click(); }
      if (e.key === 'Escape') { e.preventDefault(); closePicker(null); }
    });

    // 卡片大小
    $('#densMinus').addEventListener('click', function () { stepDensity(-1); });
    $('#densPlus').addEventListener('click', function () { stepDensity(1); });
    $('#btnReaderSize').addEventListener('click', cycleReaderSize);

    $('#sortSel').value = state.sort;
    $('#sortSel').addEventListener('change', function () {
      state.sort = this.value;
      localStorage.setItem('cn.sort', state.sort);
      renderBoard();
    });

    // 侧栏类别：拖动排序（「全部卡片」固定在第一位，不参与拖动）
    // levelOf 让拖动只在同一层里生效：子类不会被拖到根层去
    makeReorder($('#catList'), {
      itemSelector: '.cat-item',
      scroller: $('.side-scroll'),
      pinned: function (el) { return el.dataset.cat === '__all__'; },
      canDrag: function (el) { return el.dataset.cat !== '__all__'; },
      levelOf: function (el) { return el.dataset.depth; },
      getId: function (el) { return el.dataset.cat; },
      onCommit: function (names) {
        saveCatOrder(names);
        toast('类别顺序已保存（只在这台设备生效）', 'ok');
      }
    });

    // 卡片：拖动排序（只在一个类别里做；「全部卡片」是跨类别的混合列表，不支持）
    makeReorder($('#board'), {
      itemSelector: '.card',
      canDrag: function () { return canReorderCards(); },
      onBlocked: function () { toast('想拖动排序，请先点进某一个类别（「全部卡片」里不支持）', 'err'); },
      getId: function (el) { return el.dataset.id; },
      onCommit: function (ids) {
        var cat = state.current;
        if (cat === '__all__') return;
        saveCardOrder(cat, ids);
        if (state.sort !== 'manual') {
          state.sort = 'manual';
          localStorage.setItem('cn.sort', state.sort);
          var sel = $('#sortSel');
          if (sel) sel.value = 'manual';
          toast('已切到「手动排序」，顺序已保存', 'ok');
        } else {
          toast('顺序已保存', 'ok');
        }
      }
    });

    $$('#viewSeg button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.view === state.view);
      b.addEventListener('click', function () {
        state.view = b.dataset.view;
        localStorage.setItem('cn.view', state.view);
        $$('#viewSeg button').forEach(function (x) { x.classList.toggle('on', x === b); });
        renderBoard();
      });
    });

    // 阅读浮层
    $('#btnReaderClose').addEventListener('click', closeReader);
    $('#readerBackdrop').addEventListener('click', closeReader);
    $('#btnEdit').addEventListener('click', function () {
      if (reader.card) { var c = reader.card; closeReader(); setTimeout(function () { openEditor(c); }, 200); }
    });
    $('#btnFontUp').addEventListener('click', function () { reader.fontSize += 0.06; applyFontSize(); });
    $('#btnFontDown').addEventListener('click', function () { reader.fontSize -= 0.06; applyFontSize(); });
    $('#btnFoldAll').addEventListener('click', function () {
      var folded = $('#readerBody').dataset.folded !== '1';
      $('#readerBody').dataset.folded = folded ? '1' : '0';
      R.foldAll($('#readerBody'), folded);
    });
    $('#readerFoot').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn || !reader.card) return;
      var act = btn.dataset.act;
      if (act === 'edit') { var c = reader.card; closeReader(); setTimeout(function () { openEditor(c); }, 200); }
      if (act === 'delete') deleteCard(reader.card.id, reader.card.title);
      if (act === 'move' || act === 'copy2') {
        var rid = reader.card.id;
        closeReader();
        setTimeout(function () { moveOrCopy([rid], act === 'move' ? 'move' : 'copy'); }, 220);
      }
      if (act === 'copy') {
        navigator.clipboard.writeText(reader.card.content).then(function () { toast('正文已复制', 'ok'); },
          function () { toast('复制失败', 'err'); });
      }
      if (act === 'reveal') {
        api('/api/reveal', { method: 'POST', body: { id: reader.card.id } }).catch(function (er) { toast(er.message, 'err'); });
      }
      if (act === 'print') {
        window.open('print.html?id=' + encodeURIComponent(reader.card.id), '_blank');
      }
    });
    $('#readerBody').addEventListener('click', function (e) {
      var img = e.target.closest('img');
      if (img) { e.stopPropagation(); openLightbox(img.src); return; }
      var a = e.target.closest('a');
      if (a && /^https?:/i.test(a.getAttribute('href') || '')) { a.target = '_blank'; a.rel = 'noreferrer'; }
    });
    bindLightboxGestures();

    // —— 批注：选中文字浮出工具条，点已有标记可改色 / 加备注 / 取消 ——
    var rbody = $('#readerBody');
    ['mouseup', 'touchend'].forEach(function (ev) {
      rbody.addEventListener(ev, onTextPickUp);
    });
    rbody.addEventListener('click', function (e) {
      if (window.getSelection().toString()) return;   // 正在选字，别弹菜单
      var m = e.target.closest('mark.an-mark');
      if (m) { openAnnotMenu(m); return; }
      var ink = e.target.closest('.an-ink');
      if (ink) openAnnotMenu(ink);
    });
    document.addEventListener('click', function (e) {
      var btn = e.target.closest && e.target.closest('.an-bar button');
      if (btn) {
        var card = reader.card;
        if (!card) return;
        if (btn.dataset.color) { addHighlight(card, btn.dataset.color, ''); return; }
        var act = btn.dataset.act;
        if (act === 'cancel') {
          pendingSel = null;
          closeAnBar();
          var s = window.getSelection();
          if (s) s.removeAllRanges();
        } else if (act === 'note') {
          var v = prompt('给这段加个备注（留空就只高亮）：', '');
          if (v === null) return;
          addHighlight(card, 'y', v.trim());
        }
        return;
      }
      if (anBar && !anBar.contains(e.target)) { closeAnBar(); pendingSel = null; }
    });

    // 画笔开关
    var drawBtn = $('#btnDraw');
    if (drawBtn) drawBtn.addEventListener('click', function () { toggleDraw(); });
    // 窗口宽度变了，canvas 得按新高度重建（不然笔迹会错位到画布外）
    window.addEventListener('resize', function () {
      if (drawMode) buildInkCanvas();
    });

    // 编辑弹窗
    $('#btnModalClose').addEventListener('click', function () { closeEditor(); });
    $('#btnCancel').addEventListener('click', function () { closeEditor(); });
    $('#modalBackdrop').addEventListener('click', function () { closeEditor(); });
    $('#btnSave').addEventListener('click', saveCard);
    $('#fBody').addEventListener('input', schedulePreview);
    $('#fCat').addEventListener('input', schedulePreview);
    $('#fBody').addEventListener('paste', handlePasteImage);

    var editorBox = document.querySelector('.editor');
    ['dragenter', 'dragover'].forEach(function (t) {
      editorBox.addEventListener(t, function (e) {
        e.preventDefault(); e.stopPropagation(); editorBox.classList.add('dragging');
      });
    });
    ['dragleave', 'drop'].forEach(function (t) {
      editorBox.addEventListener(t, function (e) {
        e.preventDefault(); e.stopPropagation(); editorBox.classList.remove('dragging');
      });
    });
    editorBox.addEventListener('drop', function (e) {
      var all = filesFromDataTransfer(e.dataTransfer);
      var mds = all.filter(isMarkdownFile);
      var imgs = all.filter(function (f) { return /^image\//.test(f.type || ''); });
      if (mds.length === 1) {
        fillFromMd(mds[0]).catch(function (er) { toast('解析失败：' + er.message, 'err'); });
        return;
      }
      if (mds.length > 1) {
        var cat = $('#fCat').value.trim() || (state.current !== '__all__' ? state.current : '');
        if (!cat) { toast('先在「所属类别」里填一个类别', 'err'); $('#fCat').focus(); return; }
        importMdFiles(mds, cat).then(function () { closeEditor(true); });
      }
      imgs.forEach(uploadImage);
    });

    // 导入 .md 文件
    $('#btnImportMd').addEventListener('click', function () { $('#mdPick').click(); });
    $('#mdPick').addEventListener('change', function () {
      var files = Array.prototype.slice.call(this.files || []);
      this.value = '';
      if (!files.length) return;
      if (files.length === 1) {
        fillFromMd(files[0]).catch(function (er) { toast('解析失败：' + er.message, 'err'); });
        return;
      }
      var cat = $('#fCat').value.trim() || (state.current !== '__all__' ? state.current : '');
      if (!cat) { toast('先在「所属类别」里填一个类别', 'err'); $('#fCat').focus(); return; }
      importMdFiles(files, cat).then(function () { closeEditor(true); });
    });

    // 把 .md 拖到卡片墙 / 窗口任意位置
    document.addEventListener('dragenter', function (e) {
      if (ed.open || !hasFiles(e)) return;
      dragDepth++;
      showDrop(true);
    });
    document.addEventListener('dragover', function (e) {
      if (ed.open || !hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('dragleave', function () {
      if (ed.open) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) showDrop(false);
    });
    document.addEventListener('drop', function (e) {
      if (ed.open || !hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      showDrop(false);
      handleDroppedFiles(filesFromDataTransfer(e.dataTransfer));
    });

    $('#toolbar').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-md]');
      if (!btn) return;
      insertAtCursor(MD_SNIPPETS[btn.dataset.md] || '');
    });
    $('#btnPreview').addEventListener('click', function () {
      ed.preview = !ed.preview;
      this.classList.toggle('on', ed.preview);
      $('#previewPane').hidden = !ed.preview;
      if (ed.preview) updatePreview();
    });

    $('#filePick').addEventListener('change', function () {
      Array.prototype.slice.call(this.files).forEach(uploadImage);
      this.value = '';
    });

    // 移动端侧栏（抽屉）：点遮罩、点完类别、按 Esc 都要能收起来
    $('#btnOpenSide').addEventListener('click', function () { openSide(); });
    $('#btnCloseSide').addEventListener('click', function () { closeSide(); });
    var sb = $('#sideBackdrop');
    if (sb) sb.addEventListener('click', closeSide);
    $('#catList').addEventListener('click', function (e) {
      if (e.target.closest('.cat-more')) return;      // 点的是"⋯"就打开菜单，先别收
      if (e.target.closest('.cat-item')) closeSide();
    });

    // 快捷键
    document.addEventListener('keydown', function (e) {
      var inField = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ''));

      if (e.key === 'Escape') {
        if (!$('#lightbox').hidden) { closeLightbox(); return; }
        if (!$('#settings').hidden) { closeSettings(); return; }
        if (!$('#picker').hidden) { closePicker(null); return; }
        if (ed.open) { closeEditor(); return; }
        if (!$('#reader').hidden) { closeReader(); return; }
        if ($('#sidebar').classList.contains('open')) { closeSide(); return; }
        if (selectedIds().length) { clearSelection(); return; }
      }
      if (ed.open && (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
        e.preventDefault(); saveCard(); return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); $('#searchInput').focus(); $('#searchInput').select(); return;
      }
      if (!inField && !ed.open && e.key === '/') { e.preventDefault(); $('#searchInput').focus(); return; }
      if (!inField && !ed.open && (e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !$('#reader').hidden) {
        e.preventDefault();
        cycleReaderSize();
        return;
      }
      if (!inField && !ed.open && (e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        openEditor(null, state.current === '__all__' ? '' : state.current);
      }
    });

    // 窗口重新获得焦点时同步（比如在别处改了 md 文件）
    window.addEventListener('focus', function () {
      if (!ed.open && $('#reader').hidden) load(true);
    });
    // 切走 / 关页面之前，把还没推的改动推上去（尽力而为，推不动下次打开也会补上）
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && dirty && !syncing) {
        clearTimeout(autoSyncTimer);
        doSync(true);
      }
    });
    window.addEventListener('pagehide', function () {
      if (dirty && !syncing) { clearTimeout(autoSyncTimer); doSync(true); }
    });
    setInterval(function () {
      if (!ed.open && $('#reader').hidden && document.visibilityState === 'visible') load(true);
    }, 45000);
  }

  /** 只有"独立运行"（手机/网页版）才装 Service Worker —— 电脑版不装，免得开发时缓存捣乱 */
  function registerSW() {
    if (!MODE.local) return;
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      try { reg.update(); } catch (e) { /* 忽略 */ }
    }).catch(function () { /* 装不上就算了，不影响使用 */ });
    // 新版本接管后自动刷新一次，避免一直停在旧代码上
    var reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (reloaded) return;
      reloaded = true;
      location.reload();
    });
  }

  /* ---------------- 云同步（Gitee） ---------------- */
  var syncing = false;
  var syncReady = false;      // 是否已配置好云同步
  var autoSyncTimer = null;
  var dirty = false;          // 本地有改动还没推上去

  /**
   * 改动后延迟自动推送。
   * 这一步很关键：以前只有"打开软件时"才同步，导致在电脑上改完、
   * 马上拿起手机，手机还是旧的。现在改完 20 秒后自动推一次。
   */
  function scheduleAutoSync() {
    if (!syncReady) return;
    dirty = true;
    clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(function () { doSync(true); }, 20000);
  }

  function setSyncLabel(text) {
    var el = $('#syncLabel');
    if (el) el.textContent = text || '同步';
  }

  function updateSyncInfo() {
    var info = $('#syncInfo');
    if (MODE.local) {
      var S = window.GiteeSync;
      if (!S || !info) return;
      var c = S.getConfig();
      var last = localStorage.getItem('cn.lastSync') || '';
      syncReady = S.ready();
      info.textContent = syncReady
        ? ('仓库：' + c.owner + '/' + c.repo + (last ? '　上次同步：' + last : ''))
        : '还没有配置云同步';
      return;
    }
    // 文件夹模式：配置在电脑上的服务里，前端拿不到令牌
    api('/api/sync/status').then(function (s) {
      syncReady = !!s.configured;
      if (!info) return;
      if (!syncReady) { info.textContent = '还没有配置云同步'; return; }
      var auto = '';
      if (s.auto && s.auto.at) {
        auto = '　自动同步：' + s.auto.at.slice(11) + (s.auto.ok ? ' 成功' : ' 失败');
      }
      info.textContent = '仓库：' + s.owner + '/' + s.repo +
        (s.lastSync ? '　云端同步：' + s.lastSync : '') + auto;
    }).catch(function () { /* 忽略 */ });
  }

  function openSettings() {
    $('#sOwner').value = '';
    $('#sRepo').value = 'card-notes';
    $('#sBranch').value = '';
    $('#sToken').value = '';
    if (MODE.local) {
      var S = window.GiteeSync;
      var c = S ? S.getConfig() : {};
      $('#sOwner').value = c.owner || '';
      $('#sRepo').value = c.repo || 'card-notes';
      $('#sBranch').value = c.branch || '';
      $('#sToken').value = c.token || '';
    } else {
      api('/api/sync/status').then(function (s) {
        $('#sOwner').value = s.owner || '';
        $('#sRepo').value = s.repo || 'card-notes';
        $('#sBranch').value = s.branch || '';
      }).catch(function () { /* 忽略 */ });
    }
    var st = $('#settingsStatus');
    st.textContent = '';
    st.className = 'settings-status';
    var vt = $('#verTip');
    if (vt) vt.textContent = '版本 ' + APP_VERSION + (MODE.local ? ' · 本地模式' : ' · 文件夹模式');
    updateSyncInfo();
    var m = $('#settings');
    m.hidden = false;
    requestAnimationFrame(function () { m.classList.add('open'); });
    document.body.classList.add('locked');
  }

  function closeSettings() {
    var m = $('#settings');
    if (!m || m.hidden) return;
    m.classList.remove('open');
    document.body.classList.remove('locked');
    setTimeout(function () { m.hidden = true; }, 200);
  }

  function settingsStatus(text, kind) {
    var st = $('#settingsStatus');
    st.textContent = text;
    st.className = 'settings-status' + (kind ? ' ' + kind : '');
  }

  function readSettingsForm() {
    return {
      owner: $('#sOwner').value.trim(),
      repo: $('#sRepo').value.trim(),
      branch: $('#sBranch').value.trim(),
      token: $('#sToken').value.trim()
    };
  }

  function saveSettings() {
    var c = readSettingsForm();
    if (!c.owner || !c.repo || !c.token) { toast('用户名、仓库名、令牌都要填', 'err'); return; }
    if (MODE.local) {
      window.GiteeSync.setConfig(c);
      updateSyncInfo();
      closeSettings();
      toast('已保存，开始首次同步…', 'ok');
      setTimeout(function () { doSync(true); }, 400);
      return;
    }
    // 文件夹模式：配置交给电脑上的服务保存（令牌不会存到浏览器里）
    api('/api/sync/config', { method: 'POST', body: c }).then(function () {
      updateSyncInfo();
      closeSettings();
      toast('已保存，开始首次同步…', 'ok');
      setTimeout(function () { doSync(true); }, 400);
    }).catch(function (e) { toast('保存失败：' + e.message, 'err'); });
  }

  function testConn() {
    var c = readSettingsForm();
    if (!MODE.local) {
      // 文件夹模式：令牌留空也没关系 —— 直接用电脑上已经保存好的配置
      settingsStatus('正在连接…');
      api('/api/sync/test', { method: 'POST', body: c.token ? c : {} }).then(function (r) {
        settingsStatus('✅ 连接成功：' + r.full_name + '\n默认分支：' + r.branch, 'ok');
        updateSyncInfo();
      }).catch(function (e) { settingsStatus('❌ ' + e.message, 'err'); });
      return;
    }
    if (!c.token || !c.owner || !c.repo) { settingsStatus('用户名、仓库名、令牌都要填', 'err'); return; }
    settingsStatus('正在连接…');
    window.GiteeSync.setConfig(c);
    window.GiteeSync.testConnection(c).then(function (r) {
      settingsStatus('✅ 连接成功：' + r.full_name + '\n默认分支：' + r.branch, 'ok');
      updateSyncInfo();
    }).catch(function (e) { settingsStatus('❌ ' + e.message, 'err'); });
  }

  function createRepoAndUpload() {
    var c = readSettingsForm();
    if (!MODE.local) {
      if (!c.token) { settingsStatus('要新建仓库的话，需要把令牌也填上', 'err'); return; }
      settingsStatus('正在检查仓库…');
      api('/api/sync/test', { method: 'POST', body: c }).then(function () {
        closeSettings();
        toast('仓库就绪，开始同步…', 'ok');
        setTimeout(function () { doSync(true); }, 400);
      }).catch(function (e) {
        settingsStatus('❌ ' + e.message + '\n（仓库不存在的话，去 Gitee 网页上建一个私有的 card-notes 即可）', 'err');
      });
      return;
    }
    if (!c.token || !c.owner || !c.repo) { settingsStatus('用户名、仓库名、令牌都要填', 'err'); return; }
    window.GiteeSync.setConfig(c);
    settingsStatus('正在准备仓库…');
    window.GiteeSync.bootstrap(function (t) { settingsStatus(t); })
      .then(function () {
        closeSettings();
        toast('仓库就绪，开始上传本地卡片…', 'ok');
        setTimeout(function () { doSync(true); }, 400);
      })
      .catch(function (e) { settingsStatus('❌ ' + e.message, 'err'); });
  }

  function doSync(silent) {
    if (syncing) { if (!silent) toast('正在同步中…'); return Promise.resolve(); }
    syncing = true;
    setSyncLabel('同步中…');

    if (!MODE.local) {
      // 文件夹模式：交给电脑上的服务去读写真实文件
      return api('/api/sync', { method: 'POST', body: {} }).then(function (d) {
        syncing = false;
        dirty = false;
        setSyncLabel('同步');
        var r = d.result;
        updateSyncInfo();
        toast('同步完成：拉取 ' + r.pulled + ' · 上传 ' + r.pushed + (r.deleted ? ' · 删除 ' + r.deleted : ''), 'ok');
        if (r.conflicts && r.conflicts.length) {
          setTimeout(function () { toast('有 ' + r.conflicts.length + ' 张两端都改过，云端那份已存为「(云端副本)」', 'err'); }, 3000);
        }
        return load(true);
      }).catch(function (e) {
        syncing = false;
        setSyncLabel('同步');
        if (!silent) toast('同步失败：' + e.message, 'err');
        if (/还没配置/.test(e.message) && !silent) openSettings();
      });
    }

    var S = window.GiteeSync;
    if (!S.ready()) {
      syncing = false;
      setSyncLabel('同步');
      if (!silent) { toast('先配置云同步', 'err'); openSettings(); }
      return Promise.resolve();
    }
    return S.sync(function () { setSyncLabel('同步中…'); })
      .then(function (r) {
        syncing = false;
        dirty = false;
        setSyncLabel('同步');
        localStorage.setItem('cn.lastSync', window.LocalAPI.nowStr());
        updateSyncInfo();
        toast('同步完成：拉取 ' + r.pulled + ' · 上传 ' + r.pushed + (r.deleted ? ' · 删除 ' + r.deleted : ''), 'ok');
        if (r.conflicts.length) {
          setTimeout(function () {
            toast('有 ' + r.conflicts.length + ' 张两端都改过，云端那份已存为「(云端副本)」', 'err');
          }, 3000);
        }
        return load(true);
      })
      .catch(function (e) {
        syncing = false;
        setSyncLabel('同步');
        toast('同步失败：' + e.message, 'err');
      });
  }

  /* ---------------- 启动 ---------------- */
  bind();
  applyReaderSize();
  detectMode().then(function () {
    document.body.classList.toggle('local-mode', MODE.local);
    if (MODE.local) {
      var sub = $('#brandSub');
      if (sub) sub.textContent = '正在读取…';
    }
    registerSW();
    load().then(function () {
      updateSyncInfo();
      // 配好云同步的话，启动时自动对齐一次
      if (window.GiteeSync && window.GiteeSync.ready()) setTimeout(function () { doSync(true); }, 800);
    });
  });
  window.__cardnote = {
    state: state, load: load, render: renderBoard,
    // 给自动化测试/截图用：直接设定卡片大小档位（0=紧凑 … 5=单列）
    setDensity: function (i) { state.density = i; applyDensity(); renderBoard(); },
    // 同上：设定网格/列表视图（否则前一个页面改过的视图会被后面的页面继承）
    setView: function (v) {
      state.view = v === 'list' ? 'list' : 'grid';
      localStorage.setItem('cn.view', state.view);
      $$('#viewSeg button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === state.view); });
      renderBoard();
    },
    setTheme: applyTheme,
    appVersion: APP_VERSION
  };
})();
