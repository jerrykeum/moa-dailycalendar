/* ================================================================
   모아 (MOA) · 둘이 모은 하루
   ─────────────────────────────────────────────
   ★ 아래 두 가지만 채우면 바로 동작합니다.
   1) FIREBASE_CONFIG : Firebase 콘솔 > 프로젝트 설정 > 웹 앱 구성 값
   2) KAKAO_JS_KEY    : 카카오 개발자 > 앱 키 > JavaScript 키 (장소 기능용, 선택)
================================================================ */
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDFrtnlAQ80dnB9Ogla6G-aSNqCGFpON68",
  authDomain: "moa-dailycalendar.firebaseapp.com",
  projectId: "moa-dailycalendar",
  storageBucket: "moa-dailycalendar.firebasestorage.app",
  messagingSenderId: "211674619509",
  appId: "1:211674619509:web:ff97d1916be597e225a23c"
};
const KAKAO_JS_KEY = "f26efeffe86d49ab96b28b082489ac40"; // 예: "1a2b3c4d..." (없으면 장소 기능만 비활성화)

/* ---------------- 상수 ---------------- */
const CATS = [
  { e: "🎬", n: "영화" }, { e: "📚", n: "책" }, { e: "🎵", n: "음악" },
  { e: "🍽️", n: "맛집" }, { e: "☕", n: "카페" }, { e: "✈️", n: "여행" },
  { e: "📺", n: "TV" }, { e: "🌿", n: "일상" }, { e: "🎮", n: "취미" },
  { e: "📅", n: "일정" }, { e: "✨", n: "기타" }
];
const MOODS = [
  { e: "🥰", t: "설렘" }, { e: "😄", t: "행복" }, { e: "🙂", t: "평온" },
  { e: "😐", t: "그럭저럭" }, { e: "😴", t: "피곤" }, { e: "😢", t: "우울" },
  { e: "😠", t: "화남" }, { e: "🤒", t: "아픔" }
];
const EMOJIS = ["🐰", "🐻", "🐱", "🐶", "🦊", "🐹", "🐧", "🦁", "🐥", "🐢"];

/* ---------------- 유틸 ---------------- */
const $ = (s, p = document) => p.querySelector(s);
const $$ = (s, p = document) => [...p.querySelectorAll(s)];
const pad = n => String(n).padStart(2, "0");
const dstr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dstr(new Date());
const esc = s => (s ?? "").toString().replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDateKo = ds => { const [y, m, d] = ds.split("-").map(Number); const w = "일월화수목금토"[new Date(y, m - 1, d).getDay()]; return `${m}월 ${d}일 (${w})`; };
const fmtTime = ts => { const d = new Date(ts); return `${d.getHours() < 12 ? "오전" : "오후"} ${d.getHours() % 12 || 12}:${pad(d.getMinutes())}`; };
const catOf = n => CATS.find(c => c.n === n) || CATS[CATS.length - 1];
const stars = (r, cls = "") => `<span class="stars ${cls}"><span>★★★★★</span><span class="on" style="width:${(r / 5) * 100}%">★★★★★</span></span>`;

let toastTimer;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 2200);
}
function openModal(html) {
  $("#modalBox").innerHTML = html; $("#modal").classList.add("on");
}
function closeModal() { $("#modal").classList.remove("on"); }
$("#modal .bg").addEventListener("click", closeModal);
function confirmBox(msg, onOk, okText = "삭제") {
  openModal(`<h3>확인</h3><p style="margin:6px 0 18px;color:var(--sub)">${esc(msg)}</p>
    <div style="display:flex;gap:8px">
      <button class="btn ghost" style="flex:1" id="cfNo">취소</button>
      <button class="btn" style="flex:1;background:var(--rose)" id="cfOk">${okText}</button>
    </div>`);
  $("#cfNo").onclick = closeModal;
  $("#cfOk").onclick = () => { closeModal(); onOk(); };
}

/* 이미지 압축 (파일/데이터URL → JPEG dataURL) */
function compress(src, maxW, q) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, maxW / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
      const cx = cv.getContext("2d");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
      cx.drawImage(img, 0, 0, cv.width, cv.height);
      res(cv.toDataURL("image/jpeg", q));
    };
    img.onerror = rej;
    if (typeof src === "string") img.src = src;
    else { const r = new FileReader(); r.onload = e => (img.src = e.target.result); r.onerror = rej; r.readAsDataURL(src); }
  });
}

/* ---------------- 전역 상태 ---------------- */
let db, coupleRef;
let profile = null;            // {code, uid, name, emoji}
let members = {};              // {a:{name,emoji}, b:{...}}
let records = [];              // 전체 기록
let byDate = {};               // date -> records[]
let collections = [];
let moods = {};                // `${date}_${uid}` -> mood doc
let mainChat = [];
let unsubs = [];
const otherUid = () => (profile.uid === "a" ? "b" : "a");
const memberOf = uid => members[uid] || { name: uid === "a" ? "A" : "B", emoji: "🙂" };

/* ---------------- 부팅 ---------------- */
function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (!FIREBASE_CONFIG.apiKey) { $("#setup").classList.remove("hide"); return; }
  firebase.initializeApp(FIREBASE_CONFIG);
  db = firebase.firestore();
  try { profile = JSON.parse(localStorage.getItem("moa_profile") || "null"); } catch (e) { profile = null; }
  if (profile && profile.code && profile.uid) start();
  else initOnboard();
}

