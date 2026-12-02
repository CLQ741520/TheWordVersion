/* ============================================================
   AsyWL 忆廿 · Windows 桌面版界面原型
   全部数据均为本地模拟，仅用于视觉与交互确认
   ============================================================ */

(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const icon = (name, cls = '') => `<svg class="icon ${cls}"><use href="#ic-${name}"></use></svg>`;
  const esc = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
    );
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const shuffle = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  /* ───────────────────────── 模拟数据 ───────────────────────── */

  let words = [
    { id: 'w1', word: 'abandon', phoneticUS: '/əˈbændən/', phoneticUK: '/əˈbændən/', meaning: 'v. 放弃；抛弃；离弃', status: 'learning', mastery: 64, due: '今天 20:00', example: 'He <em>abandoned</em> the plan after the meeting.', exampleCn: '会议结束后，他放弃了这个计划。' },
    { id: 'w2', word: 'benevolent', phoneticUS: '/bəˈnevələnt/', phoneticUK: '/bɪˈnevələnt/', meaning: 'adj. 仁慈的；乐善好施的', status: 'learning', mastery: 48, due: '今天 21:30', example: 'A <em>benevolent</em> stranger paid for her ticket.', exampleCn: '一位好心的陌生人替她付了车票钱。' },
    { id: 'w3', word: 'diligent', phoneticUS: '/ˈdɪlɪdʒənt/', phoneticUK: '/ˈdɪlɪdʒənt/', meaning: 'adj. 勤奋的；用功的', status: 'mastered', mastery: 92, due: '12 月 6 日', example: 'She is a <em>diligent</em> student who never gives up.', exampleCn: '她是一个从不放弃的勤奋学生。' },
    { id: 'w4', word: 'eloquent', phoneticUS: '/ˈeləkwənt/', phoneticUK: '/ˈeləkwənt/', meaning: 'adj. 雄辩的；有说服力的', status: 'learning', mastery: 57, due: '今天 19:10', example: 'His <em>eloquent</em> speech moved the audience.', exampleCn: '他雄辩的演讲打动了听众。' },
    { id: 'w5', word: 'inevitable', phoneticUS: '/ɪnˈevɪtəbl/', phoneticUK: '/ɪnˈevɪtəbl/', meaning: 'adj. 不可避免的；必然发生的', status: 'reviewing', mastery: 35, due: '昨天 22:00', overdue: true, example: 'Change is <em>inevitable</em>, so we should embrace it.', exampleCn: '变化不可避免，所以我们应该拥抱它。' },
    { id: 'w6', word: 'meticulous', phoneticUS: '/məˈtɪkjələs/', phoneticUK: '/məˈtɪkjələs/', meaning: 'adj. 一丝不苟的；极其仔细的', status: 'learning', mastery: 71, due: '明天 09:00', example: 'The designer is <em>meticulous</em> about every detail.', exampleCn: '这位设计师对每个细节都一丝不苟。' },
    { id: 'w7', word: 'resilient', phoneticUS: '/rɪˈzɪliənt/', phoneticUK: '/rɪˈzɪliənt/', meaning: 'adj. 有韧性的；能迅速恢复的', status: 'mastered', mastery: 88, due: '12 月 8 日', example: 'Children are often more <em>resilient</em> than adults.', exampleCn: '孩子往往比成年人更有韧性。' },
    { id: 'w8', word: 'sufficient', phoneticUS: '/səˈfɪʃənt/', phoneticUK: '/səˈfɪʃənt/', meaning: 'adj. 足够的；充分的', status: 'reviewing', mastery: 42, due: '今天 18:00', example: 'We have <em>sufficient</em> evidence to support the claim.', exampleCn: '我们有足够的证据支持这一说法。' },
    { id: 'w9', word: 'transparent', phoneticUS: '/trænsˈpærənt/', phoneticUK: '/trænzˈpærənt/', meaning: 'adj. 透明的；公开透明的', status: 'learning', mastery: 63, due: '明天 20:30', example: 'The process should be <em>transparent</em> to everyone.', exampleCn: '这个过程应该对所有人公开透明。' },
    { id: 'w10', word: 'vulnerable', phoneticUS: '/ˈvʌlnərəbl/', phoneticUK: '/ˈvʌlnərəbl/', meaning: 'adj. 脆弱的；易受伤害的', status: 'reviewing', mastery: 29, due: '昨天 16:20', overdue: true, example: 'The system is <em>vulnerable</em> to small errors.', exampleCn: '这个系统容易受到小错误的影响。' },
    { id: 'w11', word: 'ambiguous', phoneticUS: '/æmˈbɪɡjuəs/', phoneticUK: '/æmˈbɪɡjuəs/', meaning: 'adj. 模棱两可的；含糊不清的', status: 'learning', mastery: 51, due: '今天 22:40', example: 'The instructions were <em>ambiguous</em> and confusing.', exampleCn: '这些说明含糊不清，令人困惑。' },
    { id: 'w12', word: 'coherent', phoneticUS: '/koʊˈhɪrənt/', phoneticUK: '/kəʊˈhɪərənt/', meaning: 'adj. 连贯的；条理清楚的', status: 'mastered', mastery: 95, due: '12 月 12 日', example: 'She gave a <em>coherent</em> account of the incident.', exampleCn: '她对事件做了条理清楚的叙述。' },
  ];

  const extraWords = [
    ['accurate', '/ˈækjərət/', '/ˈækjərət/', 'adj. 准确的；精确的'],
    ['brilliant', '/ˈbrɪliənt/', '/ˈbrɪliənt/', 'adj. 杰出的；聪颖的'],
    ['cautious', '/ˈkɔːʃəs/', '/ˈkɔːʃəs/', 'adj. 谨慎的；小心的'],
    ['deliberate', '/dɪˈlɪbərət/', '/dɪˈlɪbərət/', 'adj. 深思熟虑的；故意的'],
    ['efficient', '/ɪˈfɪʃnt/', '/ɪˈfɪʃnt/', 'adj. 高效的；效率高的'],
    ['fragile', '/ˈfrædʒl/', '/ˈfrædʒaɪl/', 'adj. 易碎的；脆弱的'],
    ['generous', '/ˈdʒenərəs/', '/ˈdʒenərəs/', 'adj. 慷慨的；大方的'],
    ['hilarious', '/hɪˈleriəs/', '/hɪˈleəriəs/', 'adj. 滑稽的；十分有趣的'],
    ['immense', '/ɪˈmens/', '/ɪˈmens/', 'adj. 巨大的；广大的'],
    ['jealous', '/ˈdʒeləs/', '/ˈdʒeləs/', 'adj. 嫉妒的；吃醋的'],
    ['keen', '/kiːn/', '/kiːn/', 'adj. 热衷的；敏锐的'],
    ['loyal', '/ˈlɔɪəl/', '/ˈlɔɪəl/', 'adj. 忠诚的；忠实的'],
    ['modest', '/ˈmɑːdɪst/', '/ˈmɒdɪst/', 'adj. 谦虚的；适度的'],
    ['nervous', '/ˈnɜːrvəs/', '/ˈnɜːvəs/', 'adj. 紧张的；焦虑的'],
    ['obvious', '/ˈɑːbviəs/', '/ˈɒbviəs/', 'adj. 明显的；显而易见的'],
    ['patient', '/ˈpeɪʃnt/', '/ˈpeɪʃnt/', 'adj. 耐心的；有耐性的'],
    ['reliable', '/rɪˈlaɪəbl/', '/rɪˈlaɪəbl/', 'adj. 可靠的；可信赖的'],
    ['sincere', '/sɪnˈsɪr/', '/sɪnˈsɪə/', 'adj. 真诚的；诚挚的'],
    ['talented', '/ˈtæləntɪd/', '/ˈtæləntɪd/', 'adj. 有天赋的；有才能的'],
    ['unique', '/juˈniːk/', '/juˈniːk/', 'adj. 独特的；唯一的'],
    ['vivid', '/ˈvɪvɪd/', '/ˈvɪvɪd/', 'adj. 生动的；鲜明的'],
    ['willing', '/ˈwɪlɪŋ/', '/ˈwɪlɪŋ/', 'adj. 愿意的；乐意的'],
    ['enthusiastic', '/ɪnθuːziˈæstɪk/', '/ɪnˌθjuːziˈæstɪk/', 'adj. 热情的；热心的'],
    ['flexible', '/ˈfleksəbl/', '/ˈfleksəbl/', 'adj. 灵活的；可变通的'],
  ];

  const statusCycle = ['learning', 'reviewing', 'mastered', 'learning', 'new', 'reviewing'];
  const dueCycle = ['今天 20:00', '明天 09:00', '12 月 9 日', '今天 21:00', '12 月 15 日', '昨天 18:30'];

  extraWords.forEach(([word, phoneticUS, phoneticUK, meaning], index) => {
    words.push({
      id: `w${13 + index}`,
      word,
      phoneticUS,
      phoneticUK,
      meaning,
      status: statusCycle[index % statusCycle.length],
      mastery: 24 + ((index * 17) % 71),
      due: dueCycle[index % dueCycle.length],
      overdue: index % 9 === 4,
      example: '',
      exampleCn: '',
    });
  });

  const STATUS = {
    learning: { label: '学习中', cls: 'learning' },
    reviewing: { label: '待复习', cls: 'reviewing' },
    mastered: { label: '已掌握', cls: 'mastered' },
    new: { label: '未开始', cls: 'new' },
  };

  let history = [
    { id: 'h1', file: 'mmexport1795836277748.jpg', date: '2026-11-28', time: '11:29', daysAgo: 4, words: ['abandon', 'benevolent', 'eloquent', 'inevitable', 'meticulous'] },
    { id: 'h2', file: 'IMG_20261127_204512.jpg', date: '2026-11-27', time: '20:45', daysAgo: 5, words: ['diligent', 'resilient', 'sufficient', 'transparent'] },
    { id: 'h3', file: '屏幕截图 2026-11-26 182210.png', date: '2026-11-26', time: '18:22', daysAgo: 6, words: ['vulnerable', 'ambiguous', 'coherent'] },
    { id: 'h4', file: '微信图片_20261125103033.jpg', date: '2026-11-25', time: '10:30', daysAgo: 7, words: ['abandon', 'diligent', 'meticulous', 'resilient'] },
    { id: 'h5', file: 'notes-unit3.png', date: '2026-11-21', time: '09:14', daysAgo: 11, words: ['eloquent', 'inevitable', 'sufficient'] },
    { id: 'h6', file: 'mmexport1795000123456.jpg', date: '2026-11-17', time: '21:07', daysAgo: 15, words: ['benevolent', 'transparent', 'vulnerable', 'coherent', 'ambiguous'] },
  ];

  const activities = [
    { text: '完成复习 <strong>8</strong> 个单词，正确率 <strong>88%</strong>', time: '今天 09:42', cls: 'green' },
    { text: '识别图片 <strong>mmexport1795836277748.jpg</strong>，提取 <strong>9</strong> 个单词', time: '今天 09:18', cls: '' },
    { text: '生词本新增 <strong>4</strong> 个单词', time: '昨天 21:06', cls: 'amber' },
    { text: '完成测验 <strong>10</strong> 题，得分 <strong>83</strong>', time: '昨天 20:31', cls: 'green' },
  ];

  const VIEW_META = {
    ocr: { label: '单词识别', title: '单词识别 · AsyWL 忆廿' },
    wordbook: { label: '生词本', title: '生词本 · AsyWL 忆廿' },
    review: { label: '复习', title: '复习 · AsyWL 忆廿' },
    read: { label: '跟读', title: '跟读测验 · AsyWL 忆廿' },
    quiz: { label: '测验', title: '测验 · AsyWL 忆廿' },
    history: { label: '识别历史', title: '识别历史 · AsyWL 忆廿' },
    stats: { label: '学习统计', title: '学习统计 · AsyWL 忆廿' },
    settings: { label: '设置', title: '设置 · AsyWL 忆廿' },
  };

  let currentView = 'ocr';
  let selected = new Set();
  let wordFilter = 'all';
  let wordQuery = '';
  let wordPage = 1;
  let pageSize = 10;
  let historyFilter = 'all';
  let historyQuery = '';
  let historySelected = new Set();
  let ocrResultWords = [];
  let ocrSelected = new Set();
  let ocrBusy = false;
  let selectedRecordId = null;
  let currentDrawerRecord = null;
  let drawerSelected = new Set();
  let wrongTopN = 10;
  let todayLearned = 38;

  const ACCENT_KEY = 'asywl-proto-accent';
  const GOAL_KEY = 'asywl-proto-goal';
  const GOAL_DATE_KEY = 'asywl-proto-goal-date';
  let accent = 'US';
  let dailyGoal = 30;
  let goalLockedDate = '';
  const rowAccents = new Map();
  try {
    if (localStorage.getItem(ACCENT_KEY) === 'UK') accent = 'UK';
    const savedGoal = Number(localStorage.getItem(GOAL_KEY));
    if ([20, 30, 50, 100].includes(savedGoal)) dailyGoal = savedGoal;
    goalLockedDate = localStorage.getItem(GOAL_DATE_KEY) || '';
  } catch (_) {}

  function todayStamp() {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function isGoalLocked() {
    return goalLockedDate === todayStamp();
  }

  function hasTwoPhonetics(word) {
    return !!(word && word.phoneticUS && word.phoneticUK && word.phoneticUS !== word.phoneticUK);
  }

  /* ───────────────────────── 通用 UI ───────────────────────── */

  function toast(message, type = 'success') {
    const icons = { success: 'CircleCheck', info: 'Info', warn: 'AlertCircle' };
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<span class="toast-icon">${icon(icons[type] || 'Info')}</span><span>${esc(message)}</span>`;
    $('#toastStack').appendChild(el);
    setTimeout(() => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 260);
    }, 2800);
  }

  function openModal(title, body, foot, onMount) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = body;
    $('#modalFoot').innerHTML = foot;
    $('#modalLayer').classList.add('open');
    $('#modalLayer').setAttribute('aria-hidden', 'false');
    onMount?.();
  }

  function closeModal() {
    $('#modalLayer').classList.remove('open');
    $('#modalLayer').setAttribute('aria-hidden', 'true');
  }

  function confirmDialog(title, text, onConfirm, confirmText = '确认删除', confirmClass = 'danger') {
    openModal(
      title,
      `<p style="margin:0;line-height:1.7">${text}</p>`,
      `<button class="btn ghost" id="modalCancel">取消</button>
       <button class="btn ${confirmClass}" id="modalOk">${confirmText}</button>`,
      () => {
        $('#modalCancel').onclick = closeModal;
        $('#modalOk').onclick = () => {
          onConfirm();
          closeModal();
        };
      },
    );
  }

  function closeDrawer() {
    $('#drawerLayer').classList.remove('open');
    $('#drawerLayer').setAttribute('aria-hidden', 'true');
  }

  /* ───────────────────────── 发音 / 音标 ───────────────────────── */

  function phoneticOf(word, a = accent) {
    if (!word) return '';
    return (a === 'UK' ? word.phoneticUK || word.phonetic : word.phoneticUS || word.phonetic) || '';
  }

  function speak(text, a = accent) {
    if (!text) return;
    if (!('speechSynthesis' in window)) {
      toast(`朗读「${text}」（原型模拟：当前环境不支持语音合成）`, 'info');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = a === 'UK' ? 'en-GB' : 'en-US';
      utter.rate = 0.86;
      utter.pitch = 1;
      const voices = window.speechSynthesis.getVoices();
      const prefix = a === 'UK' ? 'en-gb' : 'en-us';
      const matched = voices.find((voice) => voice.lang.replace('_', '-').toLowerCase().startsWith(prefix));
      if (matched) utter.voice = matched;
      window.speechSynthesis.speak(utter);
    } catch (_) {
      toast(`朗读「${text}」（原型模拟）`, 'info');
    }
  }

  function setAccent(next, opts = {}) {
    accent = next === 'UK' ? 'UK' : 'US';
    try {
      localStorage.setItem(ACCENT_KEY, accent);
    } catch (_) {}
    document.querySelectorAll('[data-accent-toggle] button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.accent === accent);
    });
    $$('#accentSegment button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.accentValue === accent);
    });
    document.querySelectorAll('[data-phonetic-word]').forEach((el) => {
      if (el.hasAttribute('data-row-phonetic')) return;
      const word = words.find((item) => item.word === el.dataset.phoneticWord);
      if (word) el.textContent = phoneticOf(word);
    });
    rowAccents.clear();
    if ($('#wordTableBody')?.children.length) renderWordTable();
    renderCurrentPhonetics();
    if (!opts.silent) toast(`已切换为${accent === 'UK' ? '英式' : '美式'}发音`, 'info');
  }

  function renderCurrentPhonetics() {
    const reviewWord = reviewState.queue[reviewState.index];
    if (reviewWord) $('#flashPhonetic').textContent = phoneticOf(reviewWord);
    const readWord = readState.queue[readState.index];
    if (readWord) $('#readPhonetic').textContent = phoneticOf(readWord);
    const quizWord = quizState.questions[quizState.index]?.word;
    if (quizWord) $('#quizPhonetic').textContent = phoneticOf(quizWord);
    if (currentDrawerRecord) renderDrawerWords();
  }

  /* ───────────────────────── 视图切换 ───────────────────────── */

  function switchView(name, opts = {}) {
    if (!VIEW_META[name]) return;
    currentView = name;
    $$('.nav-item[data-view]').forEach((item) => {
      item.classList.toggle('active', item.dataset.view === name);
    });
    $$('[data-view-panel]').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.viewPanel === name);
    });
    $('#breadcrumbCurrent').textContent = VIEW_META[name].label;
    document.title = VIEW_META[name].title;
    if (location.hash !== `#${name}`) {
      try {
        history.replaceState(null, '', `#${name}`);
      } catch (_) {
        location.hash = name;
      }
    }
    if (!opts.keepScroll) $('#content').scrollTop = 0;
    closeDrawer();
    closeModal();

    if (name === 'review' && !reviewState.started) startReview(false);
    if (name === 'read' && !readState.queue.length) resetRead(false);
  }

  /* ───────────────────────── 侧边栏 / 主题 ───────────────────────── */

  function setCollapsed(collapsed) {
    document.documentElement.dataset.collapsed = collapsed ? 'true' : 'false';
    try {
      localStorage.setItem('asywl-proto-sidebar', collapsed ? 'collapsed' : 'expanded');
    } catch (_) {}
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('asywl-proto-theme', theme);
    } catch (_) {}
    $$('#themeSegment button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeValue === theme);
    });
  }

  /* ───────────────────────── 单词识别 ───────────────────────── */

  function wordByName(name) {
    return words.find((item) => item.word.toLowerCase() === String(name).toLowerCase());
  }

  function recordStatus(record) {
    if (!record) return 'none';
    const inBook = record.words.filter((name) => !!wordByName(name)).length;
    if (inBook === record.words.length) return 'all';
    return inBook > 0 ? 'partial' : 'none';
  }

  function updateWordCounters() {
    const count = String(words.length);
    $('#navWordCount').textContent = count;
    const kpi = $('#kpiAllWords');
    if (kpi) kpi.textContent = count;
    const ocrBook = $('#ocrBookCount');
    if (ocrBook) ocrBook.textContent = count;
    const learning = $('#kpiLearning');
    if (learning) learning.textContent = String(words.filter((word) => word.status === 'learning' || word.status === 'reviewing').length);
    const mastered = $('#kpiMastered');
    if (mastered) mastered.textContent = String(words.filter((word) => word.status === 'mastered').length);
    updateStatsSummary();
  }

  function updateStatsSummary() {
    const total = words.length;
    const masteredCount = words.filter((word) => word.status === 'mastered').length;
    const learningCount = words.filter((word) => word.status === 'learning' || word.status === 'reviewing').length;
    const newCount = Math.max(0, total - masteredCount - learningCount);
    const percent = total ? Math.round((masteredCount / total) * 100) : 0;
    const statsTotal = $('#statsTotalWords');
    if (statsTotal) statsTotal.textContent = String(total);
    const statsMastered = $('#statsMastered');
    if (statsMastered) statsMastered.textContent = String(masteredCount);
    const statsBar = $('#statsMasteredBar');
    if (statsBar) statsBar.style.width = `${percent}%`;
    const donutPercent = $('#donutPercent');
    if (donutPercent) donutPercent.textContent = `${percent}%`;
    const donutMastered = $('#donutMastered');
    if (donutMastered) donutMastered.textContent = String(masteredCount);
    const donutLearning = $('#donutLearning');
    if (donutLearning) donutLearning.textContent = String(learningCount);
    const donutNew = $('#donutNew');
    if (donutNew) donutNew.textContent = String(newCount);
    const circumference = 2 * Math.PI * 46;
    const m = total ? (masteredCount / total) * circumference : 0;
    const l = total ? (learningCount / total) * circumference : 0;
    const n = Math.max(0, circumference - m - l);
    $('#donutSegMastered')?.setAttribute('stroke-dasharray', `${m.toFixed(1)} ${(circumference - m).toFixed(1)}`);
    $('#donutSegLearning')?.setAttribute('stroke-dasharray', `${l.toFixed(1)} ${(circumference - l).toFixed(1)}`);
    $('#donutSegLearning')?.setAttribute('stroke-dashoffset', `${(-m).toFixed(1)}`);
    $('#donutSegNew')?.setAttribute('stroke-dasharray', `${n.toFixed(1)} ${(circumference - n).toFixed(1)}`);
    $('#donutSegNew')?.setAttribute('stroke-dashoffset', `${(-(m + l)).toFixed(1)}`);
  }

  function renderRecent() {
    $('#recentGrid').innerHTML = history
      .slice(0, 3)
      .map((record) => {
        const status = recordStatus(record);
        return `
        <div class="recent-item ${selectedRecordId === record.id ? 'active' : ''}" data-record="${record.id}">
          <div class="recent-thumb">
            ${icon('FileText')}
            <span class="thumb-count">${record.words.length} 词</span>
            <span class="recent-view-hint">${icon('Eye')}查看单词</span>
          </div>
          <div class="recent-name">${esc(record.file)}</div>
          <div class="recent-meta"><span>${record.date.slice(5)} ${record.time}</span><span>${status === 'all' ? '已入库' : status === 'partial' ? '部分入库' : '仅识别'}</span></div>
        </div>`;
      })
      .join('');
  }

  function buildOcrWords(record) {
    const names = record ? record.words : words.slice(0, 5).map((item) => item.word);
    return names.map((name, index) => {
      const found = wordByName(name);
      const base = found || { word: name, phoneticUS: '', phoneticUK: '', meaning: '暂无释义' };
      return { ...base, confidence: 98 - ((index * 5) % 12) };
    });
  }

  function showOcrRecord(record) {
    selectedRecordId = record.id;
    ocrResultWords = buildOcrWords(record);
    ocrSelected = new Set(ocrResultWords.map((item) => item.word));
    renderRecent();
    renderOcrResults(record.file, record.words.length);
    $('#ocrStatusText').textContent = `来自「${record.file}」，可勾选后入库`;
  }

  function renderOcrResults(fileName) {
    $('#ocrEmpty').classList.add('hidden');
    $('#ocrResults').classList.remove('hidden');
    $('#ocrFoot').classList.remove('hidden');
    $('#ocrSelectBar').classList.remove('hidden');
    const avg = ocrResultWords.length
      ? Math.round(ocrResultWords.reduce((sum, item) => sum + item.confidence, 0) / ocrResultWords.length)
      : 0;
    $('#ocrResults').innerHTML = ocrResultWords
      .map(
        (word) => `
        <label class="result-item ${ocrSelected.has(word.word) ? 'selected' : ''}" data-word="${esc(word.word)}">
          <input type="checkbox" class="result-check" ${ocrSelected.has(word.word) ? 'checked' : ''} />
          <div class="result-main">
            <div class="result-word">${esc(word.word)}</div>
            <div class="result-phonetic" data-phonetic-word="${esc(word.word)}">${esc(phoneticOf(word))}</div>
            <div class="result-meaning">${esc(word.meaning)}</div>
          </div>
          <div class="result-conf" style="--p:${word.confidence}"><span>${word.confidence}%</span></div>
          <button class="result-add ${wordByName(word.word) ? 'added' : ''}" data-add-word="${esc(word.word)}" title="${wordByName(word.word) ? '已在生词本' : '加入生词本'}">${icon(wordByName(word.word) ? 'Check' : 'Plus')}</button>
        </label>`,
      )
      .join('');
    $('#ocrCount').textContent = `${ocrResultWords.length} 个单词`;
    $('#ocrResultTotal').textContent = String(ocrResultWords.length);
    $('#ocrFileMeta').textContent = fileName || 'clipboard.png';
    $('#addSelectedBtn').querySelector('span') && ($('#addSelectedBtn').querySelector('span').textContent = String(ocrSelected.size));
    $('.confidence').innerHTML = `${icon('CircleCheck')}平均置信度 ${avg}%`;
    updateOcrSelectionUI();
  }

  function updateOcrSelectionUI() {
    $$('#ocrResults .result-item').forEach((item) => {
      const checked = ocrSelected.has(item.dataset.word);
      const cb = item.querySelector('.result-check');
      if (cb) cb.checked = checked;
      item.classList.toggle('selected', checked);
    });
    const count = ocrSelected.size;
    $('#ocrSelectedCount').textContent = String(count);
    $('#addSelectedCount').textContent = String(count);
    $('#addSelectedBtn').disabled = count === 0;
    $('#ocrCheckAll').checked = ocrResultWords.length > 0 && count === ocrResultWords.length;
  }

  const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'bmp', 'webp'];
  const DOCUMENT_EXTS = ['pdf', 'docx', 'xlsx', 'xls', 'csv', 'txt', 'md'];
  const IMAGE_LIMIT = 3 * 1024 * 1024;
  const DOCUMENT_LIMIT = 30 * 1024 * 1024;

  function fileExt(name) {
    return String(name).toLowerCase().match(/\.[^.]+$/)?.[0]?.slice(1) || '';
  }

  function validateUploadFile(file) {
    const ext = fileExt(file.name);
    if (IMAGE_EXTS.includes(ext)) {
      if (file.size > IMAGE_LIMIT) {
        return { ok: false, message: `图片「${file.name}」超过 3MB，请压缩后再试` };
      }
      return { ok: true, kind: 'image' };
    }
    if (DOCUMENT_EXTS.includes(ext)) {
      if (file.size > DOCUMENT_LIMIT) {
        return { ok: false, message: `文档「${file.name}」超过 30MB，请拆分后再上传` };
      }
      return { ok: true, kind: 'document' };
    }
    return { ok: false, message: `不支持的文件类型：${file.name}，请上传图片或 Word / Excel / PDF / TXT 文档` };
  }

  function simulateOcr(fileName, kind = 'image') {
    if (ocrBusy) return;
    ocrBusy = true;
    selectedRecordId = null;
    const dropzone = $('#dropzone');
    dropzone.classList.add('scanning');
    const line = document.createElement('div');
    line.className = 'scan-line';
    dropzone.appendChild(line);
    const isDocument = kind === 'document';
    $('#ocrStatusText').textContent = isDocument ? '正在提取文档文本…' : '正在识别图片…';
    setTimeout(() => {
      dropzone.classList.remove('scanning');
      line.remove();
      ocrBusy = false;
      const pool = isDocument ? shuffle(words).slice(0, 8) : words.slice(0, 5);
      ocrResultWords = pool.map((word, index) => ({
        ...word,
        confidence: 98 - ((index * 4) % 10),
      }));
      ocrSelected = new Set(ocrResultWords.map((item) => item.word));
      renderRecent();
      renderOcrResults(fileName);
      $('#ocrStatusText').textContent = isDocument
        ? '文档提取完成，可勾选后加入生词本'
        : '识别完成，可勾选后加入生词本';
      toast(`${isDocument ? '文档提取' : '识别'}完成，共提取 ${ocrResultWords.length} 个单词`);
    }, 1500);
  }

  function addWordsToBook(list) {
    let added = 0;
    let existed = 0;
    list.forEach((item) => {
      const name = typeof item === 'string' ? item : item.word;
      if (!name) return;
      if (wordByName(name)) {
        existed += 1;
        return;
      }
      const source = typeof item === 'string' ? wordByName(name) || { word: name, phoneticUS: '', phoneticUK: '', meaning: '待补充释义' } : item;
      words.unshift({
        ...source,
        id: `w${Date.now()}-${added}`,
        status: 'new',
        mastery: 0,
        due: '今天',
        example: source.example || '',
        exampleCn: source.exampleCn || '',
      });
      added += 1;
    });
    updateWordCounters();
    renderWordTable();
    return { added, existed };
  }

  function handleAddWords(list, label) {
    const { added, existed } = addWordsToBook(list);
    if (added === 0) {
      toast(existed ? '这些单词已经在生词本里了' : '没有可加入的单词', 'info');
    } else if (existed) {
      toast(`${label}：新增 ${added} 个，跳过 ${existed} 个已存在的单词`);
    } else {
      toast(`${label}：已加入 ${added} 个单词`);
    }
    if (currentDrawerRecord) {
      renderDrawerWords();
      renderHistory();
    }
    if (ocrResultWords.length) renderOcrResults($('#ocrFileMeta').textContent);
  }

  function pasteFromClipboard() {
    navigator.clipboard
      .read()
      .then((items) => {
        if (items.some((item) => item.types.some((type) => type.startsWith('image/')))) {
          simulateOcr('clipboard.png');
        } else {
          toast('剪贴板里没有图片', 'warn');
        }
      })
      .catch(() => simulateOcr('clipboard.png'));
  }

  /* ───────────────────────── 生词本 ───────────────────────── */

  function filteredWords() {
    return words.filter((word) => {
      const matchStatus = wordFilter === 'all' || word.status === wordFilter;
      const query = wordQuery.trim().toLowerCase();
      const matchQuery =
        !query || word.word.toLowerCase().includes(query) || word.meaning.toLowerCase().includes(query);
      return matchStatus && matchQuery;
    });
  }

  function pageCount(list = filteredWords()) {
    return Math.max(1, Math.ceil(list.length / pageSize));
  }

  function pagedWords() {
    const list = filteredWords();
    const totalPages = pageCount(list);
    wordPage = clamp(wordPage, 1, totalPages);
    const start = (wordPage - 1) * pageSize;
    return { list, pageList: list.slice(start, start + pageSize), totalPages };
  }

  function renderWordTable() {
    const { list, pageList, totalPages } = pagedWords();
    const visibleIds = pageList.map((word) => word.id);
    $('#wordTableBody').innerHTML = pageList
      .map((word) => {
        const status = STATUS[word.status] || STATUS.new;
        const rowAccent = rowAccents.get(word.id) || accent;
        const twoPhonetics = hasTwoPhonetics(word);
        return `
        <tr data-id="${word.id}">
          <td class="check-col"><input type="checkbox" class="row-check" data-id="${word.id}" ${selected.has(word.id) ? 'checked' : ''} /></td>
          <td>
            <div class="word-cell">
              <strong>${esc(word.word)}</strong>
              <div class="phonetic-row tight">
                <span class="phonetic-text" data-phonetic-word="${esc(word.word)}" data-row-phonetic="${word.id}">${esc(phoneticOf(word, rowAccent))}</span>
                ${twoPhonetics ? `<div class="accent-toggle">
                  <button data-row-accent="US" class="${rowAccent === 'US' ? 'active' : ''}">US</button>
                  <button data-row-accent="UK" class="${rowAccent === 'UK' ? 'active' : ''}">UK</button>
                </div>` : ''}
                <button class="sound-btn sm" data-speak-word="${esc(word.word)}" data-speak-accent="${rowAccent}" title="朗读">${icon('Volume2')}</button>
              </div>
            </div>
          </td>
          <td class="meaning-cell">${esc(word.meaning)}</td>
          <td><span class="status-pill ${status.cls}">${status.label}</span></td>
          <td>
            <div class="mastery-cell">
              <div class="mastery-bar"><span style="width:${word.mastery}%"></span></div>
              <em>${word.mastery}%</em>
            </div>
          </td>
          <td class="due-cell ${word.overdue ? 'overdue' : ''}">${esc(word.due)}</td>
          <td class="action-col">
            <div class="row-actions">
              <button class="icon-btn" data-edit="${word.id}" title="编辑">${icon('Pencil')}</button>
              <button class="icon-btn" data-delete="${word.id}" title="删除">${icon('Trash2')}</button>
            </div>
          </td>
        </tr>`;
      })
      .join('');
    if (!pageList.length) {
      $('#wordTableBody').innerHTML = `<tr><td colspan="7" style="padding:44px 20px;text-align:center;color:var(--muted);font-size:12.5px">没有匹配的单词</td></tr>`;
    }
    $('#checkAll').checked = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
    $('#wordTotal').textContent = String(list.length);
    renderPagination(totalPages);
    updateSelectionUI();
  }

  function paginationItems(total, current) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const items = new Set([1, total, current, current - 1, current + 1].filter((n) => n >= 1 && n <= total));
    const sorted = [...items].sort((a, b) => a - b);
    const result = [];
    sorted.forEach((n, index) => {
      if (index > 0 && n - sorted[index - 1] > 1) result.push('…');
      result.push(n);
    });
    return result;
  }

  function renderPagination(totalPages) {
    $('#pageNumbers').innerHTML = paginationItems(totalPages, wordPage)
      .map((item) =>
        item === '…'
          ? `<span class="page-dots">…</span>`
          : `<button class="page-btn ${item === wordPage ? 'active' : ''}" data-page="${item}">${item}</button>`,
      )
      .join('');
    $('#pagePrev').disabled = wordPage <= 1;
    $('#pageNext').disabled = wordPage >= totalPages;
  }

  function setWordPage(page) {
    wordPage = clamp(Number(page) || 1, 1, pageCount());
    renderWordTable();
    const wrap = $('#wordTableWrap');
    if (wrap) wrap.scrollTop = 0;
  }

  function openPageJump() {
    const total = pageCount();
    openModal(
      '跳转到页面',
      `<p class="page-jump-hint">共 ${total} 页，当前第 ${wordPage} 页。选择要查看的页面：</p>
       <div class="page-jump-grid">${Array.from({ length: total }, (_, i) => i + 1)
         .map((p) => `<button class="${p === wordPage ? 'active' : ''}" data-jump-page="${p}">${p}</button>`)
         .join('')}</div>`,
      `<button class="btn ghost" id="modalCancel">取消</button>`,
      () => {
        $('#modalCancel').onclick = closeModal;
        $('#modalBody').addEventListener('click', (event) => {
          const btn = event.target.closest('[data-jump-page]');
          if (!btn) return;
          setWordPage(Number(btn.dataset.jumpPage));
          closeModal();
          toast(`已跳转到第 ${wordPage} 页`, 'info');
        });
      },
    );
  }

  function updateSelectionUI() {
    const count = selected.size;
    $('#selectionInfo').textContent = count > 0 ? `已选择 ${count} 项` : '已选择 0 项';
    $('#bulkCount').textContent = String(count);
    $('#bulkBar').classList.toggle('show', count > 0);
  }

  function openAddWord() {
    openModal(
      '添加单词',
      `<div class="field"><label>单词</label><input id="newWordInput" placeholder="例如：serendipity" autocomplete="off" /></div>
       <div class="field"><label>美式音标</label><input id="newPhoneticUs" placeholder="例如：/ˌserənˈdɪpəti/" autocomplete="off" /></div>
       <div class="field"><label>英式音标</label><input id="newPhoneticUk" placeholder="留空则与美式相同" autocomplete="off" /></div>
       <div class="field"><label>释义</label><textarea id="newMeaningInput" placeholder="例如：n. 意外发现美好事物的运气"></textarea></div>`,
      `<button class="btn ghost" id="modalCancel">取消</button><button class="btn primary" id="modalOk">添加</button>`,
      () => {
        $('#modalCancel').onclick = closeModal;
        $('#newWordInput').focus();
        $('#modalOk').onclick = () => {
          const word = $('#newWordInput').value.trim();
          const phoneticUS = $('#newPhoneticUs').value.trim();
          const phoneticUK = $('#newPhoneticUk').value.trim();
          const meaning = $('#newMeaningInput').value.trim();
          if (!word) {
            toast('请填写单词', 'warn');
            return;
          }
          if (wordByName(word)) {
            toast('这个单词已经在生词本里了', 'warn');
            return;
          }
          words.unshift({
            id: `w${Date.now()}`,
            word,
            phoneticUS: phoneticUS || '/—/',
            phoneticUK: phoneticUK || phoneticUS || '/—/',
            meaning: meaning || '待补充释义',
            status: 'new',
            mastery: 0,
            due: '今天',
            example: '',
            exampleCn: '',
          });
          updateWordCounters();
          wordPage = 1;
          renderWordTable();
          closeModal();
          toast(`已添加：${word}`);
        };
      },
    );
  }

  function openEditWord(id) {
    const word = words.find((w) => w.id === id);
    if (!word) return;
    openModal(
      '编辑单词',
      `<div class="field"><label>单词</label><input id="editWordInput" value="${esc(word.word)}" /></div>
       <div class="field"><label>美式音标</label><input id="editPhoneticUs" value="${esc(word.phoneticUS || '')}" /></div>
       <div class="field"><label>英式音标</label><input id="editPhoneticUk" value="${esc(word.phoneticUK || '')}" /></div>
       <div class="field"><label>释义</label><textarea id="editMeaningInput">${esc(word.meaning)}</textarea></div>`,
      `<button class="btn ghost" id="modalCancel">取消</button><button class="btn primary" id="modalOk">保存</button>`,
      () => {
        $('#modalCancel').onclick = closeModal;
        $('#modalOk').onclick = () => {
          word.word = $('#editWordInput').value.trim() || word.word;
          word.phoneticUS = $('#editPhoneticUs').value.trim() || word.phoneticUS;
          word.phoneticUK = $('#editPhoneticUk').value.trim() || word.phoneticUS;
          word.meaning = $('#editMeaningInput').value.trim() || word.meaning;
          renderWordTable();
          closeModal();
          toast('已保存修改');
        };
      },
    );
  }

  function deleteWords(ids) {
    words = words.filter((word) => !ids.includes(word.id));
    ids.forEach((id) => selected.delete(id));
    updateWordCounters();
    renderWordTable();
    renderWrongWords();
    toast(`已删除 ${ids.length} 个单词`);
  }

  /* ───────────────────────── 复习 ───────────────────────── */

  const reviewState = { queue: [], index: 0, done: 0, correct: 0, streak: 0, maxStreak: 0, started: false, complete: false };

  function startReview(animate = true) {
    reviewState.queue = shuffle(words).slice(0, 8);
    reviewState.index = 0;
    reviewState.done = 0;
    reviewState.correct = 0;
    reviewState.streak = 0;
    reviewState.maxStreak = 0;
    reviewState.started = true;
    reviewState.complete = false;
    $('#reviewComplete').classList.add('hidden');
    $('.review-layout').classList.remove('hidden');
    $('#flashcard').classList.remove('flipped');
    renderReview();
    if (animate) toast('已重新排序，开始新一轮复习');
  }

  function renderReview() {
    const total = reviewState.queue.length;
    const current = reviewState.queue[reviewState.index];
    $('#reviewDone').textContent = String(reviewState.done);
    $('#reviewTotal').textContent = String(total);
    $('#reviewProgressBar').style.width = `${total ? (reviewState.done / total) * 100 : 0}%`;
    $('#sessionDone').textContent = String(reviewState.done);
    $('#sessionAcc').textContent = reviewState.done ? `${Math.round((reviewState.correct / reviewState.done) * 100)}%` : '—';
    $('#sessionStreak').textContent = String(reviewState.streak);
    $('#queueCount').textContent = `${total} 个`;

    if (current) {
      $('#flashTag').textContent = `核心词汇 · 第 ${Math.min(reviewState.index + 1, total)} 组`;
      $('#flashWord').textContent = current.word;
      $('#flashPhonetic').textContent = phoneticOf(current);
      $('#flashPhoneticRow .accent-toggle').classList.toggle('hidden', !hasTwoPhonetics(current));
      $('#flashWordBack').textContent = current.word;
      $('#flashMeaning').textContent = current.meaning;
      $('#flashExample').innerHTML = current.example
        ? `${current.example}<span>${esc(current.exampleCn)}</span>`
        : '这个词还没有例句。<span>可以在编辑单词时补充。</span>';
      const soundBtn = $('#flashPhoneticRow .sound-btn');
      soundBtn.dataset.speakWord = current.word;
      $('#flashcard').classList.remove('flipped');
    }

    $('#queueList').innerHTML = reviewState.queue
      .map((word, index) => {
        const state = index < reviewState.index ? 'done' : index === reviewState.index ? 'current' : '';
        return `<div class="queue-item ${state}">
          <span class="q-index">${index < reviewState.index ? '✓' : index + 1}</span>
          <span class="q-word">${esc(word.word)}</span>
          <span class="q-due">${index < reviewState.index ? '已完成' : word.due}</span>
        </div>`;
      })
      .join('');
  }

  function rateReview(rating) {
    if (!reviewState.started || reviewState.complete) return;
    const isCorrect = rating === 'good' || rating === 'easy';
    reviewState.done += 1;
    if (isCorrect) {
      reviewState.correct += 1;
      reviewState.streak += 1;
      reviewState.maxStreak = Math.max(reviewState.maxStreak, reviewState.streak);
    } else {
      reviewState.streak = 0;
    }
    reviewState.index += 1;
    if (reviewState.index >= reviewState.queue.length) {
      reviewState.complete = true;
      $('#reviewComplete').classList.remove('hidden');
      $('.review-layout').classList.add('hidden');
      $('#completeCount').textContent = String(reviewState.done);
      $('#completeAcc').textContent = `${Math.round((reviewState.correct / reviewState.done) * 100)}%`;
      toast('本轮复习完成');
      return;
    }
    renderReview();
  }

  /* ───────────────────────── 跟读 ───────────────────────── */

  const readState = {
    queue: [],
    index: 0,
    results: {},
    heardTexts: {},
    recording: false,
    timer: null,
    lastAudioUrl: null,
    mediaRecorder: null,
    mediaStream: null,
    audioChunks: [],
    recognition: null,
    audioError: '',
  };

  function resetRead(animate = true) {
    readState.queue = shuffle(words).slice(0, 12);
    readState.index = 0;
    readState.results = {};
    readState.heardTexts = {};
    readState.recording = false;
    readState.audioError = '';
    clearTimeout(readState.timer);
    stopAudioRecording();
    if (readState.lastAudioUrl) {
      URL.revokeObjectURL(readState.lastAudioUrl);
      readState.lastAudioUrl = null;
    }
    renderRead();
    if (animate) toast('已换一组跟读单词');
  }

  function scoreWord(word) {
    const base = 58 + Math.round(Math.random() * 40);
    const lengthPenalty = Math.max(0, word.length - 8) * 1.2;
    const jitter = Math.round(Math.random() * 8 - 4);
    return clamp(Math.round(base - lengthPenalty + jitter), 32, 100);
  }

  function levenshtein(a, b) {
    const rows = a.length + 1;
    const cols = b.length + 1;
    const dp = Array.from({ length: rows }, () => new Array(cols).fill(0));
    for (let i = 0; i < rows; i += 1) dp[i][0] = i;
    for (let j = 0; j < cols; j += 1) dp[0][j] = j;
    for (let i = 1; i < rows; i += 1) {
      for (let j = 1; j < cols; j += 1) {
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
      }
    }
    return dp[rows - 1][cols - 1];
  }

  function scoreFromRecognition(target, alternatives) {
    if (!alternatives || !alternatives.length) return null;
    const targetLower = target.toLowerCase();
    let best = null;
    alternatives.forEach((raw) => {
      const text = String(raw || '')
        .toLowerCase()
        .replace(/[^a-z\s'-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) return;
      let score;
      const compact = text.replace(/\s+/g, '');
      if (text === targetLower) score = 100;
      else if (text.split(' ').includes(targetLower)) score = 98;
      else {
        const distance = levenshtein(compact, targetLower);
        const maxLen = Math.max(compact.length, targetLower.length, 1);
        score = Math.round(clamp((1 - distance / maxLen) * 100, 0, 100));
      }
      best = best == null ? score : Math.max(best, score);
    });
    return best;
  }

  function startAudioRecording() {
    stopAudioRecording();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      readState.audioError = window.isSecureContext
        ? '当前浏览器不支持录音，回放不可用'
        : '当前打开方式无法录音，请通过本地服务（http://127.0.0.1:4173）打开';
      renderRead();
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      readState.audioError = '当前浏览器不支持录音，回放不可用';
      renderRead();
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        if (!readState.recording) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        readState.mediaStream = stream;
        readState.audioChunks = [];
        const recorder = new MediaRecorder(stream);
        readState.mediaRecorder = recorder;
        recorder.ondataavailable = (event) => {
          if (event.data.size) readState.audioChunks.push(event.data);
        };
        recorder.start();
      })
      .catch((error) => {
        readState.audioError =
          error?.name === 'NotAllowedError'
            ? '麦克风权限被拒绝，请在浏览器地址栏允许麦克风后重试'
            : '无法访问麦克风，录音回放不可用';
        renderRead();
      });
  }

  function stopAudioRecording() {
    const recorder = readState.mediaRecorder;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        if (readState.audioChunks.length) {
          if (readState.lastAudioUrl) URL.revokeObjectURL(readState.lastAudioUrl);
          readState.lastAudioUrl = URL.createObjectURL(
            new Blob(readState.audioChunks, { type: readState.audioChunks[0]?.type || 'audio/webm' }),
          );
          const button = $('#readPlaybackBtn');
          if (button) button.disabled = false;
        }
        readState.audioChunks = [];
      };
      try {
        recorder.stop();
      } catch (_) {}
    }
    if (readState.mediaStream) {
      readState.mediaStream.getTracks().forEach((track) => track.stop());
      readState.mediaStream = null;
    }
    readState.mediaRecorder = null;
  }

  function startSpeechRecognition(onDone) {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setTimeout(() => onDone(null), 1100);
      return;
    }
    let settled = false;
    let recognition = null;
    const finish = (alternatives) => {
      if (settled) return;
      settled = true;
      onDone(alternatives);
      try {
        recognition?.abort();
      } catch (_) {}
    };
    try {
      recognition = new Recognition();
      recognition.lang = accent === 'UK' ? 'en-GB' : 'en-US';
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.maxAlternatives = 3;
      recognition.onresult = (event) => {
        const alternatives = [];
        try {
          for (let i = 0; i < event.results[0].length; i += 1) {
            alternatives.push(event.results[0][i].transcript);
          }
        } catch (_) {}
        finish(alternatives);
      };
      recognition.onerror = () => finish(null);
      recognition.onend = () => finish(null);
      recognition.start();
      readState.recognition = recognition;
    } catch (_) {
      finish(null);
    }
  }

  function readGroupOf(score) {
    if (score == null) return 'untested';
    if (score >= 90) return 'excellent';
    if (score >= 75) return 'good';
    return 'low';
  }

  function renderRead() {
    const total = readState.queue.length;
    if (!total) return;
    if (readState.index >= total) readState.index = total - 1;
    const current = readState.queue[readState.index];
    const score = readState.results[current.word];
    const tested = Object.keys(readState.results).length;

    $('#readIndex').textContent = String(readState.index + 1);
    $('#readTotal').textContent = String(total);
    $('#readTested').textContent = String(tested);
    $('#readProgressBar').style.width = `${(tested / total) * 100}%`;
    $('#readWord').textContent = current.word;
    $('#readPhonetic').textContent = phoneticOf(current);
    $('#readPhoneticRow .accent-toggle').classList.toggle('hidden', !hasTwoPhonetics(current));
    $('#readMeaning').textContent = current.meaning;
    $('#readPhoneticRow .sound-btn').dataset.speakWord = current.word;

    const ring = $('#readMeterRing');
    ring.className = 'read-meter-ring';
    if (score == null) {
      ring.style.setProperty('--p', '0');
      ring.querySelector('span').textContent = '—';
      $('#readVerdict').textContent = '等待跟读';
      $('#readHint').textContent = '点击下方按钮，朗读上面的单词。';
    } else {
      ring.style.setProperty('--p', String(score));
      ring.classList.add(score >= 90 ? 'good' : score >= 75 ? 'mid' : 'low');
      ring.querySelector('span').textContent = `${score}`;
      $('#readVerdict').textContent =
        score >= 90 ? `发音非常标准 · ${score}%` : score >= 75 ? `整体不错 · ${score}%` : `再试一次会更好 · ${score}%`;
      $('#readHint').textContent =
        score >= 90 ? '重音和元音都很清晰，可以继续下一个词。' : score >= 75 ? '个别音节还不够清晰，可以再读一次。' : '放慢速度，注意重音位置后再读一遍。';
    }

    $('#readStartBtn').disabled = readState.recording;
    $('#readStartBtn').classList.toggle('recording', readState.recording);
    $('#readStartBtn').innerHTML = readState.recording
      ? `${icon('Mic')}正在听…`
      : `${icon('Mic')}${score == null ? '开始跟读' : '再读一次'}`;
    $('#readRetryBtn').disabled = readState.recording;
    $('#readPlaybackBtn').disabled = readState.recording || !readState.lastAudioUrl;
    $('#readPlaybackBtn').title = readState.audioError || '回放最近一次跟读录音';
    if (readState.audioError) {
      $('#readHint').textContent += `（${readState.audioError}）`;
    }
    $('#readHeard').textContent = readState.heardTexts[current.word] || '';

    const groups = [
      { key: 'excellent', title: '优秀 · 90–100%' },
      { key: 'good', title: '良好 · 75–89%' },
      { key: 'low', title: '待提高 · 1–74%' },
      { key: 'untested', title: '尚未跟读' },
    ];
    const buckets = { excellent: [], good: [], low: [], untested: [] };
    readState.queue.forEach((word) => {
      const itemScore = readState.results[word.word];
      buckets[readGroupOf(itemScore)].push({ word, score: itemScore });
    });
    $('#readGroupCount').textContent = `${tested} / ${total}`;
    $('#readGroups').innerHTML = groups
      .map((group) => {
        const items = buckets[group.key];
        if (!items.length) return '';
        const head = `<div class="read-group-head"><span>${group.title}</span><span class="rg-count">${items.length}</span></div>`;
        const list = items
          .map(({ word, score: itemScore }) => `
            <div class="read-item" data-read-word="${esc(word.word)}">
              <div class="ri-main">
                <div class="ri-word">${esc(word.word)}</div>
                <div class="ri-sub">${esc(phoneticOf(word))}</div>
              </div>
              <div class="ri-bar"><span style="width:${itemScore || 0}%"></span></div>
              <span class="ri-score">${itemScore == null ? '—' : `${itemScore}%`}</span>
              <button class="ri-play" data-speak-word="${esc(word.word)}" title="朗读">${icon('Volume2')}</button>
              <button class="ri-retry" data-read-retry="${esc(word.word)}" title="重新跟读">${icon('RotateCcw')}</button>
            </div>`)
          .join('');
        return `<div class="read-group ${group.key}">${head}${list}</div>`;
      })
      .join('') || `<div class="read-empty">还没有跟读记录</div>`;
  }

  function startReading() {
    if (readState.recording) return;
    const current = readState.queue[readState.index];
    if (!current) return;
    stopAudioRecording();
    readState.audioError = '';
    readState.recording = true;
    renderRead();
    $('#readVerdict').textContent = '正在识别你的发音…';
    $('#readHint').textContent = '请清晰、完整地读出这个单词。';
    $('#readHeard').textContent = '';
    $('#readPlaybackBtn').disabled = true;
    clearTimeout(readState.timer);

    let settled = false;
    const finish = (alternatives) => {
      if (settled) return;
      settled = true;
      clearTimeout(readState.timer);
      stopAudioRecording();
      const recognized = scoreFromRecognition(current.word, alternatives);
      const score = recognized == null ? scoreWord(current.word) : recognized;
      const heard = (alternatives || []).map((text) => String(text || '').trim()).filter(Boolean);
      readState.results[current.word] = score;
      readState.heardTexts[current.word] = heard.length
        ? `识别到：「${heard[0]}」`
        : '未识别到清晰语音，已使用模拟分数';
      readState.recording = false;
      readState.recognition = null;
      renderRead();
      toast(`跟读完成：${current.word} · ${score}%`, score >= 75 ? 'success' : 'warn');
    };

    startAudioRecording();
    startSpeechRecognition(finish);
    readState.timer = setTimeout(() => finish(null), 5000);
  }

  function readPrev() {
    if (!readState.queue.length) return;
    readState.index = (readState.index - 1 + readState.queue.length) % readState.queue.length;
    renderRead();
  }

  function playReadRecording() {
    if (!readState.lastAudioUrl) {
      toast('还没有可播放的跟读录音', 'info');
      return;
    }
    try {
      const audio = new Audio(readState.lastAudioUrl);
      audio.play().catch(() => toast('播放录音失败，请检查系统音频设备', 'warn'));
    } catch (_) {
      toast('播放录音失败', 'warn');
    }
  }

  function retryRead(name) {
    const index = readState.queue.findIndex((item) => item.word === name);
    if (index < 0) return;
    readState.index = index;
    delete readState.results[name];
    renderRead();
    $('#content').scrollTop = 0;
  }

  function readNext() {
    readState.index = (readState.index + 1) % readState.queue.length;
    renderRead();
  }

  /* ───────────────────────── 测验 ───────────────────────── */

  const quizState = {
    size: 10,
    mode: 'choice',
    questions: [],
    index: 0,
    started: false,
    complete: false,
    autoNext: true,
    timer: null,
  };

  function makeOptions(word, mode) {
    const others = shuffle(words.filter((item) => item.word !== word.word)).slice(0, 3);
    const texts = [mode === 'meaning' ? word.meaning : word.word, ...others.map((item) => (mode === 'meaning' ? item.meaning : item.word))];
    const unique = [...new Set(texts)];
    while (unique.length < 4) {
      unique.push(mode === 'meaning' ? `干扰释义 ${unique.length}` : `distractor${unique.length}`);
    }
    return shuffle(unique.slice(0, 4)).map((text) => ({
      text,
      sub: mode === 'word' ? phoneticOf(words.find((item) => item.word === text)) : '',
      correct: text === (mode === 'meaning' ? word.meaning : word.word),
    }));
  }

  function maskWord(word) {
    const chars = [...word];
    const length = chars.length;
    let count = 1;
    if (length >= 5) count = 2;
    if (length >= 7) count = 3;
    if (length >= 9) count = 4;
    if (length >= 12) count = 5;
    count = Math.min(count, Math.max(1, length - 1));
    const positions = shuffle(Array.from({ length: Math.max(0, length - 1) }, (_, index) => index + 1));
    const blanks = new Set(positions.slice(0, count));
    return chars.map((ch, index) => ({ ch, hidden: blanks.has(index) }));
  }

  function buildQuestions(size, mode = 'choice') {
    const pool = shuffle(words);
    const list = [];
    for (let i = 0; i < size; i += 1) {
      const word = pool[i % pool.length];
      if (mode === 'spell') {
        list.push({
          id: `q${i}`,
          type: 'spell',
          word,
          prompt: word.meaning,
          mask: maskWord(word.word),
          answer: word.word,
          answered: false,
          correct: false,
          user: '',
        });
        continue;
      }
      const typeCycle = i % 2;
      if (typeCycle === 0) {
        list.push({
          id: `q${i}`,
          type: 'meaning',
          word,
          prompt: word.word,
          options: makeOptions(word, 'meaning'),
          answer: word.meaning,
          answered: false,
          correct: false,
          user: null,
        });
      } else {
        list.push({
          id: `q${i}`,
          type: 'word',
          word,
          prompt: word.meaning,
          options: makeOptions(word, 'word'),
          answer: word.word,
          answered: false,
          correct: false,
          user: null,
        });
      }
    }
    return list;
  }

  function updateQuizSizeButtons() {
    const locked = quizState.started && !quizState.complete;
    $$('#quizSizeSeg button').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.size) === quizState.size);
      btn.disabled = locked;
      btn.classList.toggle('quiz-size-locked', locked);
    });
    $$('#quizModeSeg button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === quizState.mode);
      btn.disabled = locked;
    });
    $('#setupSizeLabel').textContent = String(quizState.size);
    $('#setupModeLabel').textContent = quizState.mode === 'spell' ? '挖空题' : '选择题';
    $('#quizAutoNext').checked = quizState.autoNext;
  }

  function resetQuizSetup() {
    clearTimeout(quizState.timer);
    quizState.questions = [];
    quizState.index = 0;
    quizState.started = false;
    quizState.complete = false;
    $('#quizSetup').classList.remove('hidden');
    $('#quizBody').classList.add('hidden');
    $('#quizResult').classList.add('hidden');
    $('.quiz-layout').classList.remove('hidden');
    $('#quizBadge').textContent = '进行中';
    updateQuizSizeButtons();
    renderQuizDots();
    $('#quizIndex').textContent = '—';
    $('#quizTotal').textContent = String(quizState.size);
    $('#quizDotsCount').textContent = `${quizState.size} 题`;
  }

  function startQuiz() {
    quizState.questions = buildQuestions(quizState.size, quizState.mode);
    quizState.index = 0;
    quizState.started = true;
    quizState.complete = false;
    clearTimeout(quizState.timer);
    $('#quizSetup').classList.add('hidden');
    $('#quizBody').classList.remove('hidden');
    $('#quizResult').classList.add('hidden');
    $('.quiz-layout').classList.remove('hidden');
    $('#quizBadge').textContent = '进行中';
    updateQuizSizeButtons();
    renderQuiz();
    toast(`测验已开始：${quizState.size} 题`);
  }

  function quizAnsweredCount() {
    return quizState.questions.filter((q) => q.answered).length;
  }

  function quizCorrectCount() {
    return quizState.questions.filter((q) => q.answered && q.correct).length;
  }

  function renderQuizDots() {
    $('#quizDots').innerHTML = quizState.questions
      .length
      ? quizState.questions
          .map((q, index) => {
            let cls = '';
            if (q.answered) cls = q.correct ? 'correct' : 'wrong answered';
            else if (quizState.started) cls = 'skipped';
            if (index === quizState.index && quizState.started) cls += ' current';
            return `<div class="quiz-dot ${cls}" data-quiz-jump="${index}" title="第 ${index + 1} 题">${index + 1}</div>`;
          })
          .join('')
      : Array.from({ length: quizState.size }, (_, index) => `<div class="quiz-dot">${index + 1}</div>`).join('');
    $('#quizDotsCount').textContent = `${quizState.questions.length || quizState.size} 题`;
  }

  function renderQuiz() {
    if (!quizState.started) return;
    const total = quizState.questions.length;
    const q = quizState.questions[quizState.index];
    if (!q) return;
    const answeredCount = quizAnsweredCount();
    const correctCount = quizCorrectCount();

    $('#quizIndex').textContent = String(quizState.index + 1);
    $('#quizTotal').textContent = String(total);
    $('#quizScoreTop').textContent = `已答 ${answeredCount} 题 · 答对 ${correctCount} 题`;
    $('#quizProgressBar').style.width = `${(answeredCount / total) * 100}%`;
    $('#quizCorrect').textContent = String(correctCount);
    $('#quizWrong').textContent = String(quizState.questions.filter((item) => item.answered && !item.correct).length);
    $('#quizStreak').textContent = String(
      (() => {
        let best = 0;
        let run = 0;
        quizState.questions.forEach((item) => {
          if (item.answered && item.correct) {
            run += 1;
            best = Math.max(best, run);
          } else if (item.answered) {
            run = 0;
          }
        });
        return best;
      })(),
    );

    const isChoice = q.type !== 'spell';
    const tagMap = {
      meaning: { icon: 'Target', text: '根据单词选择正确的中文释义' },
      word: { icon: 'BookOpen', text: '根据中文释义选择正确的单词' },
      spell: { icon: 'Keyboard', text: '补全单词中缺失的字母' },
    };
    $('#quizTypeTag').innerHTML = `${icon(tagMap[q.type].icon)}${tagMap[q.type].text}`;
    $('#quizPrompt').textContent = q.prompt;
    $('#quizPrompt').classList.toggle('cn', q.type !== 'meaning');
    $('#quizPhonetic').textContent = phoneticOf(q.word);
    $('#quizPhoneticRow').classList.toggle('hidden', q.type === 'word');
    $('#quizPhoneticRow .accent-toggle').classList.toggle('hidden', !hasTwoPhonetics(q.word));
    $('#quizPhoneticRow .sound-btn').dataset.speakWord = q.word.word;

    $('#quizOptions').classList.toggle('hidden', !isChoice);
    $('#quizOptions').classList.toggle('single', q.type === 'word');
    $('#spellBox').classList.toggle('hidden', isChoice);
    $('#quizFeedback').classList.add('hidden');

    if (isChoice) {
      $('#quizOptions').innerHTML = q.options
        .map((option, index) => {
          let cls = '';
          if (q.answered) {
            if (option.correct) cls = 'correct';
            else if (q.user === index) cls = 'wrong';
            else cls = 'dimmed';
          }
          return `<button class="quiz-option ${cls}" data-option="${index}" ${q.answered ? 'disabled' : ''}>
            <span class="opt-key">${'ABCD'[index]}</span>
            <span>${esc(option.text)}${option.sub ? `<span class="opt-sub">${esc(option.sub)}</span>` : ''}</span>
          </button>`;
        })
        .join('');
      if (q.answered) showQuizFeedback(q);
    } else {
      $('#spellWord').innerHTML = q.mask
        .map((item) => {
          if (!item.hidden) return `<span class="ch">${esc(item.ch)}</span>`;
          if (!q.answered) return `<span class="ch blank">_</span>`;
          return `<span class="ch ${q.correct ? 'revealed' : 'blank'}">${esc(item.ch)}</span>`;
        })
        .join('');
      $('#spellInput').value = q.answered ? q.user : '';
      $('#spellInput').disabled = q.answered;
      $('#spellCheck').disabled = q.answered;
      if (q.answered) showQuizFeedback(q);
    }

    $('#quizPrev').disabled = quizState.index <= 0;
    $('#quizNext').innerHTML =
      quizState.index >= total - 1
        ? `提交测验 ${icon('CircleCheck')}`
        : `下一题 ${icon('ArrowRight')}`;
    renderQuizDots();
  }

  function showQuizFeedback(q) {
    const feedback = $('#quizFeedback');
    const feedbackIcon = feedback.querySelector('.feedback-icon');
    feedback.classList.remove('hidden');
    feedback.classList.toggle('wrong', !q.correct);
    feedbackIcon.innerHTML = icon(q.correct ? 'CircleCheck' : 'X');
    $('#feedbackTitle').textContent = q.correct ? '回答正确' : '回答错误';
    $('#feedbackText').textContent = q.correct
      ? q.type === 'spell'
        ? '拼写完全正确，继续保持。'
        : '很好，继续保持这个节奏。'
      : `正确答案：${q.answer}`;
  }

  function afterQuizAnswer() {
    const q = quizState.questions[quizState.index];
    renderQuiz();
    if (quizState.autoNext && quizState.index < quizState.questions.length - 1) {
      clearTimeout(quizState.timer);
      quizState.timer = setTimeout(() => {
        if (!quizState.started || quizState.complete) return;
        quizState.index += 1;
        renderQuiz();
      }, 900);
    }
  }

  function chooseQuizOption(index) {
    const q = quizState.questions[quizState.index];
    if (!q || q.answered || !quizState.started) return;
    const option = q.options[index];
    if (!option) return;
    q.answered = true;
    q.user = index;
    q.correct = !!option.correct;
    afterQuizAnswer();
  }

  function checkSpell() {
    const q = quizState.questions[quizState.index];
    if (!q || q.answered || !quizState.started) return;
    const value = $('#spellInput').value.trim();
    if (!value) {
      toast('请先输入完整单词', 'warn');
      $('#spellInput').focus();
      return;
    }
    q.answered = true;
    q.user = value;
    q.correct = value.toLowerCase().replace(/\s+/g, '') === q.answer.toLowerCase();
    afterQuizAnswer();
  }

  function goQuiz(delta) {
    if (!quizState.started) return;
    clearTimeout(quizState.timer);
    quizState.index = clamp(quizState.index + delta, 0, quizState.questions.length - 1);
    renderQuiz();
  }

  function submitQuiz() {
    if (!quizState.started) return;
    const unanswered = quizState.questions.filter((q) => !q.answered).length;
    if (unanswered > 0) {
      confirmDialog(
        '提交测验',
        `还有 <strong>${unanswered}</strong> 道题未作答，提交后将按「不认识」计入错题。确定要提交吗？`,
        finishQuiz,
        '确认提交',
        'primary',
      );
    } else {
      finishQuiz();
    }
  }

  function finishQuiz() {
    clearTimeout(quizState.timer);
    const total = quizState.questions.length;
    const correct = quizCorrectCount();
    const skipped = quizState.questions.filter((q) => !q.answered).length;
    const score = total ? Math.round((correct / total) * 100) : 0;
    quizState.complete = true;
    quizState.started = false;
    $('.quiz-layout').classList.add('hidden');
    $('#quizResult').classList.remove('hidden');
    $('#quizBadge').textContent = '已提交';
    $('#scoreValue').textContent = String(score);
    $('#scoreRingFg').style.strokeDashoffset = String(327 - (327 * score) / 100);
    $('#resultCorrect').textContent = String(correct);
    $('#resultWrong').textContent = String(total - correct);
    $('#resultSkipped').textContent = String(skipped);
    $('#resultStreak').textContent = String(
      (() => {
        let best = 0;
        let run = 0;
        quizState.questions.forEach((q) => {
          if (q.answered && q.correct) {
            run += 1;
            best = Math.max(best, run);
          } else if (q.answered) {
            run = 0;
          }
        });
        return best;
      })(),
    );
    $('#resultSummary').textContent = `答对 ${correct} / ${total} 题，正确率 ${score}%。${skipped ? `其中 ${skipped} 题未作答，按不认识计。` : ''}`;
    $('#resultTitle').textContent = score >= 90 ? '太棒了' : score >= 70 ? '表现不错' : '再加把劲';
    updateQuizSizeButtons();
    toast(`测验完成，得分 ${score}`);
  }

  /* ───────────────────────── 识别历史 ───────────────────────── */

  function filteredHistory() {
    return history.filter((record) => {
      const query = historyQuery.trim().toLowerCase();
      const matchQuery =
        !query ||
        record.file.toLowerCase().includes(query) ||
        record.words.some((word) => word.toLowerCase().includes(query));
      const matchRange =
        historyFilter === 'all' ||
        (historyFilter === 'today' && record.daysAgo === 0) ||
        (historyFilter === 'week' && record.daysAgo <= 7) ||
        (historyFilter === 'month' && record.daysAgo <= 30);
      return matchQuery && matchRange;
    });
  }

  function updateHistorySelectionUI() {
    const list = filteredHistory();
    $('#historySelectedCount').textContent = String(historySelected.size);
    $('#historyCheckAll').checked = list.length > 0 && list.every((record) => historySelected.has(record.id));
    $$('#historyList .history-item').forEach((item) => {
      const on = historySelected.has(item.dataset.record);
      item.classList.toggle('selected', on);
      const cb = item.querySelector('.history-checkbox');
      if (cb) cb.checked = on;
    });
  }

  function renderHistory() {
    const list = filteredHistory();
    $('#historyCount').textContent = String(list.length);
    if (!list.length) {
      $('#historyList').innerHTML = `<div class="history-empty">没有匹配的记录</div>`;
      updateHistorySelectionUI();
      return;
    }
    const statusMap = {
      all: '<span class="status-pill mastered">已全部入库</span>',
      partial: '<span class="status-pill reviewing">部分入库</span>',
      none: '<span class="status-pill new">仅识别</span>',
    };
    $('#historyList').innerHTML = list
      .map((record) => {
        const status = recordStatus(record);
        return `
        <div class="history-item ${historySelected.has(record.id) ? 'selected' : ''}" data-record="${record.id}">
          <label class="history-check" title="选择这条记录">
            <input type="checkbox" class="history-checkbox" data-id="${record.id}" ${historySelected.has(record.id) ? 'checked' : ''} />
          </label>
          <div class="history-thumb">
            ${icon('FileText')}
            <span class="thumb-count">${record.words.length} 词</span>
          </div>
          <div class="history-info">
            <div class="history-name">${esc(record.file)}</div>
            <div class="history-sub">
              <span>${record.date} ${record.time}</span>
              <span class="sep"></span>
              <span>${record.words.length} 个单词</span>
            </div>
          </div>
          <div class="history-words"><strong>${record.words.length}</strong> 词</div>
          <div class="history-status">${statusMap[status]}</div>
          <button class="icon-btn history-open" data-open-record="${record.id}" title="查看详情">${icon('ChevronRight')}</button>
        </div>`;
      })
      .join('');
    updateHistorySelectionUI();
  }

  function openDrawer(record) {
    currentDrawerRecord = record;
    drawerSelected = new Set(record.words);
    $('#drawerTitle').textContent = record.file;
    $('#drawerMeta').textContent = `${record.date} ${record.time} · 识别出 ${record.words.length} 个单词`;
    $('#drawerLayer').classList.add('open');
    $('#drawerLayer').setAttribute('aria-hidden', 'false');
    renderDrawerWords();
  }

  function renderDrawerWords() {
    if (!currentDrawerRecord) return;
    const record = currentDrawerRecord;
    $('#drawerBody').innerHTML = record.words
      .map((name) => {
        const word = wordByName(name);
        const added = !!word;
        return `
        <label class="drawer-word ${added ? 'added' : ''}" data-drawer-word="${esc(name)}">
          <input type="checkbox" class="drawer-word-check" ${drawerSelected.has(name) ? 'checked' : ''} />
          <div class="drawer-word-main">
            <strong>${esc(name)}</strong>
            <span data-phonetic-word="${esc(name)}">${word ? esc(phoneticOf(word)) : ''}</span>
            <p>${word ? esc(word.meaning) : '暂无释义，收录后可在生词本补充'}</p>
          </div>
          <button class="sound-btn sm drawer-play" data-speak-word="${esc(name)}" title="朗读">${icon('Volume2')}</button>
          <span class="check" title="${added ? '已在生词本' : '未收录'}">${icon(added ? 'Check' : 'Plus')}</span>
        </label>`;
      })
      .join('');
    $('#drawerSelectedCount').textContent = String(drawerSelected.size);
    $('#drawerAddCount').textContent = String(drawerSelected.size);
    $('#drawerCheckAll').checked = record.words.length > 0 && drawerSelected.size === record.words.length;
    $('#drawerAddSelected').disabled = drawerSelected.size === 0;
  }

  /* ───────────────────────── 统计 ───────────────────────── */

  const heatState = { mode: 'month', year: 2026, month: 12 };

  function dateKey(date) {
    return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  }

  function dayActivity(date) {
    const key = dateKey(date);
    let x = Math.imul(key ^ 0x9e3779b9, 2654435761) >>> 0;
    x ^= x >>> 13;
    x = Math.imul(x, 1274126177) >>> 0;
    x ^= x >>> 16;
    const ratio = (x >>> 0) / 4294967296;
    if (ratio < 0.17) return 0;
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    return Math.max(1, Math.round((weekend ? 0.55 : 1) * (4 + ratio * 30)));
  }

  function heatLevel(count) {
    if (count <= 0) return 0;
    if (count <= 7) return 1;
    if (count <= 15) return 2;
    if (count <= 24) return 3;
    return 4;
  }

  function todayDate() {
    return new Date(2026, 11, 2);
  }

  function monthCells(year, month, includeLeading = true) {
    const first = new Date(year, month - 1, 1);
    const days = new Date(year, month, 0).getDate();
    const lead = includeLeading ? (first.getDay() + 6) % 7 : 0;
    const cells = Array.from({ length: lead }, () => null);
    for (let day = 1; day <= days; day += 1) {
      const date = new Date(year, month - 1, day);
      cells.push({ date, day, count: dayActivity(date) });
    }
    return cells;
  }

  function renderHeatmap() {
    const calendar = $('#heatCalendar');
    const today = todayDate();
    if (heatState.mode === 'month') {
      const cells = monthCells(heatState.year, heatState.month);
      const dow = ['一', '二', '三', '四', '五', '六', '日'];
      const used = cells.filter(Boolean);
      const totalWords = used.reduce((sum, cell) => sum + cell.count, 0);
      const activeDays = used.filter((cell) => cell.count > 0).length;
      $('#heatActiveDays').textContent = String(activeDays);
      $('#heatTotalWords').textContent = totalWords.toLocaleString('en-US');
      $('#calLabel').textContent = `${heatState.year} 年 ${heatState.month} 月`;
      $('#heatSub').textContent = `${heatState.year} 年 ${heatState.month} 月 · 每日学习单词数`;
      calendar.innerHTML = `
        <div class="cal-grid">
          ${dow.map((d) => `<div class="cal-dow">周${d}</div>`).join('')}
          ${cells
            .map((cell) => {
              if (!cell) return `<div class="cal-cell empty"></div>`;
              const level = heatLevel(cell.count);
              const isToday =
                today.getFullYear() === heatState.year &&
                today.getMonth() + 1 === heatState.month &&
                today.getDate() === cell.day;
              return `<div class="cal-cell l${level} ${isToday ? 'today' : ''}" title="${heatState.year}-${String(heatState.month).padStart(2, '0')}-${String(cell.day).padStart(2, '0')} · 学习 ${cell.count} 个单词">
                <span class="d">${cell.day}</span>
                <span class="n">${cell.count ? `${cell.count} 词` : '—'}</span>
              </div>`;
            })
            .join('')}
        </div>`;
    } else {
      let totalWords = 0;
      let activeDays = 0;
      const monthsHtml = Array.from({ length: 12 }, (_, index) => {
        const month = index + 1;
        const cells = monthCells(heatState.year, month);
        const monthTotal = cells.filter(Boolean).reduce((sum, cell) => sum + cell.count, 0);
        totalWords += monthTotal;
        activeDays += cells.filter((cell) => cell && cell.count > 0).length;
        return `<div class="mini-month" data-mini-month="${month}" title="点击查看 ${heatState.year} 年 ${month} 月">
          <div class="mini-month-head"><span>${month} 月</span><span>${monthTotal} 词</span></div>
          <div class="mini-grid">${cells
            .map((cell) => (cell ? `<span class="mini-cell l${heatLevel(cell.count)}" title="${heatState.year}-${String(month).padStart(2, '0')}-${String(cell.day).padStart(2, '0')} · ${cell.count} 个单词"></span>` : `<span class="mini-cell empty"></span>`))
            .join('')}</div>
        </div>`;
      }).join('');
      $('#heatActiveDays').textContent = String(activeDays);
      $('#heatTotalWords').textContent = totalWords.toLocaleString('en-US');
      $('#calLabel').textContent = `${heatState.year} 年`;
      $('#heatSub').textContent = `${heatState.year} 年 · 全年学习概览，点击月份查看详情`;
      calendar.innerHTML = `<div class="year-grid">${monthsHtml}</div>`;
    }
  }

  function renderTrendChart() {
    const svg = $('#trendChart');
    const end = todayDate();
    const days = 14;
    const data = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const date = new Date(end);
      date.setDate(end.getDate() - i);
      const activity = dayActivity(date);
      const review = Math.max(0, Math.round(activity * 0.72));
      const added = Math.max(0, Math.round(activity * 0.22) - (i % 3 === 0 ? 1 : 0));
      data.push({ date, review, added });
    }
    const W = 760;
    const H = 280;
    const pad = { left: 48, right: 18, top: 22, bottom: 38 };
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;
    const rawMax = Math.max(...data.map((item) => Math.max(item.review, item.added)), 10);
    const yMax = Math.ceil(rawMax / 10) * 10;
    const x = (index) => pad.left + (index / (data.length - 1)) * innerW;
    const y = (value) => pad.top + innerH - (value / yMax) * innerH;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(yMax * ratio));
    const linePath = (key) => data.map((item, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(item[key]).toFixed(1)}`).join(' ');
    const areaPath = (key) =>
      `${linePath(key)} L${x(data.length - 1).toFixed(1)},${pad.top + innerH} L${x(0).toFixed(1)},${pad.top + innerH} Z`;

    const grid = ticks
      .map(
        (tick) => `<g>
          <line x1="${pad.left}" y1="${y(tick)}" x2="${W - pad.right}" y2="${y(tick)}" />
          <text x="${pad.left - 9}" y="${y(tick) + 3.5}" text-anchor="end">${tick}</text>
        </g>`,
      )
      .join('');

    const xLabels = data
      .map((item, index) => {
        if (index % 2 !== 0 && index !== data.length - 1) return '';
        const label = `${item.date.getMonth() + 1}/${item.date.getDate()}`;
        return `<text x="${x(index)}" y="${H - 14}" text-anchor="middle">${label}</text>`;
      })
      .join('');

    const dots = (key, color) =>
      data
        .map(
          (item, index) =>
            `<circle class="chart-point" cx="${x(index)}" cy="${y(item[key])}" r="3.1" fill="${color}">
              <title>${item.date.getMonth() + 1}/${item.date.getDate()} · ${key === 'review' ? '复习' : '新增'} ${item[key]} 个单词</title>
            </circle>`,
        )
        .join('');

    const lastLabels = data
      .map((item, index) => {
        if (index !== data.length - 1 && index !== data.length - 3) return '';
        return `<text x="${x(index)}" y="${y(item.review) - 9}" text-anchor="middle" fill="#2563eb" font-size="9" font-weight="700">${item.review}</text>
                <text x="${x(index)}" y="${y(item.added) + 15}" text-anchor="middle" fill="#38bdf8" font-size="9" font-weight="700">${item.added}</text>`;
      })
      .join('');

    svg.innerHTML = `
      <defs>
        <linearGradient id="trendReviewFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#2563eb" stop-opacity="0.24"></stop>
          <stop offset="100%" stop-color="#2563eb" stop-opacity="0"></stop>
        </linearGradient>
        <linearGradient id="trendAddedFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.2"></stop>
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"></stop>
        </linearGradient>
      </defs>
      <g class="chart-grid">${grid}</g>
      <g class="chart-axis">${xLabels}</g>
      <text x="${pad.left - 34}" y="${pad.top - 8}" class="chart-axis" style="font-size:10px;fill:var(--muted)">单词数</text>
      <path d="${areaPath('review')}" fill="url(#trendReviewFill)"></path>
      <path d="${areaPath('added')}" fill="url(#trendAddedFill)"></path>
      <path d="${linePath('review')}" fill="none" stroke="#2563eb" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path>
      <path d="${linePath('added')}" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
      ${dots('review', '#2563eb')}
      ${dots('added', '#38bdf8')}
      ${lastLabels}
    `;
  }

  function wrongWordData() {
    return words
      .map((word, index) => ({ ...word, count: ((index * 7) % 9) + 1 }))
      .sort((a, b) => b.count - a.count);
  }

  function renderWrongWords() {
    const data = wrongWordData().slice(0, wrongTopN);
    $('#wrongTopLabel').textContent = `Top ${wrongTopN}`;
    $('#wrongList').innerHTML = data
      .map(
        (item, index) => `
        <div class="wrong-item">
          <span class="wrong-rank">${index + 1}</span>
          <div class="wrong-main">
            <div class="wrong-word">${esc(item.word)}</div>
            <div class="wrong-meaning">${esc(item.meaning)}</div>
          </div>
          <button class="wrong-play" data-speak-word="${esc(item.word)}" title="朗读">${icon('Volume2')}</button>
          <span class="wrong-count">错 ${item.count} 次</span>
        </div>`,
      )
      .join('') || `<div class="wrong-empty">还没有易错词</div>`;
  }

  function renderActivities() {
    $('#activityList').innerHTML = activities
      .map(
        (item) => `
        <div class="activity-item">
          <span class="activity-dot ${item.cls}"></span>
          <div class="activity-main">
            <p>${item.text}</p>
            <div class="activity-time">${item.time}</div>
          </div>
        </div>`,
      )
      .join('');
  }

  function setGoal(goal, opts = {}) {
    if (!opts.init && isGoalLocked()) {
      toast('今日目标已设定，明天才能重新调整', 'warn');
      updateGoalLockUI();
      return;
    }
    dailyGoal = [20, 30, 50, 100].includes(Number(goal)) ? Number(goal) : 30;
    try {
      localStorage.setItem(GOAL_KEY, String(dailyGoal));
      if (!opts.init) {
        goalLockedDate = todayStamp();
        localStorage.setItem(GOAL_DATE_KEY, goalLockedDate);
      }
    } catch (_) {}
    $$('#goalSeg button').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.goal) === dailyGoal);
    });
    $$('#goalSettingSeg button').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.goal) === dailyGoal);
    });
    updateGoalUI();
    updateGoalLockUI();
    if (!opts.silent) {
      toast(`每日目标已设为 ${dailyGoal} 个单词，今天不可再修改`, 'info');
    }
  }

  function updateGoalLockUI() {
    const locked = isGoalLocked();
    ['#goalSeg', '#goalSettingSeg'].forEach((selector) => {
      $$(`${selector} button`).forEach((btn) => {
        btn.disabled = locked;
      });
    });
    ['#goalLockHint', '#goalLockHintSetting'].forEach((selector) => {
      const el = $(selector);
      if (!el) return;
      el.textContent = locked ? '今日目标已设定，明天可重新调整。' : '今日还可调整一次，设定后当天不可再改。';
      el.classList.toggle('locked', locked);
    });
  }

  function updateGoalUI() {
    const percent = dailyGoal ? Math.round((todayLearned / dailyGoal) * 100) : 0;
    $('#goalWordsLabel').textContent = String(dailyGoal);
    $('#goalPercent').textContent = `${percent}%`;
    $('#goalProgress').style.width = `${Math.min(100, percent)}%`;
    $('#todayWords').textContent = String(todayLearned);
  }

  /* ───────────────────────── 事件绑定 ───────────────────────── */

  function bindEvents() {
    document.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-view]');
      if (nav) {
        switchView(nav.dataset.view);
        return;
      }
      const goto = event.target.closest('[data-goto]');
      if (goto) {
        switchView(goto.dataset.goto);
        return;
      }
      const speakBtn = event.target.closest('[data-speak-word]');
      if (speakBtn) {
        event.preventDefault();
        event.stopPropagation();
        const speakAccent = speakBtn.dataset.speakAccent || accent;
        speak(speakBtn.dataset.speakWord, speakAccent === 'UK' ? 'UK' : 'US');
        return;
      }
      const accentBtn = event.target.closest('[data-accent-toggle] button');
      if (accentBtn) {
        event.preventDefault();
        event.stopPropagation();
        setAccent(accentBtn.dataset.accent);
      }
    });

    // 侧边栏 / 主题 / 密度
    $('#collapseBtn').onclick = () => setCollapsed(true);
    $('#expandBtn').onclick = () => setCollapsed(false);
    $('#themeToggle').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    $$('#themeSegment button').forEach((button) => {
      button.onclick = () => setTheme(button.dataset.themeValue);
    });
    $$('#densitySegment button').forEach((button) => {
      button.onclick = () => {
        $$('#densitySegment button').forEach((item) => item.classList.toggle('active', item === button));
        document.documentElement.dataset.density = button.dataset.density;
        toast(`已切换为${button.textContent}模式`);
      };
    });

    // 全局搜索
    $('#globalSearch').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target.value.trim()) {
        switchView('wordbook');
        $('#wordSearch').value = event.target.value;
        wordQuery = event.target.value;
        wordPage = 1;
        renderWordTable();
      }
    });

    // ── 识别：上传 / 粘贴 / 最近记录 / 勾选 / 入库 ──
    const dropzone = $('#dropzone');
    const fileInput = $('#ocrFile');
    dropzone.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      fileInput.click();
    });
    dropzone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        fileInput.click();
      }
    });
    const handleUpload = (file) => {
      if (!file) return;
      const check = validateUploadFile(file);
      if (!check.ok) {
        toast(check.message, 'warn');
        return;
      }
      simulateOcr(file.name, check.kind);
    };
    fileInput.addEventListener('change', () => {
      handleUpload(fileInput.files?.[0]);
      fileInput.value = '';
    });
    $('#ocrUploadBtn').onclick = () => fileInput.click();
    $('#pasteBtn').onclick = (event) => {
      event.stopPropagation();
      pasteFromClipboard();
    };
    ['dragenter', 'dragover'].forEach((type) => {
      dropzone.addEventListener(type, (event) => {
        event.preventDefault();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach((type) => {
      dropzone.addEventListener(type, (event) => {
        event.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', (event) => {
      handleUpload(event.dataTransfer?.files?.[0]);
    });

    $('#recentGrid').addEventListener('click', (event) => {
      const card = event.target.closest('[data-record]');
      if (!card) return;
      const record = history.find((item) => item.id === card.dataset.record);
      if (record) showOcrRecord(record);
    });

    $('#ocrCheckAll').addEventListener('change', (event) => {
      if (event.target.checked) ocrResultWords.forEach((item) => ocrSelected.add(item.word));
      else ocrSelected.clear();
      updateOcrSelectionUI();
    });
    $('#ocrResults').addEventListener('change', (event) => {
      const checkbox = event.target.closest('.result-check');
      if (!checkbox) return;
      const item = checkbox.closest('.result-item');
      const name = item.dataset.word;
      if (checkbox.checked) ocrSelected.add(name);
      else ocrSelected.delete(name);
      updateOcrSelectionUI();
    });
    $('#ocrResults').addEventListener('click', (event) => {
      const add = event.target.closest('[data-add-word]');
      if (add) {
        event.preventDefault();
        const name = add.dataset.addWord;
        handleAddWords([name], '加入生词本');
        return;
      }
      if (event.target.closest('.result-check')) return;
      const item = event.target.closest('.result-item');
      if (!item) return;
      const cb = item.querySelector('.result-check');
      if (!cb) return;
      cb.checked = !cb.checked;
      if (cb.checked) ocrSelected.add(item.dataset.word);
      else ocrSelected.delete(item.dataset.word);
      updateOcrSelectionUI();
    });
    $('#addSelectedBtn').onclick = () => {
      const list = ocrResultWords.filter((item) => ocrSelected.has(item.word)).map((item) => item.word);
      if (!list.length) {
        toast('请先勾选要加入的单词', 'warn');
        return;
      }
      handleAddWords(list, '加入选中');
      ocrSelected.clear();
      updateOcrSelectionUI();
    };
    $('#addAllBtn').onclick = () => {
      if (!ocrResultWords.length) return;
      handleAddWords(
        ocrResultWords.map((item) => item.word),
        '全部加入',
      );
      ocrSelected.clear();
      updateOcrSelectionUI();
    };

    // ── 生词本 ──
    $('#wordSearch').addEventListener('input', (event) => {
      wordQuery = event.target.value;
      wordPage = 1;
      renderWordTable();
    });
    $('#wordStatusChips').addEventListener('click', (event) => {
      const chip = event.target.closest('.chip');
      if (!chip) return;
      $$('#wordStatusChips .chip').forEach((item) => item.classList.toggle('active', item === chip));
      wordFilter = chip.dataset.status;
      wordPage = 1;
      renderWordTable();
    });
    $('#checkAll').addEventListener('change', (event) => {
      const { pageList } = pagedWords();
      pageList.forEach((word) => {
        if (event.target.checked) selected.add(word.id);
        else selected.delete(word.id);
      });
      renderWordTable();
    });
    $('#wordTableBody').addEventListener('change', (event) => {
      const checkbox = event.target.closest('.row-check');
      if (!checkbox) return;
      if (checkbox.checked) selected.add(checkbox.dataset.id);
      else selected.delete(checkbox.dataset.id);
      updateSelectionUI();
      const { pageList } = pagedWords();
      $('#checkAll').checked = pageList.length > 0 && pageList.every((word) => selected.has(word.id));
    });
    $('#wordTableBody').addEventListener('click', (event) => {
      const rowAccentBtn = event.target.closest('[data-row-accent]');
      if (rowAccentBtn) {
        event.preventDefault();
        const tr = rowAccentBtn.closest('tr');
        const word = words.find((item) => item.id === tr?.dataset.id);
        if (!tr || !word) return;
        const value = rowAccentBtn.dataset.rowAccent === 'UK' ? 'UK' : 'US';
        rowAccents.set(word.id, value);
        const phoneticEl = tr.querySelector('[data-row-phonetic]');
        if (phoneticEl) phoneticEl.textContent = phoneticOf(word, value);
        tr.querySelectorAll('[data-row-accent]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.rowAccent === value);
        });
        const soundBtn = tr.querySelector('[data-speak-word]');
        if (soundBtn) soundBtn.dataset.speakAccent = value;
        return;
      }
      const edit = event.target.closest('[data-edit]');
      if (edit) {
        openEditWord(edit.dataset.edit);
        return;
      }
      const remove = event.target.closest('[data-delete]');
      if (remove) {
        const word = words.find((item) => item.id === remove.dataset.delete);
        confirmDialog('删除单词', `确定要删除 <strong>${esc(word?.word || '')}</strong> 吗？此操作不可撤销。`, () =>
          deleteWords([remove.dataset.delete]),
        );
      }
    });
    $('#pageSizeSeg').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-size]');
      if (!button) return;
      pageSize = Number(button.dataset.size) || 10;
      wordPage = 1;
      $$('#pageSizeSeg button').forEach((item) => item.classList.toggle('active', item === button));
      renderWordTable();
      toast(`每页显示 ${pageSize} 个单词`, 'info');
    });
    $('#pageNumbers').addEventListener('click', (event) => {
      const button = event.target.closest('[data-page]');
      if (button) setWordPage(Number(button.dataset.page));
    });
    $('#pagePrev').onclick = () => setWordPage(wordPage - 1);
    $('#pageNext').onclick = () => setWordPage(wordPage + 1);
    $('#pageJump').onclick = openPageJump;
    $('#addWordBtn').onclick = openAddWord;
    $('#exportBtn').onclick = () => toast(`已导出全部 ${words.length} 条记录（原型模拟）`, 'info');
    $('#wordExportBtn').onclick = () => toast(`已导出当前筛选的 ${filteredWords().length} 条记录（原型模拟）`, 'info');
    $('#bulkExport').onclick = () => toast(`已导出选中的 ${selected.size} 条记录（原型模拟）`, 'info');
    $('#bulkReview').onclick = () => toast(`已将 ${selected.size} 个单词加入复习队列`, 'info');
    $('#bulkDelete').onclick = () => {
      const ids = [...selected];
      if (!ids.length) return;
      confirmDialog('批量删除', `确定要删除选中的 <strong>${ids.length}</strong> 个单词吗？`, () => deleteWords(ids));
    };

    // ── 复习 ──
    $('#flashcard').onclick = (event) => {
      if (event.target.closest('[data-speak-word]') || event.target.closest('.accent-toggle')) return;
      $('#flashcard').classList.toggle('flipped');
    };
    $$('.rating-btn').forEach((button) => {
      button.onclick = () => rateReview(button.dataset.rating);
    });
    $('#reviewShuffle').onclick = () => startReview(true);
    $('#reviewRestart').onclick = () => startReview(true);
    $('#completeAgain').onclick = () => startReview(false);

    // ── 跟读 ──
    $('#readStartBtn').onclick = startReading;
    $('#readRetryBtn').onclick = readPrev;
    $('#readPlaybackBtn').onclick = playReadRecording;
    $('#readNextBtn').onclick = readNext;
    $('#readShuffle').onclick = () => resetRead(true);
    $('#readRestart').onclick = () => resetRead(true);
    $('#readGroups').addEventListener('click', (event) => {
      const retry = event.target.closest('[data-read-retry]');
      if (retry) {
        retryRead(retry.dataset.readRetry);
      }
    });

    // ── 测验 ──
    $('#quizSizeSeg').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-size]');
      if (!button) return;
      if (quizState.started && !quizState.complete) {
        toast('当前测验还未提交，提交后才能更改题量', 'warn');
        return;
      }
      quizState.size = Number(button.dataset.size) || 10;
      updateQuizSizeButtons();
      $('#quizTotal').textContent = String(quizState.size);
      $('#quizDotsCount').textContent = `${quizState.size} 题`;
      renderQuizDots();
    });
    $('#quizModeSeg').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-mode]');
      if (!button) return;
      if (quizState.started && !quizState.complete) {
        toast('当前测验还未提交，提交后才能更改题型', 'warn');
        return;
      }
      quizState.mode = button.dataset.mode === 'spell' ? 'spell' : 'choice';
      updateQuizSizeButtons();
      toast(`题型已切换为${quizState.mode === 'spell' ? '挖空题' : '选择题'}`, 'info');
    });
    $('#quizAutoNext').addEventListener('change', (event) => {
      quizState.autoNext = event.target.checked;
      toast(quizState.autoNext ? '已开启：答完自动下一题' : '已关闭自动下一题', 'info');
    });
    $('#quizStartBtn').onclick = startQuiz;
    $('#quizOptions').addEventListener('click', (event) => {
      const button = event.target.closest('.quiz-option');
      if (button) chooseQuizOption(Number(button.dataset.option));
    });
    $('#spellCheck').onclick = checkSpell;
    $('#spellInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        checkSpell();
      }
    });
    $('#quizPrev').onclick = () => goQuiz(-1);
    $('#quizNext').onclick = () => {
      if (quizState.index >= quizState.questions.length - 1) submitQuiz();
      else goQuiz(1);
    };
    $('#quizSubmit').onclick = submitQuiz;
    $('#quizDots').addEventListener('click', (event) => {
      const dot = event.target.closest('[data-quiz-jump]');
      if (!dot || !quizState.started) return;
      clearTimeout(quizState.timer);
      quizState.index = Number(dot.dataset.quizJump);
      renderQuiz();
    });
    $('#resultAgain').onclick = () => {
      quizState.complete = false;
      quizState.started = false;
      resetQuizSetup();
      toast('请选择题量后开始新的测验', 'info');
    };

    // ── 识别历史 ──
    $('#historySearch').addEventListener('input', (event) => {
      historyQuery = event.target.value;
      renderHistory();
    });
    $('#historyRangeChips').addEventListener('click', (event) => {
      const chip = event.target.closest('.chip');
      if (!chip) return;
      $$('#historyRangeChips .chip').forEach((item) => item.classList.toggle('active', item === chip));
      historyFilter = chip.dataset.range;
      renderHistory();
    });
    $('#historyCheckAll').addEventListener('change', (event) => {
      const list = filteredHistory();
      list.forEach((record) => {
        if (event.target.checked) historySelected.add(record.id);
        else historySelected.delete(record.id);
      });
      renderHistory();
    });
    $('#historyList').addEventListener('change', (event) => {
      const checkbox = event.target.closest('.history-checkbox');
      if (!checkbox) return;
      const id = checkbox.dataset.id;
      if (checkbox.checked) historySelected.add(id);
      else historySelected.delete(id);
      updateHistorySelectionUI();
    });
    $('#historyList').addEventListener('click', (event) => {
      if (event.target.closest('.history-checkbox') || event.target.closest('.history-check')) return;
      const open = event.target.closest('[data-open-record]');
      const row = event.target.closest('.history-item');
      const id = open ? open.dataset.openRecord : row?.dataset.record;
      if (!id) return;
      const record = history.find((item) => item.id === id);
      if (record) openDrawer(record);
    });
    $('#historyDeleteSelected').onclick = () => {
      const ids = [...historySelected];
      if (!ids.length) {
        toast('请先勾选要删除的记录', 'warn');
        return;
      }
      confirmDialog('删除识别记录', `确定要删除选中的 <strong>${ids.length}</strong> 条识别记录吗？生词本中的单词不会被删除。`, () => {
        history = history.filter((record) => !ids.includes(record.id));
        historySelected.clear();
        selectedRecordId = null;
        renderHistory();
        renderRecent();
        toast(`已删除 ${ids.length} 条记录`);
      });
    };
    $('#historyExport').onclick = () => {
      if (!historySelected.size) {
        toast('请先勾选要导出的记录', 'warn');
        return;
      }
      toast(`已导出选中的 ${historySelected.size} 条识别记录（原型模拟）`, 'info');
    };
    $('#drawerClose').onclick = closeDrawer;
    $('#drawerBackdrop').onclick = closeDrawer;
    $('#drawerCheckAll').addEventListener('change', (event) => {
      if (!currentDrawerRecord) return;
      if (event.target.checked) drawerSelected = new Set(currentDrawerRecord.words);
      else drawerSelected.clear();
      renderDrawerWords();
    });
    $('#drawerBody').addEventListener('change', (event) => {
      const checkbox = event.target.closest('.drawer-word-check');
      if (!checkbox) return;
      const name = checkbox.closest('.drawer-word')?.dataset.drawerWord;
      if (!name) return;
      if (checkbox.checked) drawerSelected.add(name);
      else drawerSelected.delete(name);
      renderDrawerWords();
    });
    $('#drawerAddSelected').onclick = () => {
      if (!drawerSelected.size) {
        toast('请先勾选要收录的单词', 'warn');
        return;
      }
      handleAddWords([...drawerSelected], '收录选中');
      renderHistory();
      renderRecent();
    };
    $('#drawerAddAll').onclick = () => {
      if (!currentDrawerRecord) return;
      handleAddWords(currentDrawerRecord.words, '全部收录');
      renderHistory();
      renderRecent();
    };
    $('#drawerDelete').onclick = () => {
      if (!currentDrawerRecord) return;
      const record = currentDrawerRecord;
      confirmDialog('删除记录', `确定要删除「${esc(record.file)}」这条识别记录吗？`, () => {
        history = history.filter((item) => item.id !== record.id);
        historySelected.delete(record.id);
        currentDrawerRecord = null;
        closeDrawer();
        renderHistory();
        renderRecent();
        toast('记录已删除');
      });
    };

    // ── 统计 ──
    $('#goalSeg').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-goal]');
      if (button) setGoal(button.dataset.goal);
    });
    $('#goalSettingSeg').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-goal]');
      if (button) setGoal(button.dataset.goal);
    });
    $('#heatModeSeg').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-mode]');
      if (!button) return;
      heatState.mode = button.dataset.mode;
      $$('#heatModeSeg button').forEach((item) => item.classList.toggle('active', item === button));
      renderHeatmap();
    });
    $('#calPrev').onclick = () => {
      if (heatState.mode === 'month') {
        heatState.month -= 1;
        if (heatState.month < 1) {
          heatState.month = 12;
          heatState.year -= 1;
        }
      } else {
        heatState.year -= 1;
      }
      renderHeatmap();
    };
    $('#calNext').onclick = () => {
      if (heatState.mode === 'month') {
        heatState.month += 1;
        if (heatState.month > 12) {
          heatState.month = 1;
          heatState.year += 1;
        }
      } else {
        heatState.year += 1;
      }
      renderHeatmap();
    };
    $('#heatCalendar').addEventListener('click', (event) => {
      const month = event.target.closest('[data-mini-month]');
      if (!month) return;
      heatState.mode = 'month';
      heatState.month = Number(month.dataset.miniMonth);
      $$('#heatModeSeg button').forEach((item) => item.classList.toggle('active', item.dataset.mode === 'month'));
      renderHeatmap();
    });
    $('#wrongTopSeg').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-top]');
      if (!button) return;
      wrongTopN = Number(button.dataset.top) || 10;
      $$('#wrongTopSeg button').forEach((item) => item.classList.toggle('active', item === button));
      renderWrongWords();
    });

    // ── 设置 ──
    $('#accentSegment').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-accent-value]');
      if (button) setAccent(button.dataset.accentValue);
    });

    // ── 模态 / 键盘 ──
    $('#modalClose').onclick = closeModal;
    $('#modalBackdrop').onclick = closeModal;

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeDrawer();
        closeModal();
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        $('#globalSearch').focus();
      }
      const typing = /input|textarea/i.test(document.activeElement?.tagName || '');
      if (event.key === '/' && !typing) {
        event.preventDefault();
        $('#globalSearch').focus();
      }
      if (currentView === 'review' && !reviewState.complete && !typing) {
        if (event.code === 'Space') {
          event.preventDefault();
          $('#flashcard').classList.toggle('flipped');
        }
        if (['1', '2', '3', '4'].includes(event.key)) {
          event.preventDefault();
          const ratings = ['again', 'hard', 'good', 'easy'];
          rateReview(ratings[Number(event.key) - 1]);
        }
      }
      if (currentView === 'quiz' && quizState.started && !quizState.complete && !typing) {
        if (['1', '2', '3', '4'].includes(event.key)) {
          const q = quizState.questions[quizState.index];
          if (q && q.type !== 'spell' && !q.answered) chooseQuizOption(Number(event.key) - 1);
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          goQuiz(-1);
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          if (quizState.index >= quizState.questions.length - 1) submitQuiz();
          else goQuiz(1);
        }
      }
      if (currentView === 'read' && !typing && event.code === 'Space') {
        event.preventDefault();
        startReading();
      }
    });
  }

  /* ───────────────────────── 初始化 ───────────────────────── */

  function init() {
    try {
      const savedTheme = localStorage.getItem('asywl-proto-theme');
      if (savedTheme === 'dark') setTheme('dark');
      const savedSidebar = localStorage.getItem('asywl-proto-sidebar');
      if (savedSidebar === 'collapsed') setCollapsed(true);
    } catch (_) {}

    $('#ocrResults').classList.add('scroll-y');
    updateWordCounters();
    setAccent(accent, { silent: true });
    setGoal(dailyGoal, { silent: true, init: true });

    renderRecent();
    renderWordTable();
    renderHistory();
    renderHeatmap();
    renderTrendChart();
    renderWrongWords();
    renderActivities();
    startReview(false);
    resetRead(false);
    resetQuizSetup();
    bindEvents();

    const hashView = location.hash.replace('#', '');
    switchView(VIEW_META[hashView] ? hashView : 'ocr');
  }

  init();
})();
