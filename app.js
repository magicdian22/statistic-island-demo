// 統計學習島 STAT ISLAND — 全開放＋點燈制進度管理與多面板互動控制器（3D 畫面在 scene3d.js）
(function () {
  const DATA = window.STAT_DATA;
  const STORAGE_LIT = "stat-island-lit:v1";
  const STORAGE_CHECKS = "stat-island-checks:v1";
  const STORAGE_ONBOARD = "stat-island-onboarded:v1";
  const STORAGE_CHAR = "stat-island-char:v1";

  // 狀態管理
  let litIslands = new Set();
  let checkedAssumptions = {};
  let selectedIslandId = null;
  let selectedBuildingId = null;
  let activeFilter = null; // { type: 'dim'|'stage'|'lit', value: ... }
  let activeSidebarTab = "islands"; // 'islands' | 'flows'
  let searchQuery = "";

  // 視角與頂部開關
  let timeOfDay = "day"; // 'dawn' | 'day' | 'dusk' | 'night'
  const toggles = {
    tags: true,
    cargo: true,
    flows: true,
    pause: false,
    bird: false,
    log: false
  };

  // 3D 場景（scene3d.js 建立；瀏覽器不支援 WebGL 時為 null，其他功能照常）
  let scene = null;

  // 學習日誌與知識搬運統計
  const statsLog = {
    departed: 12,
    arrived: 9,
    litCount: 0,
    simRuns: 0,
    feed: []
  };

  // 研究員角色狀態
  let myChar = {
    name: "統計探索者",
    role: DATA.characterOptions.roles[0],
    tool: DATA.characterOptions.tools[0],
    outfitIdx: 0,
    quoteIdx: 0
  };

  // 讀取 localStorage
  function loadPersistedState() {
    try {
      const savedLit = JSON.parse(localStorage.getItem(STORAGE_LIT) || "[]");
      if (Array.isArray(savedLit)) litIslands = new Set(savedLit);
      const savedChecks = JSON.parse(localStorage.getItem(STORAGE_CHECKS) || "{}");
      if (savedChecks && typeof savedChecks === "object") checkedAssumptions = savedChecks;
      const savedChar = JSON.parse(localStorage.getItem(STORAGE_CHAR) || "null");
      if (savedChar && savedChar.name) myChar = { ...myChar, ...savedChar };
    } catch (e) {
      console.warn(e);
    }
    statsLog.litCount = litIslands.size;
  }

  function saveLitState() {
    try {
      localStorage.setItem(STORAGE_LIT, JSON.stringify([...litIslands]));
    } catch (e) {}
  }

  function saveChecksState() {
    try {
      localStorage.setItem(STORAGE_CHECKS, JSON.stringify(checkedAssumptions));
    } catch (e) {}
  }

  // 六角座標轉 3D 世界座標 (Axial Hex q, r -> World x, z)
  const HEX_RADIUS = 30;
  const islandWorldMap = new Map();
  const buildingWorldMap = new Map();

  function computeWorldPositions() {
    DATA.islands.forEach((isl) => {
      const wx = HEX_RADIUS * 1.82 * (isl.q + isl.r * 0.5);
      const wz = HEX_RADIUS * 1.58 * isl.r;
      isl.wx = wx;
      isl.wz = wz;
      islandWorldMap.set(isl.id, isl);

      // 4 棟指標建築環繞六角島中心配置
      const offsets = [
        { dx: -11, dz: -8, h: 12 },
        { dx: 11, dz: -8, h: 14 },
        { dx: -10, dz: 9, h: 11 },
        { dx: 10, dz: 9, h: 13 }
      ];
      isl.items.forEach((item, idx) => {
        const off = offsets[idx % offsets.length];
        item.wx = wx + off.dx;
        item.wz = wz + off.dz;
        item.bh = off.h;
        item.islandId = isl.id;
        buildingWorldMap.set(item.id, item);
      });
    });
  }

  // 島際走動的研究員與 2 位彩蛋導師（位置與動畫由 scene3d.js 負責）
  let walkers = [];

  function pushLog(type, text) {
    const now = new Date();
    const ts = now.toTimeString().slice(0, 8);
    statsLog.feed.unshift({ type, text, ts });
    if (statsLog.feed.length > 24) statsLog.feed.pop();
    renderLogDrawer();
  }

  // 點亮島嶼儀式 (全開放＋點燈制核心回饋)
  window.markIslandLit = function (islandId) {
    const isl = islandWorldMap.get(islandId);
    if (!isl) return;
    const isNew = !litIslands.has(islandId);
    litIslands.add(islandId);
    statsLog.litCount = litIslands.size;
    statsLog.simRuns++;
    saveLitState();

    pushLog(
      "lit",
      `點亮第 ${isl.id} 島【${isl.name}】知識燈塔！（目前點燈 ${litIslands.size} / ${DATA.islands.length} 座）`
    );

    updateStatusBar();
    renderSidebarTree();
    if (selectedIslandId === islandId) {
      if (selectedBuildingId) renderBuildingCard(isl, buildingWorldMap.get(selectedBuildingId));
      else renderIslandCard(isl);
    }
    syncDOMLabelsState();
  };

  // 判斷島嶼是否符合當前底部篩選器
  function isIslandMatched(isl) {
    if (!activeFilter) return true;
    if (activeFilter.type === "dim") {
      return isl.dims.includes(activeFilter.value);
    }
    if (activeFilter.type === "stage") {
      return isl.stage === Number(activeFilter.value);
    }
    if (activeFilter.type === "lit") {
      if (activeFilter.value === "lit") return litIslands.has(isl.id);
      if (activeFilter.value === "unlit") return !litIslands.has(isl.id);
      return true;
    }
    return true;
  }

  // ============================================================================
  // DOM 浮動標籤層 (島嶼膠囊 .island-label、建築圓標 .item-pin、行者名牌 .name-tag)
  // ============================================================================
  const islandLabelEls = new Map();
  const buildingPinEls = new Map();
  const walkerTagEls = new Map();
  let meTagEl = null;

  function createDOMLabels() {
    const layer = document.getElementById("labels-layer");
    layer.innerHTML = "";

    // 1. 12 座島嶼標籤
    DATA.islands.forEach((isl) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "island-label";
      btn.dataset.id = isl.id;
      btn.innerHTML = `<span class="lamp-dot"></span><strong>${isl.id}</strong><span>${isl.name}</span>`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        window.selectIsland(isl.id);
      });
      layer.appendChild(btn);
      islandLabelEls.set(isl.id, btn);
    });

    // 2. 48 棟指標建築圓標
    DATA.islands.forEach((isl) => {
      isl.items.forEach((item) => {
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "item-pin";
        pin.dataset.id = item.id;
        pin.innerHTML = `<b>${item.num}</b><span>${item.name}</span>`;
        pin.addEventListener("click", (e) => {
          e.stopPropagation();
          window.selectBuilding(isl.id, item.id);
        });
        layer.appendChild(pin);
        buildingPinEls.set(item.id, pin);
      });
    });

    // 3. 研究員與導師名牌
    walkers.forEach((w) => {
      const tag = document.createElement("button");
      tag.type = "button";
      if (w.type === "gauss") {
        tag.className = "name-tag puma-tag";
        tag.innerHTML = `<i>✦</i><span>高斯導師</span>`;
        tag.title = "點擊開啟高斯所在島嶼的模擬器";
        tag.addEventListener("click", (e) => {
          e.stopPropagation();
          openGauss();
        });
      } else if (w.type === "fisher") {
        tag.className = "name-tag puma-tag lord-tag";
        tag.title = "點擊看費雪島主推薦的下一座島";
        tag.innerHTML = `<i>✦</i><span>費雪島主</span>`;
        tag.addEventListener("click", (e) => {
          e.stopPropagation();
          showFisherMentorToast();
        });
      } else {
        tag.className = "name-tag";
        tag.innerHTML = `<span>${w.flow.role}</span>`;
        tag.addEventListener("click", (e) => {
          e.stopPropagation();
          window.selectFlow(w.flow.id);
        });
      }
      layer.appendChild(tag);
      walkerTagEls.set(w.id, tag);
    });

    // 4. 我的研究員名牌
    meTagEl = document.createElement("button");
    meTagEl.type = "button";
    meTagEl.className = "name-tag me-tag";
    meTagEl.addEventListener("click", openCharDrawer);
    layer.appendChild(meTagEl);

    syncDOMLabelsState();
  }

  function openCharDrawer() {
    document.getElementById("char-drawer").hidden = false;
    renderCharDrawer();
  }

  function openGauss() {
    const g = walkers.find((w) => w.type === "gauss");
    const id = g ? DATA.islands[g.idx].id : "01";
    window.selectIsland(id);
    window.openSimulator(id);
  }

  function showFisherMentorToast() {
    const nextUnlit = DATA.islands.find((x) => !litIslands.has(x.id)) || DATA.islands[0];
    window.selectIsland(nextUnlit.id);
    pushLog(
      "arrive",
      `✦ 費雪島主建議：你已點亮 ${litIslands.size}/12 座島，推薦挑戰【${nextUnlit.id} ${nextUnlit.name}】模擬器！`
    );
  }

  function syncDOMLabelsState() {
    DATA.islands.forEach((isl) => {
      const el = islandLabelEls.get(isl.id);
      if (!el) return;
      el.classList.toggle("lit", litIslands.has(isl.id));
      el.classList.toggle("selected", selectedIslandId === isl.id);
      el.classList.toggle("dim", !isIslandMatched(isl));
    });

    DATA.islands.forEach((isl) => {
      isl.items.forEach((item) => {
        const pin = buildingPinEls.get(item.id);
        if (!pin) return;
        // 當選中該島或距離夠近時顯示建築圓標
        const showPin = selectedIslandId === isl.id;
        pin.style.display = showPin ? "inline-flex" : "none";
        pin.classList.toggle("sel", selectedBuildingId === item.id);
      });
    });

    walkers.forEach((w) => {
      const tag = walkerTagEls.get(w.id);
      if (!tag) return;
      if (w.type === "researcher") {
        const cargoSpan = toggles.cargo ? ` · 📦 ${w.flow.cargo}` : "";
        tag.innerHTML = `<span>${w.flow.role}${cargoSpan}</span>`;
      }
    });
    if (meTagEl) meTagEl.textContent = myChar.name;
    if (scene) scene.sync({ lit: litIslands, matched: isIslandMatched, selected: selectedIslandId, building: selectedBuildingId, flow: selectedFlowId });
  }

  // ============================================================================
  // 左側詳情卡片 (#card)：島嶼總覽卡片 & 建築白話直覺＋關鍵公式＋前提檢查表卡片
  // ============================================================================
  function renderIslandCard(isl) {
    const card = document.getElementById("card");
    const content = document.getElementById("card-content");
    const isLit = litIslands.has(isl.id);

    const relatedFlows = DATA.flows.filter((f) => f.from === isl.id || f.to === isl.id);

    content.innerHTML = `
      <div class="card-head">
        <div class="icon-tile ${isLit ? "lit" : ""}">${isLit ? "✦" : isl.id}</div>
        <div>
          <div class="eyebrow">ISLAND ${isl.id} · ${isl.en}</div>
          <h2>${isl.name}</h2>
        </div>
      </div>

      <div class="pills">
        <span class="pill ${isLit ? "lit-badge" : "unlit-badge"}">
          ${isLit ? "🌟 已點亮知識燈塔" : "⚪ 未點燈（全開放自由探索）"}
        </span>
        ${isl.dims
          .map((d) => {
            const dim = DATA.dimensions[d];
            return `<span class="pill heart" style="--c:${dim.color}"><i></i>${dim.code} ${dim.name.split(" ")[0]}</span>`;
          })
          .join("")}
      </div>

      <blockquote class="vision">${isl.vision}</blockquote>
      <p class="lede">${isl.plain}</p>

      <div class="formula-box">
        <div class="formula-main">${isl.formula.main}</div>
        <div class="formula-vars">${isl.formula.vars}</div>
      </div>

      <button type="button" class="sim-trigger-btn ${isLit ? "completed" : ""}" id="card-open-sim-btn">
        <span>${isLit ? "✦ 已通關點燈 · 再次體驗互動模擬器" : "⚡ 啟動本島「互動統計模擬器」點燈"}</span>
        <span>↗</span>
      </button>

      <h3>本島 4 座指標建築（點擊查看公式與前提檢查）</h3>
      <div class="rows">
        ${isl.items
          .map(
            (item) => `
          <button type="button" class="row" data-bid="${item.id}">
            <span class="dot"></span>
            <span class="nm">${item.num} ${item.name}</span>
            <span class="ph">${item.phase}</span>
            <i>→</i>
          </button>
        `
          )
          .join("")}
      </div>

      <h3>適用前提檢查表（可勾選自我檢核）</h3>
      <div class="checklist">
        ${isl.assumptions
          .map((asmp, idx) => {
            const cid = `${isl.id}-a-${idx}`;
            const checked = checkedAssumptions[cid] ? "checked" : "";
            return `
            <label class="check-item">
              <input type="checkbox" data-cid="${cid}" ${checked}>
              <span>${asmp}</span>
            </label>
          `;
          })
          .join("")}
      </div>

      <h3>實務研究案例</h3>
      <div class="rows">
        ${isl.cases
          .map(
            (c) => `
          <div class="row" style="cursor:default;">
            <span class="dot" style="background:var(--teal)"></span>
            <span class="nm" style="font-weight:600;font-size:12.5px;">${c}</span>
          </div>
        `
          )
          .join("")}
      </div>

      <h3>跨島統計推論知識流 (${relatedFlows.length})</h3>
      <div class="flow-chips">
        ${relatedFlows
          .map((f) => {
            const otherId = f.from === isl.id ? f.to : f.from;
            const otherIsl = islandWorldMap.get(otherId);
            const dir = f.from === isl.id ? "→" : "←";
            return `
            <button type="button" class="flow-chip" data-fid="${f.id}" data-oid="${otherId}">
              <b>${f.id}</b> ${dir} ${otherIsl.id} ${otherIsl.name}（${f.cargo}）
            </button>
          `;
          })
          .join("")}
      </div>
    `;

    card.hidden = false;

    document.getElementById("card-open-sim-btn").addEventListener("click", () => {
      window.openSimulator(isl.id);
    });

    content.querySelectorAll(".row[data-bid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.selectBuilding(isl.id, btn.dataset.bid);
      });
    });

    content.querySelectorAll('input[type="checkbox"][data-cid]').forEach((chk) => {
      chk.addEventListener("change", () => {
        checkedAssumptions[chk.dataset.cid] = chk.checked;
        saveChecksState();
      });
    });

    content.querySelectorAll(".flow-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        window.selectIsland(chip.dataset.oid);
      });
    });
  }

  function renderBuildingCard(isl, item) {
    const card = document.getElementById("card");
    const content = document.getElementById("card-content");
    const isLit = litIslands.has(isl.id);
    const stageIdx = DATA.stages.indexOf(item.phase);

    content.innerHTML = `
      <button type="button" class="btn-secondary" id="back-to-island-btn" style="padding:6px 12px;font-size:12px;margin-bottom:10px;">
        ← 返回【${isl.id} ${isl.name}】島嶼總覽
      </button>

      <div class="card-head">
        <div class="icon-tile ${isLit ? "lit" : ""}">${item.num}</div>
        <div>
          <div class="eyebrow">${isl.id} ${isl.name} · 指標建築</div>
          <h2>${item.name}</h2>
        </div>
      </div>

      <h3>學習階段定位</h3>
      <div class="timeline">
        ${DATA.stages
          .map(
            (st, idx) => `
          <span class="${idx === stageIdx ? "on" : ""}">${st}</span>
        `
          )
          .join("")}
      </div>

      <h3>統計直覺白話解釋</h3>
      <p class="lede" style="background:#fff;padding:12px 14px;border-radius:12px;border:1px solid var(--border);">
        ${item.plain}
      </p>

      <h3>關鍵公式與符號拆解</h3>
      <div class="formula-box">
        <div class="formula-main">${item.formula.main}</div>
        <div class="formula-vars">${item.formula.vars}</div>
      </div>

      <h3>本建築適用前提檢查表</h3>
      <div class="checklist">
        ${item.assumptions
          .map((asmp, idx) => {
            const cid = `${item.id}-b-${idx}`;
            const checked = checkedAssumptions[cid] ? "checked" : "";
            return `
            <label class="check-item">
              <input type="checkbox" data-cid="${cid}" ${checked}>
              <span>${asmp}</span>
            </label>
          `;
          })
          .join("")}
      </div>

      <button type="button" class="sim-trigger-btn ${isLit ? "completed" : ""}" id="bcard-open-sim-btn" style="margin-top:16px;">
        <span>⚡ 進入【${isl.name}】互動統計模擬器驗證直覺</span>
        <span>↗</span>
      </button>

      <h3>同島其他建築快速切換</h3>
      <div class="rows">
        ${isl.items
          .map(
            (other) => `
          <button type="button" class="row" data-bid="${other.id}" style="${
              other.id === item.id ? "border-color:var(--coral);background:var(--coral-light);" : ""
            }">
            <span class="dot"></span>
            <span class="nm">${other.num} ${other.name}</span>
            <span class="ph">${other.phase}</span>
          </button>
        `
          )
          .join("")}
      </div>
    `;

    card.hidden = false;

    document.getElementById("back-to-island-btn").addEventListener("click", () => {
      selectedBuildingId = null;
      renderIslandCard(isl);
      syncDOMLabelsState();
    });

    document.getElementById("bcard-open-sim-btn").addEventListener("click", () => {
      window.openSimulator(isl.id);
    });

    content.querySelectorAll('input[type="checkbox"][data-cid]').forEach((chk) => {
      chk.addEventListener("change", () => {
        checkedAssumptions[chk.dataset.cid] = chk.checked;
        saveChecksState();
      });
    });

    content.querySelectorAll(".row[data-bid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.selectBuilding(isl.id, btn.dataset.bid);
      });
    });
  }

  function renderFlowCard(flow) {
    const card = document.getElementById("card");
    const content = document.getElementById("card-content");
    const fromIsl = islandWorldMap.get(flow.from);
    const toIsl = islandWorldMap.get(flow.to);

    content.innerHTML = `
      <div class="card-head">
        <div class="icon-tile">${flow.id}</div>
        <div>
          <div class="eyebrow">KNOWLEDGE FLOW · 跨島推論知識流</div>
          <h2>${flow.label}</h2>
        </div>
      </div>

      <div class="pills">
        <span class="pill heart"><i></i>擔任角色：${flow.role}</span>
        <span class="pill">📦 傳遞概念：${flow.cargo}</span>
      </div>

      <p class="lede">
        在統計學習島中，<strong>【${fromIsl.id} ${fromIsl.name}】</strong>算出的核心統計量（${flow.cargo}），會由「${flow.role}」沿著跨海知識管線運送至<strong>【${toIsl.id} ${toIsl.name}】</strong>，成為下一階段推論的關鍵養分。
      </p>

      <h3>起點與終點島嶼導覽</h3>
      <div class="rows">
        <button type="button" class="row" data-iid="${fromIsl.id}">
          <span class="dot"></span>
          <span class="nm">起點：${fromIsl.id} ${fromIsl.name}</span>
          <span class="ph">飛往起點島 ↗</span>
        </button>
        <button type="button" class="row" data-iid="${toIsl.id}">
          <span class="dot" style="background:var(--teal)"></span>
          <span class="nm">終點：${toIsl.id} ${toIsl.name}</span>
          <span class="ph">飛往終點島 ↗</span>
        </button>
      </div>
    `;
    card.hidden = false;
    content.querySelectorAll(".row[data-iid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.selectIsland(btn.dataset.iid);
      });
    });
  }

  let selectedFlowId = null;
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");

  // 依照卡片佔用的空間，決定鏡頭距離與畫面偏移，讓島嶼不會被卡片蓋住
  function flyTo(x, z, span, pitch) {
    if (!scene) return;
    const W = stageEl.clientWidth, H = stageEl.clientHeight;
    const phone = W < 620;
    const cardW = phone ? 0 : 392;
    const availW = Math.max(200, W - cardW), availH = phone ? H * 0.4 : H - 230;
    const px = Math.min(availW / span, availH / (span * 0.86));
    scene.setShift(cardW / 2, phone ? -H * 0.17 : 10);
    scene.focus(x, z, H / (2 * Math.tan(Math.PI * 16 / 180) * px) / (W / H < 0.8 ? 1.35 : 1), pitch);
  }
  function flyHome() {
    if (!scene) return;
    scene.setShift(0, 0);
    scene.home();
  }
  function closeCard() {
    document.getElementById("card").hidden = true;
    selectedIslandId = selectedBuildingId = selectedFlowId = null;
    syncDOMLabelsState();
    flyHome();
  }

  // 選擇島嶼、建築或知識流並平滑飛行攝影機
  window.selectIsland = function (islandId) {
    const isl = islandWorldMap.get(islandId);
    if (!isl) return;
    selectedIslandId = isl.id;
    selectedBuildingId = null;
    toggles.bird = false;
    syncToggleButtons();

    selectedFlowId = null;
    flyTo(isl.wx, isl.wz, 58, 0.74);
    if (scene) { scene.setBird(false); scene.moveMe(isl.id); }

    renderIslandCard(isl);
    renderSidebarTree();
    syncDOMLabelsState();
  };

  window.selectBuilding = function (islandId, buildingId) {
    const isl = islandWorldMap.get(islandId);
    const item = buildingWorldMap.get(buildingId);
    if (!isl || !item) return;
    selectedIslandId = isl.id;
    selectedBuildingId = item.id;
    toggles.bird = false;
    syncToggleButtons();

    selectedFlowId = null;
    flyTo(item.wx, item.wz, 40, 0.62);
    if (scene) { scene.setBird(false); scene.moveMe(isl.id); }

    renderBuildingCard(isl, item);
    renderSidebarTree();
    syncDOMLabelsState();
  };

  window.selectFlow = function (flowId) {
    const flow = DATA.flows.find((f) => f.id === flowId);
    if (!flow) return;
    const fromIsl = islandWorldMap.get(flow.from);
    const toIsl = islandWorldMap.get(flow.to);
    selectedIslandId = selectedBuildingId = null;
    selectedFlowId = flow.id;
    toggles.bird = false;
    syncToggleButtons();
    if (scene) scene.setBird(false);
    flyTo((fromIsl.wx + toIsl.wx) / 2, (fromIsl.wz + toIsl.wz) / 2, Math.hypot(fromIsl.wx - toIsl.wx, fromIsl.wz - toIsl.wz) + 62, 0.85);
    renderFlowCard(flow);
    syncDOMLabelsState();
  };

  // ============================================================================
  // 右側索引欄 (#sidebar & #tree)
  // ============================================================================
  function renderSidebarTree() {
    const tree = document.getElementById("tree");
    if (!tree) return;
    const q = searchQuery.trim().toLowerCase();

    if (activeSidebarTab === "islands") {
      const html = DATA.islands
        .filter((isl) => {
          if (!q) return true;
          const matchIsl =
            isl.name.toLowerCase().includes(q) ||
            isl.en.toLowerCase().includes(q) ||
            isl.plain.toLowerCase().includes(q);
          const matchBld = isl.items.some(
            (b) => b.name.toLowerCase().includes(q) || b.plain.toLowerCase().includes(q)
          );
          return matchIsl || matchBld;
        })
        .map((isl) => {
          const isLit = litIslands.has(isl.id);
          const isOpen = selectedIslandId === isl.id || q.length > 0;
          return `
          <details class="${selectedIslandId === isl.id ? "current" : ""}" data-id="${isl.id}" ${
            isOpen ? "open" : ""
          }>
            <summary>
              <span class="index">${isl.id}</span>
              <span class="item-name">${isl.name}</span>
              <span class="lamp-pill ${isLit ? "lit" : ""}">${isLit ? "🌟 已點燈" : "4 建築"}</span>
            </summary>
            <div class="children">
              <button type="button" class="island-open" data-act="island" data-iid="${isl.id}">
                飛往【${isl.name}】島嶼總覽 ↗
              </button>
              <button type="button" data-act="sim" data-iid="${isl.id}" style="background:var(--gold-light);color:#8f6000;font-weight:800;">
                ⚡ 啟動本島互動統計模擬器
              </button>
              ${isl.items
                .map(
                  (item) => `
                <button type="button" data-act="bld" data-iid="${isl.id}" data-bid="${item.id}">
                  ${item.num} ${item.name}
                </button>
              `
                )
                .join("")}
            </div>
          </details>
        `;
        })
        .join("");

      tree.innerHTML = html || `<div style="padding:16px;color:var(--muted);">找不到符合「${esc(searchQuery)}」的統計概念。</div>`;

      tree.querySelectorAll("button[data-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const act = btn.dataset.act;
          const iid = btn.dataset.iid;
          if (act === "island") window.selectIsland(iid);
          else if (act === "sim") {
            window.selectIsland(iid);
            window.openSimulator(iid);
          } else if (act === "bld") {
            window.selectBuilding(iid, btn.dataset.bid);
          }
        });
      });
    } else {
      // 推論知識流 18 分頁
      const html = DATA.flows
        .filter((f) => {
          if (!q) return true;
          return (
            f.label.toLowerCase().includes(q) ||
            f.cargo.toLowerCase().includes(q) ||
            f.role.toLowerCase().includes(q)
          );
        })
        .map((f) => {
          const fromIsl = islandWorldMap.get(f.from);
          const toIsl = islandWorldMap.get(f.to);
          return `
          <button type="button" class="flow-item" data-fid="${f.id}">
            <div><b>${f.id}</b> ${fromIsl.name} → ${toIsl.name}</div>
            <div class="count">${f.role} ｜ 傳遞：${f.cargo}</div>
          </button>
        `;
        })
        .join("");
      tree.innerHTML = html;
      tree.querySelectorAll(".flow-item").forEach((btn) => {
        btn.addEventListener("click", () => {
          window.selectFlow(btn.dataset.fid);
        });
      });
    }
  }

  function updateStatusBar() {
    const litEl = document.getElementById("st-lit-count");
    if (litEl) litEl.textContent = `${litIslands.size} / ${DATA.islands.length}`;
  }

  function syncToggleButtons() {
    document.querySelectorAll(".tg[data-toggle]").forEach((btn) => {
      const key = btn.dataset.toggle;
      btn.setAttribute("aria-pressed", toggles[key] ? "true" : "false");
    });
    if (scene) {
      scene.setPaused(toggles.pause);
      scene.setCargo(toggles.cargo);
      scene.setFlows(toggles.flows);
    }
  }

  // ============================================================================
  // 學習日誌抽屜 (#log-drawer) 與 研究員角色自訂抽屜 (#char-drawer)
  // ============================================================================
  function renderLogDrawer() {
    const dEl = document.getElementById("log-stat-depart");
    const aEl = document.getElementById("log-stat-arrive");
    const lEl = document.getElementById("log-stat-lit");
    const sEl = document.getElementById("log-stat-sim");
    const listEl = document.getElementById("log-feed-list");
    if (!listEl) return;

    if (dEl) dEl.textContent = statsLog.departed;
    if (aEl) aEl.textContent = statsLog.arrived;
    if (lEl) lEl.textContent = `${litIslands.size} / 12`;
    if (sEl) sEl.textContent = statsLog.simRuns;

    listEl.innerHTML = statsLog.feed
      .map(
        (item) => `
      <li>
        <span class="lp-badge ${item.type}">
          ${item.type === "lit" ? "點燈" : item.type === "arrive" ? "送達" : "啟程"}
        </span>
        <span style="flex:1;">${item.text}</span>
        <span style="color:var(--muted);font-size:11px;">${item.ts}</span>
      </li>
    `
      )
      .join("");
  }

  function applyChar() {
    const o = DATA.characterOptions;
    if (scene) scene.setCharacter({ color: (o.outfits[myChar.outfitIdx] || o.outfits[0]).color, tool: Math.max(0, o.tools.indexOf(myChar.tool)), role: Math.max(0, o.roles.indexOf(myChar.role)) });
    if (meTagEl) meTagEl.textContent = myChar.name;
  }
  function saveChar() {
    try { localStorage.setItem(STORAGE_CHAR, JSON.stringify(myChar)); } catch (e) {}
    applyChar();
  }

  function renderCharDrawer() {
    const box = document.getElementById("char-drawer-body");
    if (!box) return;
    const opts = DATA.characterOptions;
    const outfit = opts.outfits[myChar.outfitIdx] || opts.outfits[0];

    box.innerHTML = `
      <div style="background:#fff;border:1px solid var(--border);border-radius:16px;padding:16px;text-align:center;margin-bottom:14px;">
        <div style="width:68px;height:68px;border-radius:50%;margin:0 auto 10px;background:${outfit.color};color:#fff;display:grid;place-items:center;font-size:28px;font-weight:900;box-shadow:0 6px 16px rgba(0,0,0,0.15);">
          ☺
        </div>
        <div style="font-size:18px;font-weight:900;">${esc(myChar.name)}</div>
        <div style="font-size:12.5px;color:var(--coral);font-weight:800;margin:3px 0;">
          ${myChar.role} · 手持【${myChar.tool}】
        </div>
        <div style="font-size:12px;color:var(--muted);margin-top:6px;">
          已點亮島嶼：<strong>${litIslands.size} / 12 座</strong>
        </div>
        <div style="font-size:12px;background:var(--cream-soft);padding:8px 10px;border-radius:8px;margin-top:10px;font-weight:600;">
          ${opts.quotes[myChar.quoteIdx]}
        </div>
      </div>

      <label style="font-size:12px;font-weight:800;color:var(--muted);">研究員稱呼</label>
      <input type="text" id="char-name-inp" class="search-input" value="${esc(myChar.name)}" maxlength="16" style="margin-top:4px;">

      <label style="font-size:12px;font-weight:800;color:var(--muted);">1. 選擇研究身分</label>
      <div class="chip-grid">
        ${opts.roles
          .map(
            (r) => `
          <button type="button" class="chip-btn ${myChar.role === r ? "active" : ""}" data-role="${r}">${r}</button>
        `
          )
          .join("")}
      </div>

      <label style="font-size:12px;font-weight:800;color:var(--muted);">2. 隨身統計裝備</label>
      <div class="chip-grid">
        ${opts.tools
          .map(
            (t) => `
          <button type="button" class="chip-btn ${myChar.tool === t ? "active" : ""}" data-tool="${t}">${t}</button>
        `
          )
          .join("")}
      </div>

      <label style="font-size:12px;font-weight:800;color:var(--muted);">3. 實驗袍配色</label>
      <div class="chip-grid">
        ${opts.outfits
          .map(
            (o, idx) => `
          <button type="button" class="chip-btn ${myChar.outfitIdx === idx ? "active" : ""}" data-outfit="${idx}">
            <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${o.color};margin-right:4px;"></span>${o.name}
          </button>
        `
          )
          .join("")}
      </div>

      <label style="font-size:12px;font-weight:800;color:var(--muted);">4. 座右銘標語</label>
      <div class="chip-grid">
        ${opts.quotes
          .map(
            (q, idx) => `
          <button type="button" class="chip-btn ${myChar.quoteIdx === idx ? "active" : ""}" data-quote="${idx}" style="text-align:left;border-radius:10px;">
            ${q}
          </button>
        `
          )
          .join("")}
      </div>
    `;

    const nameInp = document.getElementById("char-name-inp");
    nameInp.addEventListener("input", () => {
      myChar.name = nameInp.value || "統計探索者";
      saveChar();
    });

    box.querySelectorAll("[data-role]").forEach((b) => {
      b.addEventListener("click", () => {
        myChar.role = b.dataset.role;
        saveChar();
        renderCharDrawer();
      });
    });
    box.querySelectorAll("[data-tool]").forEach((b) => {
      b.addEventListener("click", () => {
        myChar.tool = b.dataset.tool;
        saveChar();
        renderCharDrawer();
      });
    });
    box.querySelectorAll("[data-outfit]").forEach((b) => {
      b.addEventListener("click", () => {
        myChar.outfitIdx = Number(b.dataset.outfit);
        saveChar();
        renderCharDrawer();
      });
    });
    box.querySelectorAll("[data-quote]").forEach((b) => {
      b.addEventListener("click", () => {
        myChar.quoteIdx = Number(b.dataset.quote);
        saveChar();
        renderCharDrawer();
      });
    });
  }

  // ============================================================================
  // 3D 場景接線：點擊、名牌位置、學習日誌
  // ============================================================================
  let stageEl = null;

  function initScene() {
    stageEl = document.getElementById("stage");
    try {
      scene = window.createStatScene({
        canvas: document.getElementById("scene-canvas"),
        stage: stageEl,
        islands: DATA.islands,
        flows: DATA.flows,
        onPick(h) {
          if (h.kind === "island") window.selectIsland(h.id);
          else if (h.kind === "building") window.selectBuilding(h.isl, h.id);
          else if (h.kind === "me") openCharDrawer();
          else if (h.type === "gauss") openGauss();
          else if (h.type === "fisher") showFisherMentorToast();
          else window.selectFlow(h.flow);
        },
        onTrip(flow, what) {
          if (what === "arrive") {
            statsLog.arrived++;
            pushLog("arrive", `${flow.role}將「${flow.cargo}」送抵【${islandWorldMap.get(flow.to).name}】`);
          } else {
            statsLog.departed++;
            renderLogDrawer();
          }
        },
        onFrame: placeLabels
      });
      walkers = scene.walkers;
      toggles.pause = scene.paused;
    } catch (e) {
      console.error(e);
      scene = null;
      document.getElementById("scene-fallback").hidden = false;
    }
  }

  const put = (el, p, show) => {
    if (!p || !show) { if (el.style.display !== "none") el.style.display = "none"; return; }
    if (el.style.display !== "inline-flex") el.style.display = "inline-flex";
    el.style.left = p.x.toFixed(1) + "px";
    el.style.top = p.y.toFixed(1) + "px";
  };

  function placeLabels(v) {
    const compact = v.px * 54 < 150; // 島與島太近時，名牌只留編號
    DATA.islands.forEach((isl) => {
      const el = islandLabelEls.get(isl.id);
      el.classList.toggle("compact", selectedIslandId ? selectedIslandId !== isl.id : compact);
      put(el, v.project(isl.wx, 3, isl.wz + 24.5), toggles.tags);
      if (selectedIslandId === isl.id) {
        isl.items.forEach((item) => put(buildingPinEls.get(item.id), v.project(item.wx, item.top + 0.8, item.wz), true));
      }
    });
    walkers.forEach((w) => {
      const near = w.type !== "researcher" || selectedFlowId === w.flow.id ||
        (selectedIslandId && (w.flow.from === selectedIslandId || w.flow.to === selectedIslandId) &&
          Math.hypot(w.pos.x - islandWorldMap.get(selectedIslandId).wx, w.pos.z - islandWorldMap.get(selectedIslandId).wz) < 24);
      if (w.type !== "researcher") walkerTagEls.get(w.id).classList.toggle("compact", compact);
      put(walkerTagEls.get(w.id), v.project(w.pos.x, w.pos.y + 7.6 * v.big, w.pos.z), toggles.tags && near);
    });
    const m = scene.me.pos;
    put(meTagEl, v.project(m.x, m.y + 8.6 * v.big, m.z), toggles.tags);
  }

  function toggleIndex(hide) {
    document.getElementById("app").classList.toggle("sidebar-hidden", hide);
    document.getElementById("toggle-sidebar-btn").textContent = hide ? "展開索引" : "收合索引";
  }

  function initUIControls() {
    // 1. 三步驟新手導覽 (#intro-modal)
    const introModal = document.getElementById("intro-modal");
    let introStep = 0;
    const introSteps = [
      {
        eyebrow: "WELCOME TO STAT ISLAND · STEP 1 / 3",
        title: "歡迎來到「統計學習島」3D 互動群島！",
        body: "這是一座採<strong>「全開放 ＋ 點燈制」</strong>設計的統計學探索世界。全島共有 <strong>12 座核心統計六角島、48 棟指標建築、18 條跨島推論知識流</strong>。所有島嶼從一開始就完全開放，你可以依照自己的好奇心自由飛往任何主題！"
      },
      {
        eyebrow: "INTERACTIVE SIMULATOR · STEP 2 / 3",
        title: "親手拉動統計模擬器，點亮 12 座知識燈塔！",
        body: "點擊任一座島嶼或島上的<strong>「✦ 高斯 Gauss」</strong>導師，即可開啟該島專屬的<strong>互動式統計模擬器</strong>（自由調整樣本數 n、標準差、信心水準或迴歸斜率）。完成滑桿實驗與觀念迷思診斷題，就能<strong>點亮該島的黃金燈塔與跨海知識管線</strong>！"
      },
      {
        eyebrow: "DECISION TREE DIAGNOSTIC · STEP 3 / 3",
        title: "不確定該用哪個統計檢定？問問決策樹診斷器！",
        body: "右欄頂端設有<strong>「統計方法決策樹診斷器」</strong>與 <strong>5 大研究情境實戰題</strong>。只要回答研究目的與變數測量尺度，系統就會自動診斷最適合的統計方法，並在答錯時即時解析常見統計迷思，一鍵帶你飛往對應統計島！"
      }
    ];

    function renderIntroStep() {
      const s = introSteps[introStep];
      document.getElementById("intro-eyebrow").textContent = s.eyebrow;
      document.getElementById("intro-title").textContent = s.title;
      document.getElementById("intro-body").innerHTML = s.body;
      document.getElementById("intro-prev-btn").disabled = introStep === 0;
      document.getElementById("intro-next-btn").textContent =
        introStep < introSteps.length - 1 ? "下一步 →" : "開始探索統計學習島 ✦";
    }

    document.getElementById("intro-prev-btn").addEventListener("click", () => {
      if (introStep > 0) {
        introStep--;
        renderIntroStep();
      }
    });
    document.getElementById("intro-next-btn").addEventListener("click", () => {
      if (introStep < introSteps.length - 1) {
        introStep++;
        renderIntroStep();
      } else {
        introModal.hidden = true;
        try { localStorage.setItem(STORAGE_ONBOARD, "1"); } catch (e) {}
      }
    });
    document.getElementById("intro-skip-btn").addEventListener("click", () => {
      introModal.hidden = true;
      try { localStorage.setItem(STORAGE_ONBOARD, "1"); } catch (e) {}
    });

    let seen = null;
    try { seen = localStorage.getItem(STORAGE_ONBOARD); } catch (e) {}
    if (!seen) {
      introModal.hidden = false;
      renderIntroStep();
    }

    // 2. 頂部時段切換 (清晨 / 白天 / 黃昏 / 夜晚)
    document.querySelectorAll(".time-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        timeOfDay = btn.dataset.time;
        if (scene) scene.setTime(timeOfDay);
        document.body.classList.toggle("night", timeOfDay === "night");
        document.querySelectorAll(".time-btn").forEach((b) => {
          b.setAttribute("aria-pressed", b === btn ? "true" : "false");
        });
      });
    });

    // 3. 頂部 6 個環境開關 (名牌 / 搬運 / 知識線 / 暫停 / 鳥瞰 / 學習日誌)
    document.querySelectorAll(".tg[data-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.toggle;
        toggles[k] = !toggles[k];
        syncToggleButtons();
        if (k === "cargo") syncDOMLabelsState();
        if (k === "bird" && scene) {
          if (toggles.bird && !document.getElementById("card").hidden) { document.getElementById("card").hidden = true; selectedIslandId = selectedBuildingId = selectedFlowId = null; syncDOMLabelsState(); }
          flyHome();
          scene.setBird(toggles.bird);
        }
        if (k === "log") {
          document.getElementById("log-drawer").hidden = !toggles.log;
          renderLogDrawer();
        }
      });
    });

    // 4. 右上角工具列 (☺ 研究員角色 / 診斷器 / 展開收合側欄 / ? 導覽)
    document.getElementById("char-btn").addEventListener("click", () => {
      if (document.getElementById("char-drawer").hidden) openCharDrawer();
      else document.getElementById("char-drawer").hidden = true;
    });
    document.getElementById("char-close-btn").addEventListener("click", () => {
      document.getElementById("char-drawer").hidden = true;
    });
    document.getElementById("log-close-btn").addEventListener("click", () => {
      toggles.log = false;
      document.getElementById("log-drawer").hidden = true;
      syncToggleButtons();
    });

    document.getElementById("help-btn").addEventListener("click", () => {
      introStep = 0;
      renderIntroStep();
      introModal.hidden = false;
    });

    const toggleSidebarBtn = document.getElementById("toggle-sidebar-btn");
    toggleSidebarBtn.addEventListener("click", () => {
      toggleIndex(!document.getElementById("app").classList.contains("sidebar-hidden"));
    });

    // 5. 左側卡片關閉按鈕
    document.getElementById("card-close").addEventListener("click", () => {
      closeCard();
    });

    // 6. 右欄「統計方法決策樹診斷器」入口與搜尋、分頁
    document.getElementById("open-dtree-btn").addEventListener("click", () => {
      window.openDecisionTree("tree");
    });

    const searchInp = document.getElementById("search");
    searchInp.addEventListener("input", () => {
      searchQuery = searchInp.value;
      renderSidebarTree();
    });

    document.querySelectorAll(".sidebar-tabs button").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSidebarTab = btn.dataset.tab;
        document.querySelectorAll(".sidebar-tabs button").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        renderSidebarTree();
      });
    });

    // 7. 底部三視角切換面板 (01 點燈進度 / 02 學習階段 / 03 STATS 五大維度)
    document.querySelectorAll(".panel-tabs button").forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        const pid = tabBtn.dataset.panel;
        document.querySelectorAll(".panel-tabs button").forEach((b) => b.classList.toggle("active", b === tabBtn));
        document.querySelectorAll(".sub-panel").forEach((sp) => {
          sp.classList.toggle("active", sp.id === `panel-${pid}`);
        });
        activeFilter = null;
        document.querySelectorAll(".sub-panel button").forEach((b) => b.classList.remove("active"));
        syncDOMLabelsState();
      });
    });

    document.querySelectorAll(".sub-panel button[data-ftype]").forEach((fBtn) => {
      fBtn.addEventListener("click", () => {
        const ftype = fBtn.dataset.ftype;
        const fval = fBtn.dataset.fval;
        if (activeFilter && activeFilter.type === ftype && activeFilter.value === fval) {
          activeFilter = null;
          fBtn.classList.remove("active");
        } else {
          activeFilter = { type: ftype, value: fval };
          fBtn.parentElement.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
          fBtn.classList.add("active");
        }
        syncDOMLabelsState();
      });
    });

    // 8. 鍵盤快捷鍵
    window.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT") return;
      if (e.key === "Escape") {
        document.getElementById("sim-modal").hidden = true;
        document.getElementById("dtree-modal").hidden = true;
        document.getElementById("intro-modal").hidden = true;
        closeCard();
      } else if (e.key === " " && e.target.tagName !== "BUTTON" && e.target.tagName !== "SUMMARY") {
        e.preventDefault();
        toggles.pause = !toggles.pause;
        syncToggleButtons();
      } else if (e.key.toLowerCase() === "r") {
        toggles.bird = false;
        if (scene) scene.setBird(false);
        syncToggleButtons();
        closeCard();
      }
    });
  }

  // 啟動入口
  window.addEventListener("DOMContentLoaded", () => {
    loadPersistedState();
    computeWorldPositions();
    initScene();
    createDOMLabels();
    initUIControls();
    window.initSimulatorEvents();
    window.initDecisionTreeEvents();

    applyChar();
    syncToggleButtons();

    // 上方工具列高度會隨螢幕寬度改變，卡片跟著往下讓位
    const top = document.getElementById("hud-top");
    const setHud = () => stageEl.style.setProperty("--hud", top.offsetHeight + 28 + "px");
    setHud();
    if (window.ResizeObserver) new ResizeObserver(setHud).observe(top);
    document.getElementById("home-btn").addEventListener("click", () => { toggles.bird = false; if (scene) scene.setBird(false); syncToggleButtons(); closeCard(); });
    if (window.innerWidth < 900) toggleIndex(true);
    document.getElementById("sidebar-close").addEventListener("click", () => toggleIndex(true));

    updateStatusBar();
    renderSidebarTree();

    pushLog("depart", "12 座統計六角島與 18 條推論知識流已完成初始化！");
    pushLog("arrive", "✦ 高斯導師與費雪島主已開始巡迴群島，點擊即可互動。");

    // 支援 URL ?focus=07 直接聚焦對應島嶼
    const params = new URLSearchParams(window.location.search);
    const focusId = params.get("focus");
    if (focusId && islandWorldMap.has(focusId)) {
      window.selectIsland(focusId);
    }

    if (scene) scene.start();
  });
})();
