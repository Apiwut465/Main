/**********************
 * TPM / ANDON Board
 * app.js (FINAL with Monthly KPI Drilldown + Chart)
 **********************/

/* ===== CONFIG ===== */
const API_URL = "https://script.google.com/macros/s/AKfycbzkhRmtjCj19kOUPo7xILuHlNDxsfGuW1LfAgYCro73OTFE6JrUrlDw9nsQkVWj6X4c/exec";   // <<<< ใส่ URL Apps Script Web App
const REFRESH_MS = 5000;

const OPERATING_MIN_PER_DAY = 1440; // 24 hr/day
const USE_FULL_MONTH_DAYS = true;

/* ===== DOM ===== */
const $ = (id) => document.getElementById(id);
let RAW = [];

/* ===== State ===== */
let currentView = "live"; // live | month
let selectedMonthKey = ""; // M/YYYY (BE)
let groupBy = "line"; // line | machine | machineNo | category | tech
let MONTH_CTX = { monthKey: "", rows: [] };

/* ===== Helpers ===== */
function escapeHTML(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function thaiToday() {
  const d = new Date();
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear() + 543}`;
}

function toNum(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function normalizeThaiDate(s) {
  s = String(s || "").trim();
  if (!s) return "";

  if (s.includes("T") || s.includes("-")) {
    const dt = new Date(s);
    if (!isNaN(dt)) return `${dt.getDate()}/${dt.getMonth() + 1}/${dt.getFullYear() + 543}`;
  }

  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return s;

  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);

  if (y < 2400) y += 543;
  else if (y > 3000) y -= 543;

  return `${d}/${mo}/${y}`;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function thaiDateToISO(thaiDate) {
  const s = normalizeThaiDate(thaiDate);
  const m = String(s || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return "";

  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (y >= 2400) y -= 543;

  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

function getRowTimeMs(r) {
  const ts = Date.parse(r.timestamp);
  if (ts) return ts;

  const iso = thaiDateToISO(r.date);
  if (!iso) return 0;

  const t = r.start && String(r.start).trim() ? String(r.start).trim() : "00:00:00";
  const ms = Date.parse(`${iso}T${t}`);
  return isNaN(ms) ? 0 : ms;
}

function getThaiMonthKey(dateStr) {
  const s = normalizeThaiDate(dateStr);
  const m = String(s || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return "";
  return `${Number(m[2])}/${Number(m[3])}`; // M/YYYY (BE)
}

function daysInMonthFromThaiMonthKey(monthKey) {
  const m = String(monthKey || "").match(/^(\d{1,2})\/(\d{4})$/);
  if (!m) return 30;

  const mo = Number(m[1]);
  const yBE = Number(m[2]);
  const yAD = yBE - 543;

  return new Date(yAD, mo, 0).getDate();
}

function monthKeyToOrder(mkey) {
  const m = String(mkey || "").match(/^(\d{1,2})\/(\d{4})$/);
  if (!m) return 0;
  return Number(m[2]) * 100 + Number(m[1]);
}

function formatHours(min) {
  return (min / 60).toFixed(1);
}

function setAndonByDowntime(dtMin) {
  const tag = $("tagAndon");
  if (!tag) return;

  if (dtMin <= 0) {
    tag.textContent = "RUN";
    tag.className = "tag green";
  } else if (dtMin < 60) {
    tag.textContent = "WARN";
    tag.className = "tag amber";
  } else {
    tag.textContent = "DOWN";
    tag.className = "tag red";
  }
}

/* ===== Modal ===== */
function openModalShell(title, innerHTML) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = innerHTML;
  document.body.classList.add("modal-open");
  $("modalBack").style.display = "flex";
  $("modalBack").setAttribute("aria-hidden", "false");
}

function closeModal() {
  $("modalBack").style.display = "none";
  $("modalBack").setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");
}

/* ===== Fetch ===== */
async function fetchData() {
  const res = await fetch(API_URL, { cache: "no-store" });
  const data = await res.json();
  RAW = Array.isArray(data) ? data : [];
  $("lastSync").textContent = "Last sync: " + new Date().toLocaleString();
}

/* ===== Sticky offset sync ===== */
function syncLiveTheadHeight() {
  const liveBox = document.getElementById("liveScroll");
  if (!liveBox) return;
  const thead = liveBox.querySelector("thead");
  if (!thead) return;

  const h = Math.ceil(thead.getBoundingClientRect().height);
  liveBox.style.setProperty("--theadH", `${h}px`);
}

/* ===== Months list ===== */
function getAvailableMonths(sorted) {
  const set = new Set();
  for (const r of sorted) {
    const mk = getThaiMonthKey(r.date);
    if (mk) set.add(mk);
  }
  return Array.from(set).sort((a, b) => monthKeyToOrder(b) - monthKeyToOrder(a));
}

function fillMonthSelect(months) {
  const sel = $("monthSelect");
  if (!sel) return;

  sel.innerHTML = months.map((m) => `<option value="${escapeHTML(m)}">${escapeHTML(m)}</option>`).join("");

  if (!selectedMonthKey) {
    const todayKey = getThaiMonthKey(thaiToday());
    selectedMonthKey = months.includes(todayKey) ? todayKey : (months[0] || "");
  }

  sel.value = selectedMonthKey;
}

/* =========================
   LIVE: PARETO
========================= */
function renderPareto(todayRows) {
  const pmap = {};

  for (const r of todayRows) {
    const key = r.problem && String(r.problem).trim() ? String(r.problem).trim() : "-";
    pmap[key] = (pmap[key] || 0) + 1;
  }

  const parr = Object.entries(pmap).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const pmax = parr[0]?.[1] || 1;

  $("paretoMeta").textContent = `Items: ${todayRows.length}`;

  const box = $("paretoBox");
  box.innerHTML = "";

  if (!parr.length) {
    box.innerHTML = `<div class="mini">วันนี้ยังไม่มีรายการ</div>`;
    return;
  }

  for (const [name, val] of parr) {
    const row = document.createElement("div");
    row.className = "barRow";
    row.innerHTML = `
      <div>
        <div class="barLabel">${escapeHTML(name)}</div>
        <div class="bar"><div style="width:${Math.round((val / pmax) * 100)}%"></div></div>
      </div>
      <div class="barVal">${val}</div>
    `;
    box.appendChild(row);
  }
}

/* =========================
   LIVE: LINE CARDS
========================= */
function renderLineCards(todayRows) {
  const map = new Map();

  for (const r of todayRows) {
    const line = (r.line || "N/A").trim() || "N/A";
    const mn = r.machineNo && String(r.machineNo).trim() ? String(r.machineNo).trim() : "";
    const machineLabel = mn ? `${r.machine} (${mn})` : (r.machine || "-");

    if (!map.has(line)) map.set(line, { failCount: 0, machines: new Set(), hits: new Map() });

    const o = map.get(line);
    o.failCount += 1;
    o.machines.add(machineLabel);
    o.hits.set(machineLabel, (o.hits.get(machineLabel) || 0) + 1);
  }

  const arr = Array.from(map.entries())
    .map(([line, o]) => {
      const machinesSorted = Array.from(o.hits.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([name, hits]) => (hits > 1 ? `${name}×${hits}` : name));

      return {
        line,
        failCount: o.failCount,
        machineCount: o.machines.size,
        machinesSorted,
      };
    })
    .sort((a, b) => b.failCount - a.failCount);

  const box = $("lineCards");
  box.innerHTML = "";

  if (!arr.length) {
    box.innerHTML = `<div class="mini">วันนี้ยังไม่มี Breakdown</div>`;
    $("lineMeta").textContent = `Lines: 0`;
    return;
  }

  $("lineMeta").textContent = `Lines: ${arr.length} | Total fails: ${arr.reduce((s, x) => s + x.failCount, 0)}`;

  for (const x of arr) {
    let cls = "ok";
    if (x.machineCount >= 3 || x.failCount >= 5) cls = "down";
    else if (x.machineCount >= 2 || x.failCount >= 3) cls = "warn";

    const shown = x.machinesSorted.slice(0, 6);
    const more = x.machinesSorted.length - shown.length;
    const machineText = shown.join(", ") + (more > 0 ? ` … +${more}` : "");

    const card = document.createElement("div");
    card.className = "lcard";
    card.title = `Line: ${x.line}\nFails: ${x.failCount}\nMachines: ${x.machineCount}\n${x.machinesSorted.join(", ")}`;

    card.innerHTML = `
      <div class="lname">
        <span>${escapeHTML(x.line)}</span>
        <span class="lbadge ${cls}">${x.machineCount} เครื่อง</span>
      </div>
      <div class="lmeta">
        <span>Breakdown: <b style="color:#e7f0ff">${x.failCount}</b></span>
        <span>•</span>
        <span>Machines: <b style="color:#e7f0ff">${x.machineCount}</b></span>
      </div>
      <div class="lmachines">${escapeHTML(machineText || "-")}</div>
    `;
    box.appendChild(card);
  }
}

/* =========================
   LIVE: ROW MODAL
========================= */
function openLiveRowModal(r) {
  const title = `${r.machine || "-"} ${r.machineNo ? "(" + r.machineNo + ")" : ""}`;

  const blocks = [
    { k: "Date", v: normalizeThaiDate(r.date) },
    { k: "Start - End", v: `${r.start || "-"}  →  ${r.end || "-"}` },
    { k: "Loss (min)", v: String(toNum(r.lossMin)) },
    { k: "Line", v: r.line || "-" },
    { k: "Shift", v: r.shift || "-" },
    { k: "Technician", v: r.name || "-" },
    { k: "Category", v: r.category || "-" },
    { k: "Dept", v: r.dept || "-" },
    { k: "Problem", v: r.problem || "-" },
    { k: "Cause/สาเหตุ", v: r.cause || "-" },
    { k: "Action/การแก้ไข", v: r.action || "-" },
    { k: "Approve", v: r.approve || "-" },
  ];

  const html = blocks.map((b) => {
    const full = b.k === "Problem" || b.k.includes("Cause") || b.k.includes("Action");
    return `
      <div style="grid-column:${full ? "span 12" : "span 6"}; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.10); border-radius:12px; padding:10px;">
        <div style="color:rgba(148,163,184,.95); font-size:12px; font-weight:900; margin-bottom:6px;">${escapeHTML(b.k)}</div>
        <div style="font-weight:800; white-space:pre-wrap; line-height:1.35;">${escapeHTML(b.v)}</div>
      </div>
    `;
  }).join("");

  openModalShell(title, html);
}

/* =========================
   LIVE: LOG
========================= */
function renderLiveLog(sorted) {
  $("liveMeta").textContent = `rows:${sorted.length} | click row for details`;

  const tb = $("tb");
  tb.innerHTML = "";

  let prevMonth = null;

  for (const r of sorted) {
    const mkey = getThaiMonthKey(r.date) || "-";

    if (mkey !== prevMonth) {
      prevMonth = mkey;
      const sep = document.createElement("tr");
      sep.className = "month-sep";
      sep.innerHTML = `<td colspan="7">📅 เดือน: ${escapeHTML(mkey)}</td>`;
      tb.appendChild(sep);
    }

    const loss = toNum(r.lossMin);
    const tr = document.createElement("tr");

    if (loss > 80) tr.classList.add("blink-red");
    else if (loss >= 60) tr.classList.add("blink-yellow");

    const causeShort = r.cause ? `Cause: ${r.cause}` : "";

    const machineName = r.machine && String(r.machine).trim() ? String(r.machine).trim() : "-";
    const machineNo = r.machineNo && String(r.machineNo).trim() ? String(r.machineNo).trim() : "";
    const machineCell = `
      <div class="m-main">${escapeHTML(machineName)}</div>
      ${machineNo ? `<div class="m-sub">Machine No: ${escapeHTML(machineNo)}</div>` : `<div class="m-sub"> </div>`}
    `;

    tr.innerHTML = `
      <td>${escapeHTML(normalizeThaiDate(r.date) || "-")}</td>
      <td>${machineCell}</td>
      <td>${escapeHTML(r.line || "-")}</td>
      <td>
        <div class="p-main">${escapeHTML(r.problem || "-")}</div>
        ${causeShort ? `<div class="p-sub">${escapeHTML(causeShort)}</div>` : `<div class="p-sub"> </div>`}
      </td>
      <td><b>${Math.round(loss)}</b></td>
      <td>${escapeHTML(r.name || "-")}</td>
      <td>${escapeHTML(r.shift || "-")}</td>
    `;

    tr.style.cursor = "pointer";
    tr.addEventListener("click", () => openLiveRowModal(r));
    tb.appendChild(tr);
  }
}

/* =========================
   LIVE: MTBF TABLE
========================= */
function renderMTBF(sorted, todayRows, monthKey) {
  const monthRows = sorted.filter((r) => getThaiMonthKey(r.date) === monthKey);

  const dayFail = {};
  const monthFail = {};

  for (const r of todayRows) {
    const m = (r.machine || "-").trim();
    dayFail[m] = (dayFail[m] || 0) + 1;
  }

  for (const r of monthRows) {
    const m = (r.machine || "-").trim();
    monthFail[m] = (monthFail[m] || 0) + 1;
  }

  const machines = Array.from(
    new Set([
      ...Object.keys(dayFail),
      ...Object.keys(monthFail),
      ...sorted.map((x) => (x.machine || "-").trim()),
    ])
  ).filter((x) => x && x !== "-");

  const daysInMonth = daysInMonthFromThaiMonthKey(monthKey);
  const monthDaysUsed = USE_FULL_MONTH_DAYS ? daysInMonth : new Date().getDate();
  const scheduledMonthMin = OPERATING_MIN_PER_DAY * monthDaysUsed;

  const rows = machines
    .map((mc) => {
      const fd = dayFail[mc] || 0;
      const fm = monthFail[mc] || 0;

      const mtbfDayMin = fd > 0 ? OPERATING_MIN_PER_DAY / fd : null;
      const mtbfMonthMin = fm > 0 ? scheduledMonthMin / fm : null;

      return {
        machine: mc,
        failDay: fd,
        mtbfDay: mtbfDayMin === null ? "-" : (mtbfDayMin / 60).toFixed(1),
        failMonth: fm,
        mtbfMonth: mtbfMonthMin === null ? "-" : (mtbfMonthMin / 60).toFixed(1),
        note:
          fd === 0 && fm === 0
            ? "No failure"
            : fd > 0 && mtbfDayMin !== null && mtbfDayMin / 60 < 4
              ? "High freq"
              : "",
      };
    })
    .sort((a, b) => {
      const ad = a.mtbfDay === "-" ? Infinity : Number(a.mtbfDay);
      const bd = b.mtbfDay === "-" ? Infinity : Number(b.mtbfDay);
      if (ad !== bd) return ad - bd;

      const am = a.mtbfMonth === "-" ? Infinity : Number(a.mtbfMonth);
      const bm = b.mtbfMonth === "-" ? Infinity : Number(a.mtbfMonth);
      return am - bm;
    });

  const tb = $("mtbfTb");
  tb.innerHTML = "";

  for (const x of rows) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHTML(x.machine)}</td>
      <td>${x.failDay}</td>
      <td><b>${x.mtbfDay}</b></td>
      <td>${x.failMonth}</td>
      <td><b>${x.mtbfMonth}</b></td>
      <td class="mini">${escapeHTML(x.note)}</td>
    `;
    tb.appendChild(tr);
  }

  return rows.length;
}