/* ---------------- 온보딩 ---------------- */
let obEmoji = EMOJIS[0];
function initOnboard() {
  $("#onboard").classList.remove("hide");
  const grid = $("#obEmoji");
  grid.innerHTML = EMOJIS.map(e => `<button data-e="${e}" ${e === obEmoji ? 'class="on"' : ""}>${e}</button>`).join("");
  grid.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    obEmoji = b.dataset.e;
    $$("button", grid).forEach(x => x.classList.toggle("on", x === b));
  };
  $("#obJoinBtn").onclick = () => { $("#obJoinBox").classList.toggle("hide"); $("#obCode").focus(); };
  $("#obCreate").onclick = createSpace;
  $("#obJoinGo").onclick = joinSpace;
}
function obName() {
  const n = $("#obName").value.trim();
  if (!n) { toast("이름을 입력해주세요"); return null; }
  return n;
}
async function createSpace() {
  const name = obName(); if (!name) return;
  const btn = $("#obCreate"); btn.disabled = true;
  try {
    let code;
    for (let i = 0; i < 5; i++) {
      code = Array.from({ length: 6 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 31)]).join("");
      const s = await db.collection("couples").doc(code).get();
      if (!s.exists) break;
    }
    await db.collection("couples").doc(code).set({
      members: { a: { name, emoji: obEmoji } },
      createdAt: Date.now()
    });
    profile = { code, uid: "a", name, emoji: obEmoji };
    localStorage.setItem("moa_profile", JSON.stringify(profile));
    $("#obStep1").classList.add("hide");
    $("#obDoneCode").textContent = code;
    $("#obDone").classList.remove("hide");
    $("#obStart").onclick = () => { $("#onboard").classList.add("hide"); start(); };
  } catch (e) { console.error(e); toast("생성에 실패했어요. 네트워크/설정을 확인해주세요"); btn.disabled = false; }
}
async function joinSpace() {
  const name = obName(); if (!name) return;
  const code = $("#obCode").value.trim().toUpperCase();
  if (code.length !== 6) { toast("6자리 코드를 입력해주세요"); return; }
  try {
    const ref = db.collection("couples").doc(code);
    const s = await ref.get();
    if (!s.exists) { toast("코드를 찾을 수 없어요"); return; }
    const m = s.data().members || {};
    let uid;
    if (!m.b) uid = "b";
    else if (!m.a) uid = "a";
    else { toast("이미 두 명이 사용 중인 공간이에요"); return; }
    await ref.set({ members: { [uid]: { name, emoji: obEmoji } } }, { merge: true });
    profile = { code, uid, name, emoji: obEmoji };
    localStorage.setItem("moa_profile", JSON.stringify(profile));
    $("#onboard").classList.add("hide");
    start();
  } catch (e) { console.error(e); toast("참여에 실패했어요"); }
}

/* ---------------- 시작 & 리스너 ---------------- */
function start() {
  $("#app").classList.remove("hide");
  $("#tabbar").classList.remove("hide");
  coupleRef = db.collection("couples").doc(profile.code);
  loadKakao();

  unsubs.push(coupleRef.onSnapshot(s => {
    members = (s.data() || {}).members || {};
    renderUs(); renderMood(); renderCollections();
  }));
  unsubs.push(coupleRef.collection("records").onSnapshot(s => {
    records = s.docs.map(d => ({ id: d.id, ...d.data() }));
    records.sort((x, y) => (x.date === y.date ? (x.ts || 0) - (y.ts || 0) : x.date < y.date ? -1 : 1));
    byDate = {};
    records.forEach(r => { (byDate[r.date] = byDate[r.date] || []).push(r); });
    renderCalendar(); renderUs(); renderCollections();
    if (openDayDate) renderDayList(openDayDate);
    if (openRecordId) { const r = records.find(x => x.id === openRecordId); if (r) renderDetail(r); }
  }));
  unsubs.push(coupleRef.collection("collections").onSnapshot(s => {
    collections = s.docs.map(d => ({ id: d.id, ...d.data() }));
    collections.sort((x, y) => (y.ts || 0) - (x.ts || 0));
    renderCollections();
    if (openColId) renderColPage();
  }));
  unsubs.push(coupleRef.collection("moods").onSnapshot(s => {
    moods = {};
    s.docs.forEach(d => (moods[d.id] = { id: d.id, ...d.data() }));
    renderMood();
    if ($("#histPage").classList.contains("on")) renderHist();
  }));
  unsubs.push(coupleRef.collection("chats").where("room", "==", "main").onSnapshot(s => {
    mainChat = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((x, y) => (x.ts || 0) - (y.ts || 0));
    renderHeartChat();
  }));

  initTabs(); initCalendar(); initHeart(); initEditor(); initDetail(); initCollections(); initUs();
}

/* ---------------- 탭 ---------------- */
function initTabs() {
  $("#tabbar").addEventListener("click", e => {
    const b = e.target.closest("button[data-view]"); if (!b) return;
    $$("#tabbar button").forEach(x => x.classList.toggle("on", x === b));
    $$(".view").forEach(v => v.classList.toggle("on", v.id === "view-" + b.dataset.view));
    $("#fab").style.display = b.dataset.view === "cal" ? "flex" : "none";
    if (b.dataset.view === "heart") scrollChatBottom();
  });
}

/* ---------------- 캘린더 ---------------- */
let calY, calM; // calM: 0-11
function initCalendar() {
  const n = new Date(); calY = n.getFullYear(); calM = n.getMonth();
  $("#calPrev").onclick = () => { calM--; if (calM < 0) { calM = 11; calY--; } renderCalendar(); };
  $("#calNext").onclick = () => { calM++; if (calM > 11) { calM = 0; calY++; } renderCalendar(); };
  $("#calToday").onclick = () => { const t = new Date(); calY = t.getFullYear(); calM = t.getMonth(); renderCalendar(); };
  $("#calGrid").addEventListener("click", e => {
    const c = e.target.closest(".cell[data-d]"); if (c) openDay(c.dataset.d);
  });
  $("#fab").onclick = () => openEditor({ date: todayStr() });
  setInterval(() => $("#calGrid").classList.toggle("flip"), 3500);
  renderCalendar();
}
function renderCalendar() {
  if (calY === undefined) return;
  $("#calTitle").innerHTML = `${calY}년 ${calM + 1}월<small></small>`;
  const first = new Date(calY, calM, 1);
  const days = new Date(calY, calM + 1, 0).getDate();
  const lead = first.getDay();
  const today = todayStr();
  let html = "";
  for (let i = 0; i < lead; i++) html += `<div class="cell out"></div>`;
  for (let d = 1; d <= days; d++) {
    const ds = `${calY}-${pad(calM + 1)}-${pad(d)}`;
    const recs = byDate[ds] || [];
    const ra = recs.find(r => r.uid === "a" && r.thumb);
    const rb = recs.find(r => r.uid === "b" && r.thumb);
    let inner = "", cls = "cell";
    if (ds === today) cls += " today";
    if (ra && rb) {
      cls += " hasph dual";
      inner = `<img class="pA" src="${ra.thumb}" alt=""><img class="pB" src="${rb.thumb}" alt="">`;
    } else if (ra || rb) {
      cls += " hasph";
      inner = `<img class="pA" src="${(ra || rb).thumb}" alt="">`;
    } else if (recs.length) {
      inner = `<span class="cellemo">${catOf(recs[0].category).e}</span>`;
    }
    const dots = recs.length
      ? `<div class="dots">${recs.some(r => r.uid === "a") ? '<i class="a"></i>' : ""}${recs.some(r => r.uid === "b") ? '<i class="b"></i>' : ""}</div>` : "";
    html += `<div class="${cls}" data-d="${ds}"><span class="dnum">${d}</span>${inner}${dots}</div>`;
  }
  $("#calGrid").innerHTML = html;
}

