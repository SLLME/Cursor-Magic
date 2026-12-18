const THEMES = [
  { id: 'rainbow', label: '彩虹', desc: '全彩流动 · 默认', color: '#f43f5e', grad: 'linear-gradient(90deg,#f43f5e,#f59e0b,#22d3ee,#a78bfa)' },
  { id: 'ocean',   label: '海洋', desc: '蓝青清凉',       color: '#22d3ee', grad: 'linear-gradient(90deg,#22d3ee,#3b82f6,#6366f1)' },
  { id: 'sunset',  label: '日落', desc: '橙红暖色',       color: '#f97316', grad: 'linear-gradient(90deg,#f43f5e,#f97316,#fbbf24)' },
  { id: 'aurora',  label: '极光', desc: '绿紫幻彩',       color: '#34d399', grad: 'linear-gradient(90deg,#34d399,#22d3ee,#a78bfa)' },
  { id: 'sakura',  label: '樱花', desc: '粉紫温柔',       color: '#f472b6', grad: 'linear-gradient(90deg,#f472b6,#c084fc)' }
];

const DEFAULT_THEME = 'rainbow';
const list = document.getElementById('styleList');
const toggle = document.getElementById('enableToggle');

// 存储封装：优先 chrome.storage，兜底 localStorage（方便独立预览）
function getStore() {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
    return {
      get(keys, cb) { chrome.storage.sync.get(keys, cb); },
      set(obj) { chrome.storage.sync.set(obj); }
    };
  }
  return {
    get(keys, cb) {
      const out = {};
      keys.forEach((k) => { out[k] = localStorage.getItem(k); });
      if (out.enabled !== null) out.enabled = out.enabled !== 'false';
      cb(out);
    },
    set(obj) { Object.entries(obj).forEach(([k, v]) => localStorage.setItem(k, String(v))); }
  };
}

const store = getStore();

function render() {
  list.innerHTML = '';
  THEMES.forEach((p) => {
    const item = document.createElement('div');
    item.className = 'item';
    item.dataset.id = p.id;
    item.innerHTML = `
      <span class="check">✓</span>
      <span class="preview">
      <span class="preview-spark" style="background:linear-gradient(145deg,#fff 0%,#fff 17%,${p.color} 78%);filter:drop-shadow(0 0 5px ${p.color})"></span>
        <span class="preview-ribbon" style="background:${p.grad}"></span>
      </span>
      <span class="name">${p.label}</span>
      <span class="desc">${p.desc}</span>
    `;
    item.addEventListener('click', () => select(p.id));
    list.appendChild(item);
  });
}

function select(id) {
  store.set({ cursorTheme: id });
  document.querySelectorAll('.item').forEach((el) => {
    el.classList.toggle('active', el.dataset.id === id);
  });
}

// 初始化：读取当前主题和开关状态
store.get(['cursorTheme', 'enabled'], (res) => {
  render();
  const current = THEMES.some((p) => p.id === res.cursorTheme) ? res.cursorTheme : DEFAULT_THEME;
  toggle.checked = res.enabled !== false;
  document.querySelectorAll('.item').forEach((el) => {
    el.classList.toggle('active', el.dataset.id === current);
  });
});

toggle.addEventListener('change', () => {
  store.set({ enabled: toggle.checked });
});