/* =========================
   MONTHLY: GROUP SUMMARY
========================= */
function groupMonthRows(rows, key) {
  const map = new Map();
  const machinesMap = new Map();

  for (const r of rows) {
    let g = "-";

    if (key === "line") g = (r.line || "N/A").trim() || "N/A";
    if (key === "machine") g = (r.machine || "-").trim() || "-";
    if (key === "category") g = (r.category || "-").trim() || "-";
    if (key === "tech") g = (r.name || "-").trim() || "-";

    if (key === "machineNo") {
      const mn = r.machineNo && String(r.machineNo).trim() ? String(r.machineNo).trim() : "";
      g = mn ? `${(r.machine || "-").trim()} (${mn})` : ((r.machine || "-").trim() || "-");
    }

    const mlabel = r.machineNo && String(r.machineNo).trim()
      ? `${r.machine} (${String(r.machineNo).trim()})`
      : (r.machine || "-");

    if (!map.has(g)) map.set(g, { fails: 0, dtMin: 0, sample: new Map() });
    const o = map.get(g);

    o.fails += 1;
    o.dtMin += toNum(r.lossMin);
    o.sample.set(mlabel, (o.sample.get(mlabel) || 0) + 1);

    if (!machinesMap.has(g)) machinesMap.set(g, new Set());
    machinesMap.get(g).add(mlabel);
  }

  const arr = Array.from(map.entries()).map(([g, o]) => {
    const machinesSorted = Array.from(o.sample.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, hits]) => (hits > 1 ? `${name}×${hits}` : name));

    return {
      group: g,
      fails: o.fails,
      dtMin: Math.round(o.dtMin),
      dtHr: o.dtMin / 60,
      machineCount: (machinesMap.get(g) || new Set()).size,
      machinesSample: machinesSorted,
    };
  });

  arr.sort((a, b) => {
    if (b.dtMin !== a.dtMin) return b.dtMin - a.dtMin;
    return b.fails - a.fails;
  });

  return arr;
}