/* ---------------- 하루 바텀시트 ---------------- */
let openDayDate = null;
function openDay(ds) {
  openDayDate = ds;
  $("#dayTitle").textContent = fmtDateKo(ds);
  renderDayList(ds);
  $("#sheetBg").classList.add("on"); $("#daySheet").classList.add("on");
}
function closeDay() {
  openDayDate = null;
  $("#sheetBg").classList.remove("on"); $("#daySheet").classList.remove("on");
}
$("#sheetBg").addEventListener("click", closeDay);
$("#dayAdd").addEventListener("click", () => { const d = openDayDate; closeDay(); openEditor({ date: d }); });
function renderDayList(ds) {
  const recs = byDate[ds] || [];
  $("#dayList").innerHTML = recs.length
    ? recs.map(r => recCard(r)).join("")
    : `<div class="empty"><div class="big">🕊️</div>아직 이 날의 기록이 없어요</div>`;
  $$("#dayList .rec-card").forEach(el => (el.onclick = () => { closeDay(); openDetail(el.dataset.id); }));
}
function recCard(r) {
  const m = memberOf(r.uid), c = catOf(r.category);
  return `<div class="rec-card" data-id="${r.id}">
    <div class="th">${r.thumb ? `<img src="${r.thumb}" alt="">` : c.e}</div>
    <div class="bd">
      <div class="ttl">${esc(r.title) || c.n}</div>
      <div class="meta">
        <span class="chip ${r.uid}">${m.emoji} ${esc(m.name)}</span>
        <span>${c.e} ${c.n}</span>
        ${r.rating ? `${stars(r.rating)}<b style="color:var(--gold)">${r.rating.toFixed(1)}</b>` : ""}
      </div>
    </div></div>`;
}

