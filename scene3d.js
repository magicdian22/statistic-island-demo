// 統計學習島 — 3D 立體群島場景（three.js）
// 粉彩低多邊形小島、統計地標、木橋，以及真正有頭有身體、會走路搬包裹的小人。
// app.js 透過 window.createStatScene(...) 建立場景；這裡只管畫面，不管學習進度。
(function () {
  "use strict";

  const TOP = 4.5;            // 島面高度
  const RING = 19.2;          // 島上環形步道半徑
  const EDGE = 21.8;          // 島心到橋頭的距離
  const FOV = 32;
  const WALLS = ["#ffd21f", "#2f6be0", "#ff7fa8", "#20c997", "#ff8a2b", "#8e5cff", "#00a3d9", "#e8543f"];
  const ROOFS = ["#c4502f", "#a5472e", "#d2643a", "#8e4b3a"];
  const RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  window.createStatScene = function (opt) {
    const T = window.THREE;
    const { canvas, stage, islands, flows, onPick } = opt;
    const renderer = new T.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;

    const scene = new T.Scene();
    scene.background = new T.Color("#8fd0dc");
    scene.fog = new T.Fog("#8fd0dc", 700, 1900);
    const camera = new T.PerspectiveCamera(FOV, 1, 5, 4000);
    const hemi = new T.HemisphereLight("#fff6e6", "#7f9a70", 0.68);
    const sun = new T.DirectionalLight("#ffe2b8", 0.75);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 10, far: 600 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.4;
    sun.position.set(-110, 200, 150);
    sun.target.position.set(0, 0, 24);
    scene.add(hemi, sun, sun.target);

    // ---------------------------------------------------------------- 小工具
    const rnd = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
    const mix = (a, b, k) => "#" + new T.Color(a).lerp(new T.Color(b), k).getHexString();
    const G = {
      box: (w, h, d) => new T.BoxGeometry(w, h, d),
      cyl: (a, b, h, s = 10) => new T.CylinderGeometry(a, b, h, s),
      cone: (r, h, s = 8) => new T.ConeGeometry(r, h, s),
      ball: (r, w = 10, h = 8) => new T.SphereGeometry(r, w, h),
      ring: (r, t, a = Math.PI * 2) => new T.TorusGeometry(r, t, 6, 20, a),
      gable(w, h, d) { // 三角屋頂，屋脊沿 x 軸
        const s = new T.Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, h); s.closePath();
        const g = new T.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
        g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); return g;
      }
    };
    // 把很多小零件合併成一個網格，減少繪圖次數
    function Bag() {
      const pos = [], col = [], o = new T.Object3D(), c = new T.Color(), v = new T.Vector3();
      return {
        add(geo, color, x = 0, y = 0, z = 0, r = {}) {
          const g = geo.index ? geo.toNonIndexed() : geo;
          o.position.set(x, y, z);
          o.rotation.set(r.rx || 0, r.ry || 0, r.rz || 0);
          o.scale.set(r.sx || 1, r.sy || 1, r.sz || 1);
          o.updateMatrix(); c.set(color);
          const p = g.attributes.position;
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(o.matrix);
            pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b);
          }
          return this;
        },
        mesh(mat, cast = true) {
          const g = new T.BufferGeometry();
          g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
          g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
          g.computeVertexNormals();
          const m = new T.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; return m;
        }
      };
    }
    const paint = () => new T.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 8, specular: 0x222222 });
    const PAINT = paint();
    const windowMat = new T.MeshPhongMaterial({ color: "#3d5a68", emissive: "#ffcf6b", emissiveIntensity: 0, flatShading: true });
    const pickMat = new T.MeshBasicMaterial();
    const picks = [];
    const addPick = (geo, x, y, z, data, parent = scene) => {
      const m = new T.Mesh(geo, pickMat); m.position.set(x, y, z); m.visible = false; m.userData = data; parent.add(m); picks.push(m); return m;
    };

    // ---------------------------------------------------------------- 海
    const seaGeo = new T.PlaneGeometry(2600, 2600, 90, 90); seaGeo.rotateX(-Math.PI / 2);
    const sea0 = Float32Array.from(seaGeo.attributes.position.array);
    const seaMat = new T.MeshPhongMaterial({ color: "#5fbfcb", flatShading: true, shininess: 30, specular: 0x2a4a4a });
    const sea = new T.Mesh(seaGeo, seaMat); sea.position.y = -1; sea.receiveShadow = true; scene.add(sea);
    const shallowMat = new T.MeshBasicMaterial({ color: "#a9ecdf", transparent: true, opacity: 0.55, depthWrite: false });
    const foamMat = new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.7, depthWrite: false });
    const hexRing = (r0, r1, mat, x, y, z) => {
      const g = new T.RingGeometry(r0, r1, 6, 1, Math.PI / 6); g.rotateX(-Math.PI / 2);
      const m = new T.Mesh(g, mat); m.position.set(x, y, z); m.renderOrder = 1; scene.add(m); return m;
    };

    // ---------------------------------------------------------------- 12 座統計地標（放在島心，local 座標）
    const LAND = {
      "01"(b, c) { // 直方圖
        [3, 6, 9.5, 7, 4].forEach((h, i) => b.add(G.box(2.1, h, 3), i === 2 ? "#ff8a2b" : mix(c, "#ffffff", 0.15 + i * 0.1), -4.8 + i * 2.4, h / 2, 0));
        b.add(G.box(13.4, 0.5, 4), "#fff7e6", 0, 0.25, 0);
      },
      "02"(b, c) { // 天平
        b.add(G.cyl(3, 3.4, 0.8), "#fff7e6", 0, 0.4, 0).add(G.cyl(0.4, 0.6, 9), "#b98a4a", 0, 5, 0).add(G.ball(0.8), "#ffd21f", 0, 9.8, 0);
        b.add(G.box(11, 0.45, 0.6), "#b98a4a", 0, 9, 0, { rz: 0.12 });
        [[-5, 8.4, "#ff7fa8"], [5, 9.6, c]].forEach(([x, y, k]) => {
          [-1, 1].forEach((s) => b.add(G.cyl(0.08, 0.08, 4, 5), "#8a6a44", x + s * 0.8, y - 1.9, 0, { rz: s * 0.4 }));
          b.add(G.cyl(2, 1.4, 0.7), "#f0c34a", x, y - 3.9, 0).add(G.ball(1.1), k, x, y - 2.8, 0);
        });
      },
      "03"(b, c) { // 常態鐘形曲線
        const s = new T.Shape(); s.moveTo(-7, 0);
        for (let i = 0; i <= 28; i++) { const x = -7 + i / 2; s.lineTo(x, 0.4 + 9.6 * Math.exp(-x * x / 9)); }
        s.lineTo(7, 0); s.closePath();
        const g = new T.ExtrudeGeometry(s, { depth: 2.4, bevelEnabled: false }); g.translate(0, 0, -1.2);
        b.add(g, mix(c, "#ffffff", 0.35)); b.add(G.box(0.5, 11.5, 2.8), "#ff8a2b", 0, 5.7, 0);
        [-3, 3].forEach((x) => b.add(G.box(0.35, 4.6, 2.8), "#fff7e6", x, 2.3, 0)); b.add(G.box(15, 0.5, 4), "#fff7e6", 0, 0.25, 0);
      },
      "04"(b) { // 抽樣桶與樣本球
        b.add(G.cyl(4, 3.2, 4.4, 14), "#c98a4b", -2, 2.2, 0).add(G.cyl(4.2, 4.2, 0.5, 14), "#8e5c30", -2, 4.3, 0);
        for (let i = 0; i < 14; i++) { const a = i * 2.4, r = Math.sqrt(i / 14) * 3; b.add(G.ball(0.95, 8, 6), WALLS[i % 8], -2 + Math.cos(a) * r, 5.1 + (1 - r / 3) * 1.5, Math.sin(a) * r); }
        [[3.6, 0.9, 1.6], [5.6, 0.9, 1.6], [4.6, 2.5, 1.6], [4.6, 0.9, 3.2]].forEach(([x, y, z], i) => b.add(G.ball(0.95, 8, 6), WALLS[i + 1], x, y, z));
      },
      "05"(b, c) { // 套圈圈：區間套住真值
        b.add(G.cyl(3, 3.4, 0.8), "#fff7e6", 0, 0.4, 0).add(G.cyl(0.35, 0.35, 11), "#e8543f", 0, 5.5, 0).add(G.ball(0.9), "#ffd21f", 0, 11.3, 0);
        [2.4, 4.6, 6.8, 9].forEach((y, i) => { const w = 9 + (i % 2) * 2.5, x = [0.7, -0.9, 0.5, -0.3][i];
          b.add(G.box(w, 0.6, 0.6), i % 2 ? "#ffffff" : c, x, y, 0.5); [-1, 1].forEach((s) => b.add(G.box(0.5, 1.8, 0.9), i % 2 ? "#ffffff" : c, x + s * w / 2, y, 0.5)); });
      },
      "06"(b, c) { // 假設法庭
        b.add(G.box(12, 0.8, 7), "#fff7e6", 0, 0.4, 0).add(G.box(11, 0.7, 6), "#f3e4cb", 0, 1.1, 0).add(G.box(8.4, 5, 3.4), mix(c, "#ffffff", 0.35), 0, 3.9, -0.6);
        [-4.2, -1.4, 1.4, 4.2].forEach((x) => b.add(G.cyl(0.55, 0.65, 5), "#ffffff", x, 3.9, 2.1));
        b.add(G.box(11, 0.7, 6), "#fff7e6", 0, 6.7, 0).add(G.gable(11, 2.8, 6), c, 0, 7, 0).add(G.ball(0.8), "#ffd21f", 0, 10, 0);
      },
      "07"(b) { // 兩個獨立群組
        [[-3.9, 6.5, "#2f6be0"], [3.9, 9, "#ff8a2b"]].forEach(([x, h, k]) => {
          b.add(G.cyl(2.4, 2.7, h, 12), k, x, h / 2, 0).add(G.cyl(2.9, 2.9, 0.6, 12), "#fff7e6", x, h, 0).add(G.cone(2.8, 2.6, 12), mix(k, "#000000", 0.2), x, h + 1.6, 0);
          for (let i = 0; i < 3; i++) b.add(G.ball(0.7, 8, 6), mix(k, "#ffffff", 0.4), x - 1.5 + i * 1.5, 0.7, 3.4);
        });
        b.add(G.box(0.5, 4, 6), "#fff7e6", 0, 2, 0);
      },
      "08"(b, c) { // 前測—後測配對連線
        [-4.6, 4.6].forEach((x, i) => b.add(G.box(1.1, 10, 1.6), i ? c : "#2f6be0", x, 5, 0));
        [[2, 4.4], [3.9, 6], [5.6, 8.6], [7.6, 9]].forEach(([y1, y2], i) => { const L = Math.hypot(9.2, y2 - y1);
          b.add(G.box(L, 0.4, 0.4), "#fff7e6", 0, (y1 + y2) / 2, 0.9, { rz: Math.atan2(y2 - y1, 9.2) }).add(G.ball(0.85, 8, 6), WALLS[i], -4.6, y1, 1).add(G.ball(0.85, 8, 6), WALLS[i], 4.6, y2, 1); });
        b.add(G.box(12, 0.5, 4), "#fff7e6", 0, 0.25, 0);
      },
      "09"(b) { // 三座頒獎台高塔：比較三組以上
        [[-4.3, 5, "#20c997"], [0, 9, "#ff7fa8"], [4.3, 7, "#2f6be0"]].forEach(([x, h, k]) => b.add(G.box(3.8, h, 4.4), k, x, h / 2, 0).add(G.box(4.2, 0.6, 4.8), "#fff7e6", x, h, 0).add(G.cyl(0.12, 0.12, 3, 5), "#8a6a44", x, h + 1.7, 0).add(G.box(1.7, 1, 0.15), "#ffd21f", x + 0.9, h + 2.7, 0));
      },
      "10"(b, c) { // 列聯表方格
        b.add(G.box(11, 0.6, 9), "#fff7e6", 0, 0.3, 0);
        [[3, 6, 2], [7, 3.5, 5], [2, 4.5, 8]].forEach((r, j) => r.forEach((h, i) => b.add(G.box(2.7, h, 2.2), (i + j) % 2 ? "#ffd21f" : mix(c, "#ffffff", 0.25), -3.3 + i * 3.3, h / 2 + 0.5, -2.7 + j * 2.7)));
      },
      "11"(b, c) { // 散佈圖
        b.add(G.box(13, 10, 0.6), "#fffaf0", 0, 5.4, -1).add(G.box(13.4, 0.6, 1.2), c, 0, 0.5, -0.7).add(G.box(0.6, 10.4, 1.2), c, -6.4, 5.4, -0.7);
        [[-4.6, 2], [-3.4, 3.6], [-2.2, 2.8], [-0.9, 5], [0.4, 4.4], [1.6, 6.6], [2.8, 6], [4, 8.4], [5.2, 7.8]].forEach(([x, y], i) => b.add(G.ball(0.72, 8, 6), WALLS[i % 8], x, y, -0.2));
      },
      "12"(b, c) { // 迴歸線溜滑梯
        b.add(G.box(13, 0.5, 5), "#fff7e6", 0, 0.25, 0).add(G.box(14.2, 0.7, 2.6), "#ff8a2b", 0, 5, 0, { rz: 0.55 });
        [-1, 1].forEach((s) => b.add(G.box(14.2, 0.9, 0.3), "#fff7e6", 0, 5.4, s * 1.4, { rz: 0.55 }));
        b.add(G.box(1, 8, 2.2), c, 5.2, 4, 0).add(G.box(1, 4.6, 2.2), c, 0, 2.3, 0);
        [[-4.6, 4.6], [-2.4, 2.4], [-0.4, 7], [2.2, 4.4], [3.8, 9.4]].forEach(([x, y], i) => b.add(G.ball(0.8, 8, 6), WALLS[(i * 3) % 8], x, y, 2.2));
      }
    };

    // ---------------------------------------------------------------- 島嶼
    const ISL = new Map();
    const lampMatOff = new T.MeshPhongMaterial({ color: "#d9cfc2", flatShading: true });
    const lampMatOn = new T.MeshBasicMaterial({ color: "#ffe066" });
    const beamMat = new T.MeshBasicMaterial({ color: "#fff0a0", transparent: true, opacity: 0.3, depthWrite: false, side: T.DoubleSide });
    islands.forEach((isl, n) => {
      const x = isl.wx, z = isl.wz, mat = paint(), wmat = windowMat, b = Bag(), w = Bag();
      const hexCyl = (a, c, h) => new T.CylinderGeometry(a, c, h, 6);
      // 像切開蛋糕一樣的層次：岩石、沙、奶油邊、草地
      b.add(hexCyl(23, 18, 3.4), "#b98d5f", 0, -0.6, 0).add(hexCyl(24.6, 23, 1.8), "#e9c288", 0, 2, 0)
        .add(hexCyl(25.2, 25.2, 1), isl.color, 0, 3.3, 0).add(hexCyl(25.2, 25.2, 0.45), "#fff7e6", 0, 4, 0).add(hexCyl(24.2, 24.8, 0.4), "#a5d477", 0, 4.3, 0);
      const flat = (g, c, y) => { g.rotateX(-Math.PI / 2); b.add(g, c, 0, y, 0); };
      flat(new T.RingGeometry(17.8, 20.6, 40), "#f5e3bd", TOP + 0.06);
      flat(new T.CircleGeometry(8.2, 24), mix(isl.color, "#ffffff", 0.62), TOP + 0.08);
      // 樹與花
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 6 + (k * Math.PI) / 3, r = 22, tx = Math.cos(a) * r, tz = Math.sin(a) * r, s = 0.8 + rnd(n, k) * 0.45;
        b.add(G.cyl(0.3, 0.4, 1.6, 6), "#9a7248", tx, TOP + 0.8, tz);
        if (rnd(k, n) > 0.45) b.add(G.cone(1.5 * s, 3.6 * s, 7), ["#4f9e5c", "#5fb065", "#3f8c52"][k % 3], tx, TOP + 1.3 + 1.8 * s, tz);
        else b.add(G.ball(1.5 * s, 7, 6), rnd(n, k + 9) > 0.7 ? "#f59aa8" : ["#86c766", "#9bd36f"][k % 2], tx, TOP + 2.7, tz);
      }
      for (let k = 0; k < 14; k++) {
        const a = rnd(n + 3, k) * 6.28, r = 9.4 + rnd(k, n + 5) * 7.4, fx = Math.cos(a) * r, fz = Math.sin(a) * r;
        if (Math.abs(Math.abs(fx) - 10.5) < 4 && Math.abs(Math.abs(fz) - 8.5) < 4) continue;
        b.add(G.ball(0.36, 6, 5), WALLS[k % 8], fx, TOP + 0.4, fz);
      }
      // 4 棟指標建築：彩色小屋
      isl.items.forEach((it, i) => {
        const hx = it.wx - x, hz = it.wz - z, h = 4.6 + i * 0.5, wc = WALLS[(n * 3 + i * 2 + (i > 1 ? 1 : 0)) % 8], y = TOP;
        it.top = y + h + 3.4;
        b.add(G.box(5.6, h, 4.6), wc, hx, y + h / 2, hz).add(G.gable(6.4, 2.6, 5.6), ROOFS[(n + i) % 4], hx, y + h, hz)
          .add(G.box(0.8, 1.9, 0.8), "#fff7e6", hx + 1.6, y + h + 1.7, hz - 0.9)
          .add(G.box(1.7, 2.9, 0.2), "#ffffff", hx - 1.4, y + 1.45, hz + 2.35).add(G.box(1.25, 2.6, 0.26), mix(wc, "#000000", 0.42), hx - 1.4, y + 1.3, hz + 2.38)
          .add(G.box(1.9, 1.9, 0.2), "#ffffff", hx + 1.3, y + 2.6, hz + 2.35).add(G.box(2.1, 0.35, 0.6), "#6b4a2e", hx + 1.3, y + 1.5, hz + 2.6);
        [-1, 0, 1].forEach((k) => b.add(G.ball(0.3, 6, 5), WALLS[(k + i + 3) % 8], hx + 1.3 + k * 0.6, y + 1.85, hz + 2.65));
        w.add(G.box(1.4, 1.4, 0.26), "#ffffff", hx + 1.3, y + 2.6, hz + 2.38);
        addPick(G.box(7, h + 3.4, 6), it.wx, y + (h + 3) / 2, it.wz, { kind: "building", isl: isl.id, id: it.id });
      });
      // 地標
      const lb = Bag(); LAND[isl.id](lb, isl.color);
      const land = lb.mesh(mat); land.position.set(x, TOP + 0.1, z + 3); scene.add(land);
      // 燈塔
      const lx = 0, lz = -11.5;
      b.add(G.cyl(1.9, 2.4, 0.9, 12), "#fff7e6", lx, TOP + 0.45, lz);
      for (let k = 0; k < 4; k++) b.add(G.cyl(1.55 - k * 0.14, 1.69 - k * 0.14, 2.6, 12), k % 2 ? "#e8543f" : "#ffffff", lx, TOP + 2.2 + k * 2.6, lz);
      b.add(G.cyl(1.7, 1.7, 0.4, 12), "#4a403d", lx, TOP + 11.5, lz).add(G.cone(1.7, 1.7, 12), "#e8543f", lx, TOP + 14.4, lz);
      const lamp = new T.Mesh(G.cyl(0.95, 0.95, 1.9, 10), lampMatOff); lamp.position.set(x + lx, TOP + 12.6, z + lz); scene.add(lamp);
      const beam = new T.Group(); beam.position.copy(lamp.position);
      [0, Math.PI].forEach((ry) => { const g = new T.ConeGeometry(3, 26, 14, 1, true); g.translate(0, -13, 0); g.rotateZ(Math.PI / 2); g.rotateY(ry); beam.add(new T.Mesh(g, beamMat)); });
      beam.visible = false; scene.add(beam);

      const body = b.mesh(mat); body.position.set(x, 0, z); scene.add(body);
      const wm = w.mesh(wmat, false); wm.position.set(x, 0, z); scene.add(wm);
      hexRing(0.1, 33, shallowMat, x, 0.1, z);
      const foam = hexRing(26.4, 27.4, foamMat, x, 0.25, z);
      const gold = hexRing(25.6, 27.6, new T.MeshBasicMaterial({ color: "#ffd84a" }), x, 0.5, z); gold.visible = false;
      addPick(hexCyl(25, 25, 6), x, 2, z, { kind: "island", id: isl.id });
      addPick(G.box(13, 11, 6), x, TOP + 5, z + 3, { kind: "island", id: isl.id });
      ISL.set(isl.id, { isl, mat, lamp, beam, foam, gold, x, z });
    });

    // ---------------------------------------------------------------- 島與島之間的路線與木橋
    const NB = new Map(islands.map((a) => [a.id, islands.filter((b) => { const dq = b.q - a.q, dr = b.r - a.r; return a !== b && Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr)) === 1; }).map((b) => b.id)]));
    function hops(a, b) { // 廣度優先：找最少島數的走法
      const from = new Map([[a, null]]), q = [a];
      while (q.length) { const c = q.shift(); if (c === b) break; NB.get(c).forEach((n) => { if (!from.has(n)) { from.set(n, c); q.push(n); } }); }
      const out = []; for (let c = b; c != null; c = from.get(c)) out.unshift(c); return out;
    }
    const angTo = (a, b) => Math.atan2(ISL.get(b).z - ISL.get(a).z, ISL.get(b).x - ISL.get(a).x);
    const bridges = new Set(), bb = Bag();
    const lift = (k) => Math.sin(Math.PI * k) * 1.5;
    function bridge(a, b) {
      const key = [a, b].sort().join("-"); if (bridges.has(key)) return; bridges.add(key);
      const t = angTo(a, b), A = ISL.get(a), B = ISL.get(b), D = Math.hypot(B.x - A.x, B.z - A.z), L = D - EDGE * 2 + 2, N = Math.max(5, Math.round(L / 1.3));
      for (let i = 0; i <= N; i++) {
        const k = i / N, d = EDGE - 1 + k * L, px = A.x + Math.cos(t) * d, pz = A.z + Math.sin(t) * d, y = TOP + 0.05 + lift(k);
        bb.add(G.box(1.05, 0.35, 4.6), i % 2 ? "#c99a5b" : "#b98a4a", px, y, pz, { ry: -t });
        [-1, 1].forEach((s) => {
          const ox = -Math.sin(t) * s * 2.2, oz = Math.cos(t) * s * 2.2;
          if (i % 2 === 0) bb.add(G.cyl(0.16, 0.16, 1.8, 5), "#8a6238", px + ox, y + 0.9, pz + oz);
          bb.add(G.box(L / N + 0.15, 0.22, 0.22), "#fff7e6", px + ox, y + 1.8, pz + oz, { ry: -t });
        });
      }
      const m = D / 2; [-2, 2].forEach((s) => bb.add(G.cyl(0.4, 0.4, 6, 6), "#8a6238", A.x + Math.cos(t) * m - Math.sin(t) * s, 2.6, A.z + Math.sin(t) * m + Math.cos(t) * s));
    }
    function makePath(a, b, sa, sb) { // 沿環形步道走，再過橋；sa、sb 是起訖點在步道上的角度
      const H = hops(a, b), pts = [], push = (x, y, z) => pts.push(new T.Vector3(x, y, z));
      let ang = sa;
      const arc = (id, to) => {
        const I = ISL.get(id); let d = to - ang; d = Math.atan2(Math.sin(d), Math.cos(d));
        const n = Math.max(1, Math.ceil(Math.abs(d) / 0.14));
        for (let i = 0; i <= n; i++) { const t = ang + (d * i) / n; push(I.x + Math.cos(t) * RING, TOP + 0.1, I.z + Math.sin(t) * RING); }
        ang = to;
      };
      for (let i = 0; i < H.length - 1; i++) {
        bridge(H[i], H[i + 1]);
        const t = angTo(H[i], H[i + 1]), A = ISL.get(H[i]), B = ISL.get(H[i + 1]), D = Math.hypot(B.x - A.x, B.z - A.z), L = D - EDGE * 2 + 2;
        arc(H[i], t);
        for (let k = 0; k <= 8; k++) { const d = EDGE - 1 + (k / 8) * L; push(A.x + Math.cos(t) * d, TOP + 0.25 + lift(k / 8), A.z + Math.sin(t) * d); }
        ang = t + Math.PI;
      }
      arc(b, sb);
      const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
      return { pts, len, total: len[len.length - 1] };
    }
    const tA = new T.Vector3();
    function along(p, d, out) { // 取路線上距離 d 的位置；回傳行進方向
      let i = 1; while (i < p.len.length - 1 && p.len[i] < d) i++;
      const a = p.pts[i - 1], b = p.pts[i], s = p.len[i] - p.len[i - 1] || 1, k = Math.max(0, Math.min(1, (d - p.len[i - 1]) / s));
      out.lerpVectors(a, b, k); return Math.atan2(b.x - a.x, b.z - a.z);
    }

    // ---------------------------------------------------------------- 小人
    function person(o) {
      const g = new T.Group(), b = Bag(), skin = o.skin || "#f6c9a3", hair = o.hair || "#2e2620";
      b.add(G.cyl(1, 1.45, 2.5, 10), o.shirt, 0, 3, 0).add(G.cyl(1.47, 1.5, 0.25, 10), mix(o.shirt, "#ffffff", 0.5), 0, 1.85, 0);
      b.add(G.ball(1.45, 12, 10), skin, 0, 5.4, 0);
      b.add(new T.SphereGeometry(1.54, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 5.5, -0.13, { rx: -0.35 });
      [-1, 1].forEach((k) => b.add(G.ball(0.2, 6, 5), "#1d2327", k * 0.5, 5.4, 1.36).add(G.ball(0.25, 6, 5), "#ff9e8a", k * 0.86, 5.02, 1.14));
      if (o.style === "bun") b.add(G.ball(0.7, 8, 6), hair, 0, 7, -0.5);
      if (o.style === "pony") b.add(G.cone(0.5, 2, 6), hair, 0, 4.5, -1.75, { rx: Math.PI });
      if (o.style === "wild") for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; b.add(G.ball(0.55, 7, 5), hair, Math.cos(a) * 1.35, 5.9 - Math.max(0, Math.sin(a)) * -0.45, Math.sin(a) * 1.1 - 0.35); }
      if (o.beard) b.add(G.cone(0.9, 1.5, 8), o.beard, 0, 4.25, 0.95, { rx: Math.PI - 0.25 });
      if (o.glasses) { [-1, 1].forEach((k) => b.add(G.ring(0.36, 0.08), "#1d2327", k * 0.5, 5.4, 1.45)); b.add(G.box(0.35, 0.1, 0.1), "#1d2327", 0, 5.45, 1.5); }
      const hc = o.hatC || "#ffcf3d";
      if (o.hat === "straw") b.add(G.cyl(2.3, 2.3, 0.18, 14), "#e6c47a", 0, 6.5, 0).add(G.cyl(1, 1.3, 1, 12), "#d4b264", 0, 7, 0).add(G.cyl(1.32, 1.36, 0.3, 12), hc, 0, 6.72, 0);
      if (o.hat === "cap") b.add(new T.SphereGeometry(1.6, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), hc, 0, 5.95, 0).add(G.box(1.8, 0.18, 1.4), hc, 0, 6.05, 1.5);
      if (o.hat === "grad") b.add(G.cyl(1.35, 1.4, 0.7, 10), hc, 0, 6.6, 0).add(G.box(3.2, 0.22, 3.2), hc, 0, 7.05, 0, { ry: 0.4 }).add(G.ball(0.28, 6, 5), "#ffd21f", 0, 7.3, 0).add(G.cyl(0.07, 0.07, 1.3, 4), "#ffd21f", 1.35, 6.5, 0.6);
      if (o.hat === "crown") { b.add(G.cyl(1.35, 1.25, 0.6, 10), "#ffd21f", 0, 6.75, 0); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; b.add(G.cone(0.32, 0.8, 5), "#ffd21f", Math.cos(a) * 1.15, 7.35, Math.sin(a) * 1.15); } }
      if (o.pack) b.add(G.box(1.8, 2, 0.9), "#8a5a30", 0, 3.2, -1.4);
      if (o.scarf) b.add(G.ring(1, 0.3), o.scarf, 0, 4.1, 0, { rx: Math.PI / 2 });
      g.add(b.mesh(PAINT));
      const limb = (x, y, w, h, c, tip) => { const p = new T.Group(); p.position.set(x, y, 0); const q = Bag(); q.add(G.box(w, h, w), c, 0, -h / 2, 0); if (tip) q.add(G.ball(w * 0.62, 7, 5), tip, 0, -h, 0); p.add(q.mesh(PAINT)); g.add(p); return p; };
      const legs = [-1, 1].map((k) => limb(k * 0.6, 1.9, 0.75, 1.9, o.pants || "#3b4a5c"));
      const arms = [-1, 1].map((k) => limb(k * 1.4, 4, 0.6, 1.7, mix(o.shirt, "#000000", 0.08), skin));
      if (o.tool != null) {
        const t = Bag();
        [() => t.add(G.box(1.3, 1.6, 0.35), "#2f6be0", 0, 0, 0).add(G.box(1, 1.3, 0.4), "#ffffff", 0.1, 0, 0),
         () => t.add(G.box(1.8, 1.3, 0.25), "#3d4448", 0, 0.2, 0).add(G.box(0.3, 0.8, 0.3), "#ffd21f", -0.4, 0.2, 0.1).add(G.box(0.3, 1, 0.3), "#20c997", 0.1, 0.3, 0.1).add(G.box(0.3, 0.6, 0.3), "#ff7fa8", 0.55, 0.1, 0.1),
         () => t.add(G.box(0.55, 3.2, 0.2), "#ffd21f", 0, 0.6, 0),
         () => t.add(G.cyl(0.1, 0.1, 1.8, 5), "#8a6a44", 0, 0.4, 0).add(G.box(2.2, 0.16, 0.16), "#8a6a44", 0, 1.3, 0).add(G.cyl(0.5, 0.3, 0.3, 8), "#ffd21f", -1, 0.8, 0).add(G.cyl(0.5, 0.3, 0.3, 8), "#ffd21f", 1, 0.8, 0),
         () => t.add(G.cyl(0.16, 0.16, 2.6, 6), "#2d2828", 0, 0.7, 0).add(G.ball(0.3, 7, 5), "#ff3b3b", 0, 2.1, 0),
         () => t.add(G.box(2, 1.3, 0.3), "#a0703c", 0, 0.2, 0).add(G.ball(0.25, 6, 5), "#e8543f", -0.5, 0.4, 0.2).add(G.ball(0.25, 6, 5), "#ffd21f", 0.1, 0.4, 0.2).add(G.ball(0.25, 6, 5), "#20c997", 0.5, 0, 0.2)
        ][o.tool % 6]();
        const m = t.mesh(PAINT); m.position.set(1.7, 2.9, 1.35); g.add(m);
      }
      let cargo = null;
      if (o.cargo) {
        const c = Bag(); c.add(G.box(2.3, 1.8, 1.7), "#d9a15c", 0, 0, 0).add(G.box(0.4, 1.86, 1.76), o.cargo, 0, 0, 0).add(G.box(2.36, 0.35, 1.76), o.cargo, 0, 0.1, 0);
        cargo = c.mesh(PAINT); cargo.position.set(0, 3, 2.1); g.add(cargo);
      }
      scene.add(g);
      return { g, legs, arms, cargo };
    }
    function animate(p, phase, moving, carrying) {
      const s = moving ? Math.sin(phase) : 0;
      p.legs[0].rotation.x = s * 0.75; p.legs[1].rotation.x = -s * 0.75;
      p.arms[0].rotation.x = carrying ? -1.25 : -s * 0.65; p.arms[1].rotation.x = carrying ? -1.25 : s * 0.65;
      return moving ? Math.abs(Math.cos(phase)) * 0.35 : 0;
    }

    // 18 位研究員：送貨過去、空手回來
    const HAIR = ["#2e2620", "#5a3a22", "#1f2430", "#8a5a30", "#3b2a4a"], SKIN = ["#f6c9a3", "#e9b088", "#ffd9b8", "#c98b62"];
    const walkers = [];
    flows.forEach((f, i) => {
      const c = ISL.get(f.from).isl.color;
      const P = person({ shirt: WALLS[(i * 5 + 3) % 8], hair: HAIR[i % 5], skin: SKIN[i % 4], style: [null, "bun", "pony", null, "bun"][i % 5], hat: [null, "straw", null, "cap", null, "straw", "cap"][i % 7], hatC: c, glasses: i % 3 === 1, scarf: i % 4 === 2 ? c : null, cargo: c });
      const path = makePath(f.from, f.to, 1.2 + rnd(i, 1) * 1.6, 1.2 + rnd(i, 2) * 1.6);
      walkers.push({ id: "W-" + f.id, type: "researcher", flow: f, P, path, d: rnd(i, 7) * path.total, dir: rnd(i, 5) > 0.35 ? 1 : -1, v: 7.5 + rnd(i, 9) * 3, wait: 0 });
    });
    // 兩位導師沿 12 島巡迴
    const tour = islands.map((x) => x.id);
    const guide = (id, type, idx, look) => {
      const w = { id, type, idx, P: person(look), d: 0, v: 9, wait: 3, dir: 1 };
      w.next = () => { const n = (w.idx + 1) % tour.length; w.path = makePath(tour[w.idx], tour[n], 2.3, 2.3); w.d = 0; };
      w.next(); walkers.push(w);
    };
    guide("MENTOR-GAUSS", "gauss", 0, { shirt: "#e2703a", hair: "#f1ede4", style: "wild", hat: "grad", hatC: "#3a2a4a", scarf: "#ffffff" });
    guide("MENTOR-FISHER", "fisher", 5, { shirt: "#6b5b95", hair: "#d9d4ca", beard: "#efe9dc", glasses: true, hat: "crown" });
    walkers.forEach((w) => { w.pos = new T.Vector3(); w.hit = addPick(G.ball(3.6, 8, 6), 0, 4, 0, { kind: "walker", id: w.id, type: w.type, flow: w.flow && w.flow.id }, w.P.g); });
    islands.forEach((a) => NB.get(a.id).forEach((b) => bridge(a.id, b)));
    scene.add(bb.mesh(PAINT));

    // 使用者自己的研究員
    const me = { at: "01", pos: new T.Vector3(), path: null, d: 0, P: null, ang: 0.85, face: 0 };
    { const I = ISL.get(me.at); me.pos.set(I.x + Math.cos(me.ang) * RING, TOP + 0.1, I.z + Math.sin(me.ang) * RING); }
    function setCharacter(c) {
      if (me.P) { scene.remove(me.P.g); picks.splice(picks.indexOf(me.hit), 1); me.P.g.traverse((o) => o.geometry && o.geometry.dispose()); }
      me.P = person({ shirt: c.color, tool: c.tool, hat: ["straw", "cap", "grad", "straw", "cap", "grad"][c.role % 6], hatC: mix(c.color, "#ffffff", 0.35), glasses: c.role % 2 === 1, pack: true, hair: "#3b2a20" });
      me.hit = addPick(G.ball(3.8, 8, 6), 0, 4, 0, { kind: "me" }, me.P.g);
    }
    function moveMe(id) {
      if (me.path) { me.at = me.dest; me.path = null; const I = ISL.get(me.at); me.pos.set(I.x + Math.cos(me.ang) * RING, TOP + 0.1, I.z + Math.sin(me.ang) * RING); }
      if (id === me.at) return;
      me.path = makePath(me.at, id, me.ang, me.ang); me.dest = id; me.d = RM ? me.path.total : 0;
    }

    // ---------------------------------------------------------------- 知識線（空中弧線＋流動光點）
    const lineG = new T.Group(); scene.add(lineG);
    const beads = new T.InstancedMesh(G.ball(0.8, 8, 6), new T.MeshBasicMaterial({ color: "#ffffff" }), flows.length * 2); beads.frustumCulled = false; lineG.add(beads);
    const lines = flows.map((f) => {
      const a = ISL.get(f.from), b = ISL.get(f.to), D = Math.hypot(a.x - b.x, a.z - b.z);
      const cv = new T.QuadraticBezierCurve3(new T.Vector3(a.x, 19, a.z), new T.Vector3((a.x + b.x) / 2, 24 + D * 0.22, (a.z + b.z) / 2), new T.Vector3(b.x, 19, b.z));
      const m = new T.Mesh(new T.TubeGeometry(cv, 28, 0.32, 6), new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.3, depthWrite: false }));
      lineG.add(m); return { f, cv, m, D };
    });

    // ---------------------------------------------------------------- 帆船與雲
    const boats = [0, 1, 2, 3, 4].map((i) => {
      const b = Bag(), g = new T.Group();
      b.add(G.box(3, 1.6, 8), "#fffdf6", 0, 0.8, 0).add(G.cone(1.6, 3, 4), "#fffdf6", 0, 0.8, 5.2, { rx: Math.PI / 2, ry: 0 }).add(G.box(3.1, 0.5, 8.1), WALLS[i], 0, 1.4, 0).add(G.cyl(0.18, 0.18, 10, 5), "#8a6a44", 0, 6, 0);
      const s = new T.Shape(); s.moveTo(0, 0); s.lineTo(-4.4, 0); s.lineTo(0, 8); s.closePath();
      const sg = new T.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: false }); b.add(sg, WALLS[(i + 2) % 8], 0.1, 2.8, -0.3, { ry: -Math.PI / 2 });
      g.add(b.mesh(PAINT)); g.scale.setScalar(1.4); scene.add(g); return { g, a: i * 1.26, r: 1 + (i % 3) * 0.1, v: 0.012 + (i % 2) * 0.006 };
    });
    const cloudMat = new T.MeshLambertMaterial({ color: "#ffffff", transparent: true, opacity: 0.9 });
    const clouds = [[-150, -70, 40], [120, -115, 46], [165, 45, 38], [-165, 85, 44]].map(([x, z, y], k) => {
      const g = new T.Group();
      for (let i = 0; i < 5; i++) { const m = new T.Mesh(G.ball(7 + rnd(i, k) * 5, 8, 6), cloudMat); m.position.set((i - 2) * 8, rnd(k, i) * 4, rnd(i + 2, k) * 8); m.scale.y = 0.6; g.add(m); }
      g.position.set(x, y, z); scene.add(g); return g;
    });
    // 選取箭頭
    const arrow = new T.Mesh(G.cone(1.5, 3, 4), new T.MeshPhongMaterial({ color: "#ff6a3d", emissive: "#a02a00", emissiveIntensity: 0.3, flatShading: true })); arrow.rotation.x = Math.PI; arrow.visible = false; scene.add(arrow);

    // ---------------------------------------------------------------- 時段
    const TIMES = {
      dawn: { bg: "#f6cdb8", sea: "#7fb9c4", shal: "#cdeede", hemi: 0.56, sun: 0.52, sc: "#ffc09a", win: 0.25 },
      day: { bg: "#95d4e2", sea: "#5fc0d2", shal: "#b0ebe2", hemi: 0.68, sun: 0.58, sc: "#ffe2b8", win: 0 },
      dusk: { bg: "#e39a78", sea: "#5d8ba0", shal: "#9cc4c4", hemi: 0.46, sun: 0.6, sc: "#ff9a5c", win: 0.8 },
      night: { bg: "#15242f", sea: "#1d3f52", shal: "#2f6a78", hemi: 0.4, sun: 0.28, sc: "#9db8ff", win: 1.1 }
    };
    function setTime(t) {
      const p = TIMES[t] || TIMES.day;
      scene.background.set(p.bg); scene.fog.color.set(p.bg); seaMat.color.set(p.sea); shallowMat.color.set(p.shal);
      hemi.intensity = p.hemi; sun.intensity = p.sun; sun.color.set(p.sc); windowMat.emissiveIntensity = p.win;
      beamMat.opacity = t === "night" ? 0.42 : t === "dusk" ? 0.34 : 0.2; foamMat.opacity = t === "night" ? 0.3 : 0.7;
      cloudMat.color.set(t === "night" ? "#50687a" : t === "day" ? "#ffffff" : "#ffe9dc");
    }

    // ---------------------------------------------------------------- 鏡頭
    const HOME = { x: 0, z: 22, yaw: 0, pitch: 0.92 };
    const cam = { x: HOME.x, z: HOME.z, yaw: HOME.yaw, pitch: HOME.pitch, dist: 520, shift: 0, sy: 0 };
    const tgt = Object.assign({}, cam);
    let W = 1, H = 1, bird = false, isHome = true;
    const fitDist = (span = 205) => Math.max(262 / (2 * Math.tan((FOV * Math.PI) / 360) * camera.aspect), (span * H) / Math.max(180, H - 250) / (2 * Math.tan((FOV * Math.PI) / 360)));
    function resize() {
      W = Math.max(1, stage.clientWidth); H = Math.max(1, stage.clientHeight);
      renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
      if (isHome) { tgt.dist = fitDist(); }
    }
    function home() { Object.assign(tgt, HOME, { dist: fitDist() }); isHome = true; }
    function focus(x, z, dist, pitch) { tgt.x = x; tgt.z = z; tgt.dist = dist * (W / H < 0.8 ? 1.35 : 1); tgt.pitch = pitch || 0.72; tgt.yaw = Math.round(tgt.yaw / 6.2832) * 6.2832; isHome = false; }
    function setShift(px, py) { tgt.shift = px; tgt.sy = py || 0; }
    const clampT = () => { tgt.x = Math.max(-130, Math.min(130, tgt.x)); tgt.z = Math.max(-100, Math.min(150, tgt.z)); tgt.dist = Math.max(70, Math.min(fitDist() * 1.35, tgt.dist)); tgt.pitch = Math.max(0.4, Math.min(1.45, tgt.pitch)); };

    // 拖曳移動、右鍵／Shift 旋轉、滾輪或兩指縮放、點擊選取
    const ptr = new Map(); let moved = 0, pinch = null;
    const pan = (dx, dy) => { const k = (2 * Math.tan((FOV * Math.PI) / 360) * cam.dist) / H, c = Math.cos(cam.yaw), s = Math.sin(cam.yaw), fy = dy / Math.sin(cam.pitch); tgt.x -= (dx * c + fy * s) * k; tgt.z -= (-dx * s + fy * c) * k; isHome = false; clampT(); };
    const rot = (dx, dy) => { tgt.yaw -= dx * 0.006; tgt.pitch += dy * 0.005; isHome = false; clampT(); };
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); if (ptr.size === 1) moved = 0; pinch = null; });
    canvas.addEventListener("pointermove", (e) => {
      const p = ptr.get(e.pointerId);
      if (!p) { if (e.pointerType === "mouse") canvas.style.cursor = hit(e) ? "pointer" : "grab"; return; }
      const dx = e.clientX - p[0], dy = e.clientY - p[1]; ptr.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
      if (ptr.size === 1) { if (moved < 5) return; if (e.shiftKey || e.ctrlKey || e.buttons === 2) rot(dx, dy); else pan(dx, dy); return; }
      const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), an = Math.atan2(b[1] - a[1], b[0] - a[0]);
      moved = 99;
      if (pinch) { tgt.dist *= pinch.d / Math.max(20, d); let t = an - pinch.an; t = Math.atan2(Math.sin(t), Math.cos(t)); tgt.yaw += t; pan(dx / 2, dy / 2); }
      pinch = { d, an };
    });
    const up = (e) => { const had = ptr.delete(e.pointerId); pinch = null; if (had && e.type === "pointerup" && moved < 6 && e.button === 0) { const h = hit(e); if (h) onPick(h); } };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); tgt.dist *= Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022); isHome = false; clampT(); }, { passive: false });
    const ray = new T.Raycaster(), m2 = new T.Vector2();
    function hit(e) {
      const r = canvas.getBoundingClientRect(); m2.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
      ray.setFromCamera(m2, camera); const L = ray.intersectObjects(picks, false); return L.length ? L[0].object.userData : null;
    }

    // ---------------------------------------------------------------- 對外狀態
    const st = { paused: RM, cargo: true, flows: true };
    const setPaused = (v) => { st.paused = v; };
    const setCargo = (v) => { st.cargo = v; };
    const setFlows = (v) => { lineG.visible = v; };
    const setBird = (v) => { bird = v; if (v) { tgt.x = HOME.x; tgt.z = HOME.z; tgt.dist = fitDist(258); isHome = false; } };
    function sync(s) { // s: { lit:Set, matched(isl), selected, building, flow }
      ISL.forEach((I, id) => {
        const lit = s.lit.has(id), ok = s.matched(I.isl);
        I.lamp.material = lit ? lampMatOn : lampMatOff; I.beam.visible = lit; I.gold.visible = lit; I.foam.visible = !lit;
        I.mat.transparent = !ok; I.mat.opacity = ok ? 1 : 0.3; I.mat.needsUpdate = true;
      });
      lines.forEach((L) => {
        const rel = s.flow ? s.flow === L.f.id : s.selected && (L.f.from === s.selected || L.f.to === s.selected), both = s.lit.has(L.f.from) && s.lit.has(L.f.to);
        L.m.material.color.set(rel ? "#ff7a3d" : both ? "#ffd84a" : "#ffffff"); L.m.material.opacity = s.flow ? (rel ? 0.95 : 0) : s.building ? 0 : s.selected ? (rel ? 0.7 : 0) : both ? 0.9 : 0.6; L.m.visible = L.m.material.opacity > 0;
      });
      let a = null;
      if (s.building) islands.forEach((i) => i.items.forEach((it) => { if (it.id === s.building) a = it; }));
      arrow.visible = !!a; if (a) arrow.userData.at = [a.wx, a.top + 3.2, a.wz];
    }
    const v3 = new T.Vector3();
    function project(x, y, z) { v3.set(x, y, z).project(camera); return v3.z > 1 ? null : { x: (v3.x + 1) * 0.5 * W, y: (1 - v3.y) * 0.5 * H }; }

    // ---------------------------------------------------------------- 主迴圈
    let last = 0, tm = 0, first = true; const o3 = new T.Object3D(), bp = new T.Vector3();
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
      if (!st.paused) tm += dt;
      const e = RM || first ? 1 : 1 - Math.exp(-dt * 5.5); first = false;
      ["x", "z", "yaw", "dist", "shift", "sy"].forEach((k) => { cam[k] += (tgt[k] - cam[k]) * e; });
      cam.pitch += ((bird ? 1.42 : tgt.pitch) - cam.pitch) * e;
      const cp = Math.cos(cam.pitch) * cam.dist;
      camera.position.set(cam.x + Math.sin(cam.yaw) * cp, Math.sin(cam.pitch) * cam.dist + 4, cam.z + Math.cos(cam.yaw) * cp);
      camera.lookAt(cam.x, 4, cam.z);
      camera.setViewOffset(W, H, -cam.shift, -cam.sy, W, H);
      camera.updateMatrixWorld();

      if (!st.paused) {
        const p = seaGeo.attributes.position;
        for (let i = 0; i < p.count; i++) p.array[i * 3 + 1] = Math.sin(sea0[i * 3] * 0.05 + tm * 0.9) * 0.45 + Math.cos(sea0[i * 3 + 2] * 0.06 + tm * 0.7) * 0.45;
        p.needsUpdate = true;
        const ex = Math.max(1, W / H);
        boats.forEach((b) => { b.a += b.v * dt; b.g.position.set(Math.cos(b.a) * 128 * Math.min(1.35, ex) * b.r, Math.sin(tm + b.a * 3) * 0.3, 22 + Math.sin(b.a) * 122 * b.r); b.g.rotation.y = -b.a; });
        clouds.forEach((c, i) => { c.position.x += dt * (1.2 + i * 0.3); if (c.position.x > 210) c.position.x = -210; });
      }
      const big = Math.max(1, Math.min(1.75, cam.dist / 230)); // 看遠景時小人放大，才看得清楚
      walkers.forEach((w, i) => {
        let moving = !st.paused && w.wait <= 0;
        if (!st.paused) {
          if (w.wait > 0) { w.wait -= dt; if (w.wait <= 0 && w.type !== "researcher" && w.d >= w.path.total) { w.idx = (w.idx + 1) % tour.length; w.next(); } }
          else {
            w.d += w.v * dt * w.dir;
            if (w.d >= w.path.total || w.d <= 0) {
              w.d = Math.max(0, Math.min(w.path.total, w.d));
              if (w.type === "researcher") { w.wait = 1.6; opt.onTrip(w.flow, w.dir > 0 ? "arrive" : "depart"); w.dir *= -1; } else w.wait = 7;
            }
          }
        }
        let f = along(w.path, w.d, w.pos); if (w.dir < 0) f += Math.PI;
        const off = w.type === "researcher" ? 1.1 : 0; w.pos.x += -Math.cos(f) * off; w.pos.z += Math.sin(f) * off;
        const carry = !!w.P.cargo && st.cargo && w.dir > 0; if (w.P.cargo) w.P.cargo.visible = carry;
        const hop = animate(w.P, tm * 9 + i, moving, carry);
        const g = w.P.g; g.position.set(w.pos.x, w.pos.y + hop, w.pos.z); g.scale.setScalar(0.8 * big);
        const want = w.wait > 0 && w.type !== "researcher" ? 0 : f; let d = want - g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); g.rotation.y += d * Math.min(1, dt * 9);
      });
      if (me.P) {
        let f = me.face, mv = false;
        if (me.path) { me.d += 48 * dt; f = along(me.path, Math.min(me.d, me.path.total), me.pos); mv = true; if (me.d >= me.path.total) { me.at = me.dest; me.path = null; f = 0; mv = false; } }
        const hop = animate(me.P, now * 0.018, mv, false), g = me.P.g; if (!mv) f = 0;
        g.position.set(me.pos.x, me.pos.y + hop, me.pos.z + 0.4); g.scale.setScalar(0.98 * big);
        let d = f - g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); g.rotation.y += d * Math.min(1, dt * 10);
      }
      ISL.forEach((I) => { if (I.beam.visible) I.beam.rotation.y = tm * 0.8 + I.x; });
      if (arrow.visible) { const a = arrow.userData.at; arrow.position.set(a[0], a[1] + Math.sin(now * 0.004) * 0.7, a[2]); arrow.rotation.y = now * 0.002; }
      if (lineG.visible) { lines.forEach((L, i) => { for (let k = 0; k < 2; k++) { L.cv.getPoint((tm * 14 / L.D + k * 0.5 + i * 0.13) % 1, bp); o3.position.copy(bp); o3.scale.setScalar(L.m.material.opacity < 0.2 ? 0.01 : 1); o3.updateMatrix(); beads.setMatrixAt(i * 2 + k, o3.matrix); } }); beads.instanceMatrix.needsUpdate = true; }
      renderer.render(scene, camera);
      opt.onFrame({ project, dist: cam.dist, px: H / (2 * Math.tan((FOV * Math.PI) / 360) * cam.dist), big });
      requestAnimationFrame(frame);
    }
    window.addEventListener("resize", resize);
    if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
    resize(); home(); setTime("day");
    return { start: () => requestAnimationFrame(frame), walkers, me, setCharacter, moveMe, sync, setTime, setPaused, setCargo, setFlows, setBird, focus, home, setShift, project, get paused() { return st.paused; }, renderer, cam, tgt };
  };
})();