/* =========================
   MONTHLY: PARETO + KPI + SUMMARY
========================= */
function renderMonthly(sorted) {
  const months = getAvailableMonths(sorted);
  fillMonthSelect(months);

  const mk = selectedMonthKey || (months[0] || "");
  const monthRows = sorted.filter((r) => getThaiMonthKey(r.date) === mk);

  MONTH_CTX = { monthKey: mk, rows: monthRows };

  const dtMin = monthRows.reduce((s, r) => s + toNum(r.lossMin), 0);
  const fails = monthRows.length;

  const uniqueMachines = new Set(
    monthRows.map((r) => {
      const mn = r.machineNo && String(r.machineNo).trim() ? String(r.machineNo).trim() : "";
      return mn ? `${r.machine} (${mn})` : (r.machine || "-");
    })
  );

  const mttr = fails > 0 ? Math.round(dtMin / fails) : 0;
  const avgLoss = fails > 0 ? dtMin / fails : 0;

  const daysInMonth = daysInMonthFromThaiMonthKey(mk);
  const monthDaysUsed = USE_FULL_MONTH_DAYS ? daysInMonth : new Date().getDate();
  const scheduledMin = OPERATING_MIN_PER_DAY * monthDaysUsed;
  const mtbfMin = fails > 0 ? scheduledMin / fails : null;

  $("monthMeta").textContent = `Month rows:${monthRows.length} | Available months:${months.length}`;

  $("m_kpiMonthLabel").textContent = mk ? `เดือน: ${mk}` : "-";
  $("m_kpiDTH").textContent = formatHours(dtMin);
  $("m_kpiDTSub").textContent = `${Math.round(dtMin)} min`;

  $("m_kpiBD").textContent = fails;
  $("m_kpiMachines").textContent = `Machines: ${uniqueMachines.size}`;

  $("m_kpiMTTR").textContent = mttr;
  $("m_kpiAvgLoss").textContent = `Avg loss: ${avgLoss.toFixed(1)} min`;

  $("m_kpiMTBF").textContent = mtbfMin === null ? "-" : (mtbfMin / 60).toFixed(1);
  $("m_kpiMTBFSub").textContent = `MTBF = ${scheduledMin} min / Fail`;
  $("m_kpiScheduled").textContent = `Scheduled: ${(scheduledMin / 60).toFixed(0)} hr`;

  // Pareto Problem | Cause
  const pmap = {};
  for (const r of monthRows) {
    const p = r.problem && String(r.problem).trim() ? String(r.problem).trim() : "-";
    const c = r.cause && String(r.cause).trim() ? String(r.cause).trim() : "No cause";
    const key = `${p}  |  Cause: ${c}`;
    pmap[key] = (pmap[key] || 0) + 1;
  }

  const parr = Object.entries(pmap).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const pmax = parr[0]?.[1] || 1;

  $("m_paretoMeta").textContent = `Top:${parr.length} | Items:${monthRows.length}`;

  const pbox = $("m_paretoBox");
  pbox.innerHTML = "";

  if (!parr.length) {
    pbox.innerHTML = `<div class="mini">ไม่มีข้อมูลในเดือนนี้</div>`;
  } else {
    for (const [name, val] of parr) {
      const row = document.createElement("div");
      row.className = "barRow";
      row.innerHTML = `
        <div>
          <div class="barLabel">${escapeHTML(name)}</div>
          <div class="bar"><div style="width:${Math.round((val / pmax) * 100)}%"></div></div>
        </div>
        <div class="barVal">${val}</div>
      `;
      pbox.appendChild(row);
    }
  }

  // Summary table
  const grouped = groupMonthRows(monthRows, groupBy);

  $("m_col1").textContent =
    groupBy === "line"
      ? "Line"
      : groupBy === "machine"
        ? "Machine"
        : groupBy === "machineNo"
          ? "Machine (No.)"
          : groupBy === "category"
            ? "Category"
            : "Technician";

  $("m_tableMeta").textContent = `Groups:${grouped.length} | Sort: Downtime desc`;

  const tb = $("m_tb");
  tb.innerHTML = "";

  for (const g of grouped) {
    const shown = g.machinesSample.slice(0, 6);
    const more = g.machinesSample.length - shown.length;
    const sampleTxt = shown.join(", ") + (more > 0 ? ` … +${more}` : "");

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><b>${escapeHTML(g.group)}</b></td>
      <td>${g.fails}</td>
      <td><b>${g.dtHr.toFixed(1)}</b></td>
      <td>${g.dtMin}</td>
      <td class="mini">${escapeHTML(sampleTxt || "-")}</td>
    `;
    tb.appendChild(tr);
  }
}

/* =========================
   CANVAS BAR CHART
========================= */
function renderBarChart(canvas, labels, values, unit) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;

  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;

  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.clearRect(0, 0, cssW, cssH);

  const padL = 210;
  const padR = 60;
  const padT = 14;
  const padB = 18;

  const W = cssW - padL - padR;
  const H = cssH - padT - padB;

  const maxV = Math.max(...values, 1);
  const n = labels.length;

  const rowH = Math.max(18, Math.min(26, H / Math.max(n, 1)));
  const barH = Math.max(10, rowH * 0.45);

  ctx.strokeStyle = "rgba(255,255,255,.08)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const x = padL + (W * i) / 4;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + H);
    ctx.stroke();
  }

  for (let i = 0; i < n; i++) {
    const y = padT + i * rowH + (rowH - barH) / 2;
    const v = values[i];
    const bw = (v / maxV) * W;

    ctx.fillStyle = "rgba(231,240,255,.92)";
    ctx.font = "700 12px Inter, Kanit, system-ui";
    const label = labels[i].length > 34 ? labels[i].slice(0, 34) + "…" : labels[i];
    ctx.fillText(label, 12, y + barH - 2);

    ctx.fillStyle = "rgba(255,255,255,.06)";
    ctx.fillRect(padL, y, W, barH);

    const grad = ctx.createLinearGradient(padL, 0, padL + W, 0);
    grad.addColorStop(0, "rgba(37,99,235,.90)");
    grad.addColorStop(1, "rgba(34,197,94,.90)");
    ctx.fillStyle = grad;
    ctx.fillRect(padL, y, bw, barH);

    ctx.fillStyle = "rgba(229,231,235,.85)";
    ctx.font = "900 12px Inter, Kanit, system-ui";
    const txt =
      unit === "min" ? `${v.toFixed(1)} min` :
      unit === "hr" ? `${v.toFixed(1)} hr` :
      `${Math.round(v)}`;
    ctx.fillText(txt, padL + W + 8, y + barH - 2);
  }
}

/* =========================
   KPI DRILLDOWN (2 STEP)
   1) Machine
   2) Click machine -> Machine No.
========================= */
function openMonthlyKpiDetail(type) {
  const mk = MONTH_CTX.monthKey || "-";
  const rows = MONTH_CTX.rows || [];

  if (!rows.length) {
    openModalShell(
      `No data เดือน ${mk}`,
      `<div style="grid-column:span 12; padding:10px; border-radius:12px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.10);">
        <b>ไม่มีข้อมูล</b> ในเดือน ${escapeHTML(mk)}
      </div>`
    );
    return;
  }

  function machineKey(r) {
    // ชั้นแรก: รวมตามชื่อเครื่องก่อน
    return ((r.machine || "-").trim() || "-");
  }

  function buildMachineNoMap(rowsInput, mode) {
    const map = new Map(); // machine -> Map(machineNoLabel -> {sumMin,cnt})

    for (const r of rowsInput) {
      const m = machineKey(r);
      const mn = r.machineNo && String(r.machineNo).trim() ? String(r.machineNo).trim() : "No. (Unknown)";
      const label = `${m} (${mn})`;

      if (!map.has(m)) map.set(m, new Map());
      const mm = map.get(m);

      if (!mm.has(label)) mm.set(label, { sumMin: 0, cnt: 0 });

      const o = mm.get(label);
      if (mode === "fails") {
        o.cnt += 1;
      } else {
        o.sumMin += toNum(r.lossMin);
        o.cnt += 1;
      }
    }

    return map;
  }

  function topBy(mode) {
    const sum = new Map();
    const cnt = new Map();

    for (const r of rows) {
      const k = machineKey(r);

      if (mode === "downtimeHr") {
        sum.set(k, (sum.get(k) || 0) + toNum(r.lossMin) / 60);
      } else if (mode === "fails") {
        sum.set(k, (sum.get(k) || 0) + 1);
      } else if (mode === "avgLossMin") {
        sum.set(k, (sum.get(k) || 0) + toNum(r.lossMin));
        cnt.set(k, (cnt.get(k) || 0) + 1);
      }
    }

    if (mode === "avgLossMin") {
      return Array.from(sum.entries())
        .map(([k, s]) => ({ k, v: s / Math.max(cnt.get(k) || 1, 1) }))
        .sort((a, b) => b.v - a.v)
        .slice(0, 10);
    }

    if (mode === "mtbfHr") {
      const days = daysInMonthFromThaiMonthKey(mk);
      const daysUsed = USE_FULL_MONTH_DAYS ? days : new Date().getDate();
      const scheduledMin = OPERATING_MIN_PER_DAY * daysUsed;

      const fail = new Map();
      for (const r of rows) {
        const k = machineKey(r);
        fail.set(k, (fail.get(k) || 0) + 1);
      }

      return Array.from(fail.entries())
        .map(([k, f]) => ({ k, v: (scheduledMin / Math.max(f, 1)) / 60 }))
        .sort((a, b) => a.v - b.v) // ต่ำสุดแย่สุด
        .slice(0, 10);
    }

    return Array.from(sum.entries())
      .map(([k, v]) => ({ k, v }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 10);
  }

  let title = "";
  let unit = "count";
  let listHeader = "";
  let valueLabel = "";
  let arr = [];
  let detailMode = "downtimeHr";

  if (type === "downtime") {
    title = `DOWNTIME เดือน ${mk}`;
    unit = "hr";
    detailMode = "downtimeHr";
    arr = topBy("downtimeHr");
    listHeader = "Top Machines by Downtime";
    valueLabel = "Downtime (hr)";
  } else if (type === "breakdown") {
    title = `BREAKDOWN เดือน ${mk}`;
    unit = "count";
    detailMode = "fails";
    arr = topBy("fails");
    listHeader = "Top Machines by Fail Count";
    valueLabel = "Fails";
  } else if (type === "mttr") {
    title = `MTTR เดือน ${mk}`;
    unit = "min";
    detailMode = "avgLossMin";
    arr = topBy("avgLossMin");
    listHeader = "Top Machines by Avg Repair Time";
    valueLabel = "Avg Loss (min)";
  } else if (type === "mtbf") {
    title = `MTBF เดือน ${mk}`;
    unit = "hr";
    detailMode = "mtbfHr";
    arr = topBy("mtbfHr");
    listHeader = "Worst MTBF (lower is worse)";
    valueLabel = "MTBF (hr)";
  }

  const machineNoMap = buildMachineNoMap(rows, detailMode === "fails" ? "fails" : "downtimeHr");

function showMachineNoDetail(machineName) {
  const mm = machineNoMap.get(machineName);

  if (!mm) {
    openModalShell(
      `Machine No. • ${machineName}`,
      `<div style="grid-column:span 12; padding:10px; border-radius:12px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.10);">
        <b>No data</b><br>ไม่มี Machine No.
      </div>`
    );
    return;
  }

  // ✅ เก็บรายละเอียด Problem / Cause ของแต่ละ Machine No.
  const detailMap = new Map(); // label -> { problemMap, causeMap, pcMap }

  for (const r of rows) {
    const m = machineKey(r);
    if (m !== machineName) continue;

    const mn = (r.machineNo && String(r.machineNo).trim()) ? String(r.machineNo).trim() : "No. (Unknown)";
    const label = `${m} (${mn})`;

    if (!detailMap.has(label)) {
      detailMap.set(label, {
        problemMap: new Map(),
        causeMap: new Map(),
        pcMap: new Map()
      });
    }

    const d = detailMap.get(label);

    const p = (r.problem && String(r.problem).trim()) ? String(r.problem).trim() : "-";
    const c = (r.cause && String(r.cause).trim()) ? String(r.cause).trim() : "-";
    const pc = `${p} | Cause: ${c}`;

    d.problemMap.set(p, (d.problemMap.get(p) || 0) + 1);
    d.causeMap.set(c, (d.causeMap.get(c) || 0) + 1);
    d.pcMap.set(pc, (d.pcMap.get(pc) || 0) + 1);
  }

  // แปลงเป็น list + sort
  const list = Array.from(mm.entries()).map(([label, o]) => {
    const val = (detailMode === "fails") ? o.cnt : (o.sumMin / 60);

    const d = detailMap.get(label);
    const topProblem = d
      ? Array.from(d.problemMap.entries()).sort((a,b)=>b[1]-a[1])[0]?.[0] || "-"
      : "-";

    const topCause = d
      ? Array.from(d.causeMap.entries()).sort((a,b)=>b[1]-a[1])[0]?.[0] || "-"
      : "-";

    const topPC = d
      ? Array.from(d.pcMap.entries()).sort((a,b)=>b[1]-a[1])[0]?.[0] || "-"
      : "-";

    return {
      label,
      val,
      cnt: o.cnt,
      sumMin: o.sumMin,
      topProblem,
      topCause,
      topPC
    };
  }).sort((a,b)=> b.val - a.val).slice(0, 20);

  const subLabels = list.map(x => x.label);
  const subValues = list.map(x => x.val);
  const subChartId = "kpiCanvasSub";

  const rowsHtml = list.map((x, idx) => `
    <tr>
      <td style="width:36px; color:rgba(148,163,184,.9); font-weight:900;">${idx+1}</td>
      <td><b>${escapeHTML(x.label)}</b></td>
      <td style="width:140px; text-align:right; font-weight:900; font-family: Inter, Kanit, system-ui;">
        ${detailMode==="fails" ? Math.round(x.val) : x.val.toFixed(1)}
      </td>
      <td class="mini">${detailMode==="fails" ? `${x.cnt} fails` : `${Math.round(x.sumMin)} min`}</td>
      <td class="mini">
        <div style="font-weight:800; color:#dbe4ff;">${escapeHTML(x.topProblem)}</div>
        <div style="margin-top:4px; color:rgba(229,231,235,.78);">
          Cause: ${escapeHTML(x.topCause)}
        </div>
      </td>
    </tr>
  `).join("");

  const title2 =
    detailMode==="fails"
      ? `FAILS (Machine No.) • ${machineName} • เดือน ${mk}`
      : detailMode==="mtbfHr"
        ? `MTBF Detail (Machine No.) • ${machineName} • เดือน ${mk}`
        : `DOWNTIME (Machine No.) • ${machineName} • เดือน ${mk}`;

  // ✅ เพิ่มกล่องสรุป Top Problem/Cause ของทั้งกลุ่ม machine นี้
  const summaryPCMap = new Map();
  for (const x of list) {
    summaryPCMap.set(x.topPC, (summaryPCMap.get(x.topPC) || 0) + 1);
  }
  const summaryTop = Array.from(summaryPCMap.entries())
    .sort((a,b)=>b[1]-a[1])
    .slice(0,3)
    .map(([k,v])=> `<div style="margin:4px 0;">• ${escapeHTML(k)} <span style="color:rgba(148,163,184,.9)">(${v})</span></div>`)
    .join("");

  openModalShell(title2, `
    <div class="kpiChartWrap">
      <div class="kpiChartHead">
        <div>Machine No. breakdown</div>
        <div class="kpiChartMeta">Click back to summary</div>
      </div>

      <div style="margin-bottom:10px; display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
        <button class="btn" id="btnBackKpi" style="width:max-content;">← Back</button>
      </div>

      <div style="margin-bottom:12px; padding:10px 12px; border-radius:12px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.10);">
        <div style="font-weight:900; color:#dbe4ff; margin-bottom:6px;">Top Problem / Cause ของ ${escapeHTML(machineName)}</div>
        <div class="mini">
          ${summaryTop || "ไม่มีรายละเอียดปัญหา"}
        </div>
      </div>

      <canvas class="kpiCanvas" id="${subChartId}"></canvas>
    </div>

    <div class="kpiList">
      <table>
        <thead>
          <tr>
            <th style="width:36px;">#</th>
            <th>Machine (No.)</th>
            <th style="width:140px; text-align:right;">${detailMode==="fails" ? "Fails" : "Downtime (hr)"}</th>
            <th>Info</th>
            <th>Top Problem / Cause</th>
          </tr>
        </thead>
        <tbody>${rowsHtml || `<tr><td colspan="5" class="mini">No data</td></tr>`}</tbody>
      </table>
    </div>
  `);

  document.getElementById("btnBackKpi")?.addEventListener("click", ()=>{
    openMonthlyKpiDetail(type);
  });

  requestAnimationFrame(()=>{
    const canvas = document.getElementById(subChartId);
    if (!canvas) return;
    renderBarChart(canvas, subLabels, subValues, detailMode==="fails" ? "count" : "hr");
  });
}

  const labels = arr.map((x) => x.k);
  const values = arr.map((x) => x.v);
  const chartId = "kpiCanvas";

  const tableRows = arr.map((x, i) => `
    <tr class="drillRow" data-machine="${escapeHTML(x.k)}" style="cursor:pointer;">
      <td style="width:36px; color:rgba(148,163,184,.9); font-weight:900;">${i + 1}</td>
      <td><b>${escapeHTML(x.k)}</b> <span class="mini">คลิกดู Machine No.</span></td>
      <td style="width:140px; text-align:right; font-weight:900; font-family: Inter, Kanit, system-ui;">
        ${unit === "hr" ? x.v.toFixed(1) : unit === "min" ? x.v.toFixed(1) : Math.round(x.v)}
      </td>
      <td class="mini">${escapeHTML(mk)}</td>
    </tr>
  `).join("");

  openModalShell(
    title,
    `
    <div class="kpiChartWrap">
      <div class="kpiChartHead">
        <div>${escapeHTML(listHeader)}</div>
        <div class="kpiChartMeta">Top ${labels.length} • เดือน ${escapeHTML(mk)}</div>
      </div>
      <canvas class="kpiCanvas" id="${chartId}"></canvas>
    </div>

    <div class="kpiList">
      <table>
        <thead>
          <tr>
            <th style="width:36px;">#</th>
            <th>Machine</th>
            <th style="width:140px; text-align:right;">${escapeHTML(valueLabel)}</th>
            <th>Month</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows || `<tr><td colspan="4" class="mini">No data</td></tr>`}
        </tbody>
      </table>
    </div>
    `
  );

  requestAnimationFrame(() => {
    const canvas = document.getElementById(chartId);
    if (canvas) renderBarChart(canvas, labels, values, unit);

    document.querySelectorAll(".drillRow").forEach((tr) => {
      tr.addEventListener("click", () => {
        const machineName = tr.dataset.machine;
        showMachineNoDetail(machineName);
      });
    });
  });
}

/* =========================
   VIEW SWITCH
========================= */
function setView(v) {
  currentView = v;

  $("viewLive").classList.toggle("active", v === "live");
  $("viewMonth").classList.toggle("active", v === "month");

  $("navLive").classList.toggle("active", v === "live");
  $("navMonth").classList.toggle("active", v === "month");

  $("modeBadge").textContent = v === "live" ? "LIVE" : "MONTHLY";

  requestAnimationFrame(() => syncLiveTheadHeight());
}

/* ===== Scroll Trap ===== */
function enableInnerScrollOnly() {
  document.querySelectorAll(".tableBox, .lineCards, .scrollY").forEach((box) => {
    box.addEventListener(
      "wheel",
      (e) => {
        const max = box.scrollHeight - box.clientHeight;
        if (max <= 0) return;

        const prev = box.scrollTop;
        box.scrollTop = Math.min(max, Math.max(0, prev + e.deltaY));

        if (box.scrollTop !== prev) e.preventDefault();
      },
      { passive: false }
    );
  });
}

/* ===== TV Mode ===== */
function toggleTV() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

/* =========================
   MAIN RENDER
========================= */
function renderAll() {
  const today = normalizeThaiDate(thaiToday());
  $("todayThai").textContent = "Today: " + today;

  const sorted = [...RAW].sort((a, b) => {
    const ta = getRowTimeMs(a);
    const tb = getRowTimeMs(b);
    if (tb !== ta) return tb - ta;
    return toNum(b.lossMin) - toNum(a.lossMin);
  });

  /* LIVE KPI */
  const todayRows = sorted.filter((r) => normalizeThaiDate(r.date) === today);
  const dtTodayMin = todayRows.reduce((s, r) => s + toNum(r.lossMin), 0);
  const bdToday = todayRows.length;
  const mttrToday = bdToday > 0 ? Math.round(dtTodayMin / bdToday) : 0;

  $("kpiDTH").textContent = formatHours(dtTodayMin);
  $("kpiDTSub").textContent = `${Math.round(dtTodayMin)} min`;
  $("kpiBD").textContent = bdToday;
  $("kpiMTTR").textContent = mttrToday;
  $("kpiLastMachine").textContent = "Last: " + (sorted[0]?.machine || "-");
  $("kpiRowsAll").textContent = "All rows: " + RAW.length;
  setAndonByDowntime(dtTodayMin);

  const mtbfTodayMin = bdToday > 0 ? OPERATING_MIN_PER_DAY / bdToday : null;
  $("kpiMTBFH").textContent = mtbfTodayMin === null ? "-" : (mtbfTodayMin / 60).toFixed(1);
  $("kpiMTBFSub").textContent = `MTBF = ${OPERATING_MIN_PER_DAY} min / Fail`;
  $("kpiOpTime").textContent = `Op: ${(OPERATING_MIN_PER_DAY / 60).toFixed(0)} hr/day`;

  const monthKey = getThaiMonthKey(today);
  const monthRows = sorted.filter((r) => getThaiMonthKey(r.date) === monthKey);
  const dtMonthMin = monthRows.reduce((s, r) => s + toNum(r.lossMin), 0);

  $("kpiDTMH").textContent = formatHours(dtMonthMin);
  $("kpiDTMSub").textContent = `${Math.round(dtMonthMin)} min`;
  $("kpiMonth").textContent = "เดือน: " + (monthKey || "-");

  renderPareto(todayRows);
  renderLineCards(todayRows);
  renderLiveLog(sorted);
  renderMTBF(sorted, todayRows, monthKey);

  requestAnimationFrame(() => syncLiveTheadHeight());

  /* MONTHLY */
  renderMonthly(sorted);

  const lineCount = new Set(todayRows.map((x) => x.line || "N/A")).size;
  $("metaInfo").textContent = `Live:${sorted.length} | Today:${todayRows.length} | Lines:${lineCount}`;
}

/* ===== Refresh ===== */
async function refresh() {
  try {
    await fetchData();
    renderAll();
  } catch (err) {
    $("lastSync").textContent = "Last sync: ERROR";
    console.error(err);
  }
}

/* =========================
   INIT
========================= */
(function init() {
  // nav
  $("navLive")?.addEventListener("click", () => setView("live"));
  $("navMonth")?.addEventListener("click", () => setView("month"));

  // monthly controls
  $("monthSelect")?.addEventListener("change", (e) => {
    selectedMonthKey = e.target.value;
    renderAll();
  });

  $("groupChips")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".chip");
    if (!btn) return;

    groupBy = btn.dataset.group; // line/machine/machineNo/category/tech

    document.querySelectorAll("#groupChips .chip").forEach((x) => x.classList.remove("active"));
    btn.classList.add("active");

    renderAll();
  });

  // monthly KPI click -> chart drilldown
  document.querySelectorAll("#viewMonth .kpi-click").forEach((card) => {
    card.addEventListener("click", () => {
      openMonthlyKpiDetail(card.dataset.kpi);
    });
  });

  // top buttons
  $("refreshBtn")?.addEventListener("click", refresh);
  $("tvBtn")?.addEventListener("click", toggleTV);

  // modal
  $("modalClose")?.addEventListener("click", closeModal);
  $("modalBack")?.addEventListener("click", (e) => {
    if (e.target.id === "modalBack") closeModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("modalBack")?.style.display === "flex") closeModal();
  });

  window.addEventListener("resize", () => {
    requestAnimationFrame(() => syncLiveTheadHeight());
  });

  enableInnerScrollOnly();
  setView("live");

  refresh();
  setInterval(refresh, REFRESH_MS);
})();