/* ---------------- 기록 상세 ---------------- */
let openRecordId = null, detailPhotos = [], detailFeedMode = "comment";
let detailComments = [], detailChats = [], detailUnsubs = [];
function initDetail() {
  $("#dBack").onclick = closeDetail;
  $("#dBookmark").onclick = () => openRecordId && openPicker(openRecordId);
  $("#dMore").onclick = () => { const r = records.find(x => x.id === openRecordId); if (r) recordMenu(r); };
  $("#dSend").onclick = sendDetailMsg;
  $("#viewer").addEventListener("click", () => $("#viewer").classList.remove("on"));
}
function openDetail(id) {
  openRecordId = id;
  const r = records.find(x => x.id === id); if (!r) return;
  detailFeedMode = "comment"; detailPhotos = []; detailComments = []; detailChats = [];
  renderDetail(r);
  $("#detail").classList.add("on");
  // 사진 + 피드 구독
  coupleRef.collection("photos").where("recordId", "==", id).get().then(s => {
    detailPhotos = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((x, y) => (x.order || 0) - (y.order || 0));
    const cur = records.find(x => x.id === openRecordId);
    if (cur && openRecordId === id) renderDetail(cur);
  });
  detailUnsubs.push(coupleRef.collection("comments").where("recordId", "==", id).onSnapshot(s => {
    detailComments = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((x, y) => (x.ts || 0) - (y.ts || 0));
    renderDetailFeed();
  }));
  detailUnsubs.push(coupleRef.collection("chats").where("room", "==", id).onSnapshot(s => {
    detailChats = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((x, y) => (x.ts || 0) - (y.ts || 0));
    renderDetailFeed();
  }));
}
function closeDetail() {
  $("#detail").classList.remove("on");
  openRecordId = null;
  detailUnsubs.forEach(u => u()); detailUnsubs = [];
}
function renderDetail(r) {
  const m = memberOf(r.uid), c = catOf(r.category);
  $("#dHeadTitle").textContent = fmtDateKo(r.date);
  const cover = detailPhotos[0]?.data || r.thumb;
  const fields = [
    ["코멘트", r.comment], ["👍 좋았던 점", r.pros], ["👎 아쉬운 점", r.cons], ["💡 팁", r.tip]
  ].filter(f => f[1]);
  $("#dBody").innerHTML = `
    ${cover ? `<img class="cover" id="dCover" src="${cover}" alt="">` : ""}
    ${detailPhotos.length > 1 ? `<div class="gal" id="dGal">${detailPhotos.map((p, i) => `<img src="${p.data}" data-i="${i}" ${i === 0 ? 'class="on"' : ""} alt="">`).join("")}</div>` : ""}
    <div class="d-title">${esc(r.title) || c.n + " 기록"}</div>
    <div class="d-meta">
      <span class="chip ${r.uid}">${m.emoji} ${esc(m.name)}</span>
      <span class="chip">${c.e} ${c.n}</span>
      ${r.updatedTs ? "<span>수정됨</span>" : ""}
    </div>
    ${r.rating ? `<div class="d-rating"><span class="num">${r.rating.toFixed(1)}</span>${stars(r.rating)}<span style="margin-left:auto;font-size:12px;color:var(--sub)">그날의 평점</span></div>` : ""}
    ${fields.map(f => `<div class="field-card"><h4>${f[0]}</h4><p>${esc(f[1])}</p></div>`).join("")}
    ${r.quote ? `<div class="field-card"><h4>❝ 인용구</h4><blockquote class="q">${esc(r.quote)}</blockquote></div>` : ""}
    ${r.url ? `<a class="url-card" href="${esc(r.url)}" target="_blank" rel="noopener">🔗 ${esc(r.url)}</a>` : ""}
    ${r.place ? `<div class="field-card"><h4>📍 장소</h4><p><b>${esc(r.place.name)}</b><br><span style="font-size:12.5px;color:var(--sub)">${esc(r.place.addr || "")}</span></p><div class="map-box" id="dMap"></div></div>` : ""}
    <div class="feed-tabs seg">
      <button data-f="comment" class="${detailFeedMode === "comment" ? "on" : ""}">댓글 <span id="cmCnt"></span></button>
      <button data-f="chat" class="${detailFeedMode === "chat" ? "on" : ""}">채팅 <span id="chCnt"></span></button>
    </div>
    <div id="dFeed"></div>
    <div style="height:8px"></div>`;
  if (cover) $("#dCover").onclick = () => viewPhoto($("#dCover").src);
  const gal = $("#dGal");
  if (gal) gal.onclick = e => {
    const img = e.target.closest("img[data-i]"); if (!img) return;
    $$("#dGal img").forEach(x => x.classList.toggle("on", x === img));
    $("#dCover").src = detailPhotos[+img.dataset.i].data;
  };
  $(".feed-tabs", $("#dBody")).onclick = e => {
    const b = e.target.closest("button[data-f]"); if (!b) return;
    detailFeedMode = b.dataset.f;
    $$(".feed-tabs button", $("#dBody")).forEach(x => x.classList.toggle("on", x === b));
    renderDetailFeed();
    $("#dInput").placeholder = detailFeedMode === "comment" ? "댓글 남기기" : "메시지 보내기";
  };
  $("#dInput").placeholder = "댓글 남기기";
  if (r.place && r.place.lat) renderMap("dMap", r.place);
  renderDetailFeed();
}
function renderDetailFeed() {
  const box = $("#dFeed"); if (!box || !openRecordId) return;
  const cm = $("#cmCnt"), ch = $("#chCnt");
  if (cm) cm.textContent = detailComments.length || "";
  if (ch) ch.textContent = detailChats.length || "";
  if (detailFeedMode === "comment") {
    box.innerHTML = detailComments.length
      ? detailComments.map(c => {
          const m = memberOf(c.uid);
          return `<div class="cm-row"><div class="avatar ${c.uid}">${m.emoji}</div>
            <div class="bd"><div class="nm">${esc(m.name)}</div>
            <span class="tx">${esc(c.text)}</span>
            <div class="tm">${fmtTime(c.ts)}</div></div></div>`;
        }).join("")
      : `<div class="empty">첫 댓글을 남겨보세요 💬</div>`;
  } else {
    box.innerHTML = detailChats.length
      ? detailChats.map(c => chatBubble(c)).join("")
      : `<div class="empty">이 기록에 대해 이야기를 나눠보세요 💬</div>`;
    const body = $("#detail .pbody"); body.scrollTop = body.scrollHeight;
  }
}
function chatBubble(c) {
  const mine = c.uid === profile.uid;
  const tm = `<span class="tm">${fmtTime(c.ts)}</span>`;
  return `<div class="msg ${mine ? `me u${c.uid}` : "you"}">${mine ? tm : ""}<span class="bub">${esc(c.text)}</span>${mine ? "" : tm}</div>`;
}
function sendDetailMsg() {
  const ta = $("#dInput"), text = ta.value.trim();
  if (!text || !openRecordId) return;
  ta.value = "";
  const col = detailFeedMode === "comment" ? "comments" : "chats";
  const doc = detailFeedMode === "comment"
    ? { recordId: openRecordId, uid: profile.uid, text, ts: Date.now() }
    : { room: openRecordId, uid: profile.uid, text, ts: Date.now() };
  coupleRef.collection(col).add(doc).catch(() => toast("전송 실패"));
}
function viewPhoto(src) { $("#viewerImg").src = src; $("#viewer").classList.add("on"); }
function recordMenu(r) {
  const mine = r.uid === profile.uid;
  openModal(`<h3>기록 관리</h3>
    <button class="pick-row" id="rmBook"><span>🔖</span><span class="nm">컬렉션에 저장</span></button>
    ${mine ? `<button class="pick-row" id="rmEdit"><span>✏️</span><span class="nm">수정하기</span></button>
    <button class="pick-row" id="rmDel"><span>🗑️</span><span class="nm" style="color:var(--rose)">삭제하기</span></button>` : ""}`);
  $("#rmBook").onclick = () => { closeModal(); openPicker(r.id); };
  if (mine) {
    $("#rmEdit").onclick = () => { closeModal(); openEditor(r); };
    $("#rmDel").onclick = () => { closeModal(); confirmBox("이 기록을 삭제할까요? 사진, 댓글, 채팅도 함께 사라져요.", () => deleteRecord(r.id)); };
  }
}
async function deleteRecord(id) {
  try {
    const jobs = [];
    for (const col of ["photos", "comments"]) {
      const s = await coupleRef.collection(col).where("recordId", "==", id).get();
      s.docs.forEach(d => jobs.push(d.ref.delete()));
    }
    const ch = await coupleRef.collection("chats").where("room", "==", id).get();
    ch.docs.forEach(d => jobs.push(d.ref.delete()));
    collections.filter(c => (c.items || []).includes(id)).forEach(c =>
      jobs.push(coupleRef.collection("collections").doc(c.id).update({ items: firebase.firestore.FieldValue.arrayRemove(id) })));
    jobs.push(coupleRef.collection("records").doc(id).delete());
    await Promise.all(jobs);
    closeDetail(); toast("기록을 삭제했어요");
  } catch (e) { console.error(e); toast("삭제 실패"); }
}

/* ---------------- 에디터 ---------------- */
let edMode = "new", edRecordId = null, edPhotos = [], edCat = "일상", edPlace = null;
function initEditor() {
  $("#eClose").onclick = () => $("#editor").classList.remove("on");
  $("#eSave").onclick = saveRecord;
  $("#eFile").addEventListener("change", async e => {
    for (const f of [...e.target.files]) {
      try {
        toast("사진 처리 중…");
        const data = await compress(f, 1100, 0.72);
        edPhotos.push({ data, isNew: true });
        renderEdPhotos();
      } catch (err) { toast("이미지를 불러올 수 없어요"); }
    }
    e.target.value = "";
    toast("사진을 추가했어요");
  });
  const rate = $("#eRate");
  const updRate = () => {
    const v = parseFloat(rate.value);
    rate.style.setProperty("--p", ((v - 1) / 4) * 100 + "%");
    $("#eRateNum").textContent = v.toFixed(1);
    $("#eRateStars").innerHTML = stars(v);
  };
  rate.addEventListener("input", updRate); updRate();
  $("#eCats").innerHTML = CATS.map(c => `<button data-n="${c.n}">${c.e} ${c.n}</button>`).join("");
  $("#eCats").onclick = e => {
    const b = e.target.closest("button[data-n]"); if (!b) return;
    edCat = b.dataset.n;
    $$("#eCats button").forEach(x => x.classList.toggle("on", x === b));
  };
  $("#ePlaceGo").onclick = searchPlace;
  $("#ePlaceQ").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); searchPlace(); } });
}
function openEditor(base) {
  edMode = base.id ? "edit" : "new";
  edRecordId = base.id || null;
  edPhotos = []; edRemoved = []; edPlace = base.place || null;
  $("#eTitle").textContent = edMode === "edit" ? "기록 수정" : "기록 남기기";
  $("#eDate").value = base.date || todayStr();
  $("#eTtl").value = base.title || "";
  $("#eComment").value = base.comment || "";
  $("#ePros").value = base.pros || "";
  $("#eCons").value = base.cons || "";
  $("#eTip").value = base.tip || "";
  $("#eQuote").value = base.quote || "";
  $("#eUrl").value = base.url || "";
  $("#eRate").value = base.rating || 3;
  $("#eRate").dispatchEvent(new Event("input"));
  edCat = base.category || "일상";
  $$("#eCats button").forEach(b => b.classList.toggle("on", b.dataset.n === edCat));
  $("#ePlaceQ").value = ""; $("#ePlaceRes").innerHTML = "";
  renderEdPlace(); renderEdPhotos();
  $("#eSave").disabled = false; $("#eSave").textContent = "저장";
  $("#editor").classList.add("on");
  $("#editor .pbody").scrollTop = 0;
  if (edMode === "edit") {
    coupleRef.collection("photos").where("recordId", "==", base.id).get().then(s => {
      const exist = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((x, y) => (x.order || 0) - (y.order || 0));
      edPhotos = [...exist.map(p => ({ id: p.id, data: p.data })), ...edPhotos];
      renderEdPhotos();
    });
  }
}
function renderEdPhotos() {
  $("#ePhotos").innerHTML =
    `<button class="add" id="ePhAdd">＋</button>` +
    edPhotos.map((p, i) => `<div class="ph-item"><img src="${p.data}" alt="">
      ${i === 0 ? '<span class="cv">대표</span>' : ""}
      <button class="x" data-i="${i}">✕</button></div>`).join("");
  $("#ePhAdd").onclick = () => $("#eFile").click();
  $$("#ePhotos .x").forEach(b => (b.onclick = () => {
    const p = edPhotos[+b.dataset.i];
    if (p.id) (edRemoved = edRemoved || []).push(p.id);
    edPhotos.splice(+b.dataset.i, 1);
    renderEdPhotos();
  }));
}
let edRemoved = [];
function renderEdPlace() {
  $("#ePlaceSel").innerHTML = edPlace
    ? `<div class="place-sel">📍 <span>${esc(edPlace.name)}</span><button id="ePlaceX">✕</button></div>` : "";
  const x = $("#ePlaceX");
  if (x) x.onclick = () => { edPlace = null; renderEdPlace(); };
}
async function saveRecord() {
  const btn = $("#eSave");
  btn.disabled = true; btn.textContent = "저장 중…";
  try {
    const thumb = edPhotos[0] ? await compress(edPhotos[0].data, 260, 0.55) : null;
    const doc = {
      date: $("#eDate").value || todayStr(),
      uid: edMode === "edit" ? (records.find(r => r.id === edRecordId)?.uid || profile.uid) : profile.uid,
      rating: parseFloat($("#eRate").value),
      category: edCat,
      title: $("#eTtl").value.trim(),
      comment: $("#eComment").value.trim(),
      pros: $("#ePros").value.trim(),
      cons: $("#eCons").value.trim(),
      tip: $("#eTip").value.trim(),
      quote: $("#eQuote").value.trim(),
      url: $("#eUrl").value.trim(),
      place: edPlace || null,
      thumb,
      photoCount: edPhotos.length
    };
    let recId = edRecordId;
    if (edMode === "edit") {
      doc.updatedTs = Date.now();
      await coupleRef.collection("records").doc(recId).update(doc);
    } else {
      doc.ts = Date.now();
      const ref = await coupleRef.collection("records").add(doc);
      recId = ref.id;
    }
    const jobs = [];
    edRemoved.forEach(pid => jobs.push(coupleRef.collection("photos").doc(pid).delete()));
    edRemoved = [];
    edPhotos.forEach((p, i) => {
      if (p.id) jobs.push(coupleRef.collection("photos").doc(p.id).update({ order: i }));
      else jobs.push(coupleRef.collection("photos").add({ recordId: recId, data: p.data, order: i, ts: Date.now() }));
    });
    await Promise.all(jobs);
    $("#editor").classList.remove("on");
    toast(edMode === "edit" ? "기록을 수정했어요" : "기록을 남겼어요 ✨");
    if (openRecordId === recId) { detailUnsubs.forEach(u => u()); detailUnsubs = []; openDetail(recId); } // 사진 새로고침
  } catch (e) {
    console.error(e);
    toast("저장 실패 — 사진이 너무 많거나 네트워크 문제일 수 있어요");
    btn.disabled = false; btn.textContent = "저장";
  }
}

/* ---------------- 카카오맵 ---------------- */
let kakaoReady = false;
function loadKakao() {
  if (!KAKAO_JS_KEY) return;
  const s = document.createElement("script");
  s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${KAKAO_JS_KEY}&libraries=services&autoload=false`;
  s.onload = () => kakao.maps.load(() => (kakaoReady = true));
  document.head.appendChild(s);
}
function searchPlace() {
  const q = $("#ePlaceQ").value.trim();
  if (!q) return;
  if (!kakaoReady) { toast("카카오맵 키가 설정되지 않았어요"); return; }
  new kakao.maps.services.Places().keywordSearch(q, (res, status) => {
    if (status !== kakao.maps.services.Status.OK) { $("#ePlaceRes").innerHTML = ""; toast("검색 결과가 없어요"); return; }
    $("#ePlaceRes").innerHTML = `<div class="place-res">${res.slice(0, 5).map((p, i) =>
      `<button data-i="${i}"><b>${esc(p.place_name)}</b><small>${esc(p.road_address_name || p.address_name)}</small></button>`).join("")}</div>`;
    $$("#ePlaceRes button").forEach(b => (b.onclick = () => {
      const p = res[+b.dataset.i];
      edPlace = { name: p.place_name, addr: p.road_address_name || p.address_name, lat: parseFloat(p.y), lng: parseFloat(p.x) };
      $("#ePlaceRes").innerHTML = ""; $("#ePlaceQ").value = "";
      renderEdPlace();
    }));
  });
}
function renderMap(elId, place) {
  const el = $("#" + elId); if (!el) return;
  if (!kakaoReady) { el.innerHTML = `<div style="display:flex;height:100%;align-items:center;justify-content:center;color:var(--sub);font-size:12.5px">카카오맵 키 설정 후 지도가 보여요</div>`; return; }
  setTimeout(() => {
    const pos = new kakao.maps.LatLng(place.lat, place.lng);
    const map = new kakao.maps.Map(el, { center: pos, level: 4 });
    new kakao.maps.Marker({ map, position: pos });
  }, 60);
}

/* ---------------- 컬렉션 ---------------- */
let openColId = null;
function initCollections() {
  $("#colNew").onclick = () => newCollectionModal();
  $("#cBack").onclick = () => { $("#colPage").classList.remove("on"); openColId = null; };
  $("#cDel").onclick = () => {
    const c = collections.find(x => x.id === openColId); if (!c) return;
    confirmBox(`'${c.name}' 컬렉션을 삭제할까요? (기록은 남아있어요)`, async () => {
      await coupleRef.collection("collections").doc(c.id).delete();
      $("#colPage").classList.remove("on"); openColId = null;
    });
  };
}
function renderCollections() {
  const g = $("#colGrid"); if (!g) return;
  if (!collections.length) {
    g.innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="big">🔖</div>마음에 드는 기록을 모아<br>우리만의 컬렉션을 만들어보세요</div>`;
    return;
  }
  g.innerHTML = collections.map(c => {
    const first = (c.items || []).map(id => records.find(r => r.id === id)).find(r => r && r.thumb);
    return `<div class="col-card" data-id="${c.id}">
      ${first ? `<img class="cv" src="${first.thumb}" alt="">` : `<div class="cv">🔖</div>`}
      <div class="bd"><div class="nm">${esc(c.name)}</div>
      <div class="by">${(c.items || []).length}개 · ${esc(c.creatorName)} 만듦</div></div></div>`;
  }).join("");
  $$("#colGrid .col-card").forEach(el => (el.onclick = () => { openColId = el.dataset.id; renderColPage(); $("#colPage").classList.add("on"); }));
}
function renderColPage() {
  const c = collections.find(x => x.id === openColId); if (!c) return;
  $("#cTitle").textContent = c.name;
  $("#cDel").style.display = c.creatorUid === profile.uid ? "flex" : "none";
  const items = (c.items || []).map(id => records.find(r => r.id === id)).filter(Boolean);
  $("#cBody").innerHTML = `
    <p style="font-size:12.5px;color:var(--sub);margin-bottom:12px">${esc(c.creatorName)}님이 만든 컬렉션 · ${items.length}개</p>
    ${items.length ? `<div class="col-items">${items.map(r =>
      `<div class="it" data-id="${r.id}">${r.thumb ? `<img src="${r.thumb}" alt="">` : catOf(r.category).e}</div>`).join("")}</div>`
      : `<div class="empty"><div class="big">🕊️</div>기록 상세에서 🔖 버튼으로<br>여기에 저장할 수 있어요</div>`}`;
  $$("#cBody .it").forEach(el => (el.onclick = () => openDetail(el.dataset.id)));
}
function openPicker(recId) {
  const rows = collections.map(c => {
    const inIt = (c.items || []).includes(recId);
    return `<button class="pick-row ${inIt ? "on" : ""}" data-id="${c.id}">
      <span>${inIt ? "✅" : "🔖"}</span>
      <span class="nm">${esc(c.name)}<br><small>${(c.items || []).length}개 · ${esc(c.creatorName)}</small></span></button>`;
  }).join("");
  openModal(`<h3>컬렉션에 저장</h3>
    <p style="font-size:12.5px;color:var(--sub);margin-bottom:14px">탭해서 저장하거나 해제할 수 있어요</p>
    ${rows || ""}
    <button class="pick-row" id="pkNew"><span>＋</span><span class="nm">새 컬렉션 만들기</span></button>`);
  $$("#modalBox .pick-row[data-id]").forEach(b => (b.onclick = async () => {
    const c = collections.find(x => x.id === b.dataset.id);
    const inIt = (c.items || []).includes(recId);
    await coupleRef.collection("collections").doc(c.id).update({
      items: inIt ? firebase.firestore.FieldValue.arrayRemove(recId) : firebase.firestore.FieldValue.arrayUnion(recId)
    });
    toast(inIt ? "컬렉션에서 뺐어요" : `'${c.name}'에 저장했어요`);
    closeModal();
  }));
  $("#pkNew").onclick = () => newCollectionModal(recId);
}
function newCollectionModal(recId) {
  openModal(`<h3>새 컬렉션</h3>
    <input type="text" id="ncName" maxlength="20" placeholder="예: 다시 가고 싶은 곳"
      style="width:100%;padding:13px 15px;border:1.5px solid var(--line);border-radius:14px;margin:12px 0 16px;font-size:16px">
    <button class="btn" style="width:100%" id="ncGo">만들기</button>`);
  $("#ncName").focus();
  $("#ncGo").onclick = async () => {
    const name = $("#ncName").value.trim();
    if (!name) { toast("이름을 입력해주세요"); return; }
    await coupleRef.collection("collections").add({
      name, creatorUid: profile.uid, creatorName: profile.name,
      items: recId ? [recId] : [], ts: Date.now()
    });
    closeModal(); toast(`'${name}' 컬렉션을 만들었어요`);
  };
}

/* ---------------- 마음 (교환일기 + 메인 채팅) ---------------- */
function initHeart() {
  $("#heartSend").onclick = sendHeart;
  $("#heartInput").addEventListener("input", autoGrow);
  $("#dInput").addEventListener("input", autoGrow);
  $("#histBtn").onclick = () => { renderHist(); $("#histPage").classList.add("on"); };
  $("#hBack").onclick = () => $("#histPage").classList.remove("on");
}
function autoGrow(e) { const t = e.target; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 100) + "px"; }
function moodCardHtml(uid, m, editable) {
  const mem = memberOf(uid);
  const cls = `mood-card c${uid} ${editable ? "mine" : ""}`;
  if (!m) return `<div class="${cls}" ${editable ? 'id="myMood"' : ""}>
    <div class="who"><span class="dot"></span>${mem.emoji} ${esc(mem.name)}</div>
    <div class="none">${editable ? "오늘 기분 남기기 ＋" : "아직 기록 전이에요"}</div></div>`;
  return `<div class="${cls}" ${editable ? 'id="myMood"' : ""}>
    <div class="who"><span class="dot"></span>${mem.emoji} ${esc(mem.name)}</div>
    <div class="mo">${m.mood?.e || ""}</div>
    <div class="mt">${esc(m.mood?.t || "")}</div>
    <div class="tx">${esc(m.text || "")}</div></div>`;
}
function renderMood() {
  const box = $("#moodCards"); if (!box || !profile) return;
  const t = todayStr();
  const mine = moods[`${t}_${profile.uid}`];
  const theirs = moods[`${t}_${otherUid()}`];
  box.innerHTML = moodCardHtml(profile.uid, mine, true) + moodCardHtml(otherUid(), theirs, false);
  $("#myMood").onclick = () => openMoodEditor(mine);
}
function openMoodEditor(cur) {
  let sel = cur?.mood || null;
  openModal(`<h3>오늘의 기분</h3>
    <p style="font-size:12.5px;color:var(--sub)">${fmtDateKo(todayStr())} · 오늘 하루 어땠나요?</p>
    <div class="mood-pick">${MOODS.map(m =>
      `<button data-e="${m.e}" class="${sel && sel.e === m.e ? "on" : ""}">${m.e}<small>${m.t}</small></button>`).join("")}</div>
    <textarea id="mdText" placeholder="상대에게 하고 싶은 말, 오늘 있었던 일을 짧게 남겨보세요"
      style="width:100%;min-height:88px;padding:12px 14px;border:1.5px solid var(--line);border-radius:14px;resize:none;background:#fff">${esc(cur?.text || "")}</textarea>
    <button class="btn" style="width:100%;margin-top:14px" id="mdSave">남기기</button>`);
  $(".mood-pick", $("#modalBox")).onclick = e => {
    const b = e.target.closest("button[data-e]"); if (!b) return;
    const m = MOODS.find(x => x.e === b.dataset.e); sel = m;
    $$(".mood-pick button", $("#modalBox")).forEach(x => x.classList.toggle("on", x === b));
  };
  $("#mdSave").onclick = async () => {
    if (!sel) { toast("기분을 선택해주세요"); return; }
    const t = todayStr();
    await coupleRef.collection("moods").doc(`${t}_${profile.uid}`).set({
      date: t, uid: profile.uid, mood: sel, text: $("#mdText").value.trim(), ts: Date.now()
    });
    closeModal(); toast("오늘의 마음을 남겼어요 💌");
  };
}
function renderHeartChat() {
  const box = $("#heartChat"); if (!box) return;
  if (!mainChat.length) {
    box.innerHTML = `<div class="empty"><div class="big">💌</div>우리 둘만의 채팅방이에요<br>첫 메시지를 보내보세요</div>`;
    return;
  }
  let html = "", lastDate = "";
  mainChat.forEach(c => {
    const d = dstr(new Date(c.ts || 0));
    if (d !== lastDate) { html += `<div class="chat-date"><span>${fmtDateKo(d)}</span></div>`; lastDate = d; }
    html += chatBubble(c);
  });
  box.innerHTML = html;
  scrollChatBottom();
}
function scrollChatBottom() { const b = $("#heartChat"); if (b) b.scrollTop = b.scrollHeight; }
function sendHeart() {
  const ta = $("#heartInput"), text = ta.value.trim();
  if (!text) return;
  ta.value = ""; ta.style.height = "auto";
  coupleRef.collection("chats").add({ room: "main", uid: profile.uid, text, ts: Date.now() }).catch(() => toast("전송 실패"));
}
function renderHist() {
  const dates = [...new Set(Object.values(moods).map(m => m.date))].sort().reverse();
  $("#hBody").innerHTML = dates.length
    ? dates.map(d => `
      <p style="font-size:13px;font-weight:800;color:var(--sub);margin:14px 0 8px">${fmtDateKo(d)}</p>
      <div class="mood-cards">
        ${moodCardHtml("a", moods[`${d}_a`], false)}
        ${moodCardHtml("b", moods[`${d}_b`], false)}
      </div>`).join("")
    : `<div class="empty"><div class="big">🗂️</div>아직 남긴 마음이 없어요</div>`;
}

/* ---------------- 우리 (통계 + 프로필) ---------------- */
let usPeriod = "month";
function initUs() {
  $("#usSeg").onclick = e => {
    const b = e.target.closest("button[data-p]"); if (!b) return;
    usPeriod = b.dataset.p;
    $$("#usSeg button").forEach(x => x.classList.toggle("on", x === b));
    renderUs();
  };
}
function periodStart() {
  const n = new Date();
  if (usPeriod === "week") { const d = new Date(n); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dstr(d); }
  if (usPeriod === "month") return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-01`;
  return `${n.getFullYear()}-01-01`;
}
function renderUs() {
  const banner = $("#usBanner"); if (!banner || !profile) return;
  const ma = members.a || {}, mb = members.b || {};
  banner.innerHTML = `
    <button class="gear" id="usGear">⚙️</button>
    <div class="avs">
      <div class="avatar a">${ma.emoji || "🐰"}</div>
      <div class="avatar b">${mb.emoji || "🐻"}</div>
    </div>
    <h3>${esc(ma.name || "?")} ♥ ${esc(mb.name || "기다리는 중")}</h3>
    <p>함께 모은 기록 ${records.length}개</p>
    <button class="code" id="usCode">초대 코드 · ${profile.code} ⧉</button>`;
  $("#usGear").onclick = openProfileEdit;
  $("#usCode").onclick = async () => {
    try { await navigator.clipboard.writeText(profile.code); toast("코드를 복사했어요"); }
    catch (e) { toast("코드: " + profile.code); }
  };

  const start = periodStart(), end = todayStr();
  const recs = records.filter(r => r.date >= start && r.date <= end);
  const cntA = recs.filter(r => r.uid === "a").length;
  const cntB = recs.filter(r => r.uid === "b").length;
  const rated = recs.filter(r => r.rating);
  const avg = rated.length ? rated.reduce((s, r) => s + r.rating, 0) / rated.length : 0;
  const photos = recs.reduce((s, r) => s + (r.photoCount || 0), 0);
  $("#usStats").innerHTML = `
    <div class="stat-box"><div class="v">${recs.length}</div><div class="k">기록</div></div>
    <div class="stat-box"><div class="v" style="color:var(--gold)">${avg ? avg.toFixed(1) : "–"}</div><div class="k">평균 평점</div></div>
    <div class="stat-box"><div class="v">${photos}</div><div class="k">사진</div></div>`;
  $("#usLegend").innerHTML = `
    <span><i style="background:var(--rose)"></i>${esc(ma.name || "A")} ${cntA}</span>
    <span><i style="background:var(--teal)"></i>${esc(mb.name || "B")} ${cntB}</span>`;

  const counts = CATS.map(c => {
    const list = recs.filter(r => r.category === c.n);
    return { ...c, a: list.filter(r => r.uid === "a").length, b: list.filter(r => r.uid === "b").length, total: list.length };
  }).filter(c => c.total > 0).sort((x, y) => y.total - x.total);
  const max = Math.max(1, ...counts.map(c => c.total));
  $("#usCats").innerHTML = counts.length
    ? counts.map(c => `<div class="cat-line">
        <div class="top"><span>${c.e} ${c.n}</span><span>${c.total}개</span></div>
        <div class="bar">
          <i class="ba" style="width:${(c.a / max) * 100}%"></i>
          <i class="bb" style="width:${(c.b / max) * 100}%"></i>
        </div></div>`).join("")
    : `<div class="empty"><div class="big">📊</div>이 기간의 기록이 아직 없어요</div>`;
}
function openProfileEdit() {
  let em = profile.emoji;
  openModal(`<h3>내 프로필</h3>
    <label style="display:block;font-size:12px;font-weight:800;color:var(--sub);margin:14px 0 7px">이름</label>
    <input type="text" id="pfName" maxlength="8" value="${esc(profile.name)}"
      style="width:100%;padding:13px 15px;border:1.5px solid var(--line);border-radius:14px;font-size:16px">
    <label style="display:block;font-size:12px;font-weight:800;color:var(--sub);margin:14px 0 7px">이모지</label>
    <div class="emoji-grid" id="pfEmoji">${EMOJIS.map(e => `<button data-e="${e}" class="${e === em ? "on" : ""}">${e}</button>`).join("")}</div>
    <button class="btn" style="width:100%;margin-top:20px" id="pfSave">저장</button>
    <button class="btn ghost" style="width:100%;margin-top:8px;color:var(--rose)" id="pfOut">이 기기에서 나가기</button>`);
  $("#pfEmoji").onclick = e => {
    const b = e.target.closest("button[data-e]"); if (!b) return;
    em = b.dataset.e;
    $$("#pfEmoji button").forEach(x => x.classList.toggle("on", x === b));
  };
  $("#pfSave").onclick = async () => {
    const name = $("#pfName").value.trim();
    if (!name) { toast("이름을 입력해주세요"); return; }
    await coupleRef.set({ members: { [profile.uid]: { name, emoji: em } } }, { merge: true });
    profile.name = name; profile.emoji = em;
    localStorage.setItem("moa_profile", JSON.stringify(profile));
    closeModal(); toast("프로필을 수정했어요");
  };
  $("#pfOut").onclick = () => confirmBox("이 기기에서 로그아웃할까요? (데이터는 남아있고, 코드로 다시 들어올 수 있어요)", () => {
    localStorage.removeItem("moa_profile"); location.reload();
  }, "나가기");
}

boot();
