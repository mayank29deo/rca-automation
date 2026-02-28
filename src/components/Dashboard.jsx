"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ComposedChart,
  Line,
} from "recharts";
import {
  GraduationCap,
  RefreshCcw,
  Loader2,
  AlertCircle,
  BarChart3,
  Clock,
  Lightbulb,
  BookOpen,
  UserCheck,
  ClipboardList,
} from "lucide-react";

/**
 * ============================================================
 * RCA Automation — Centre-wise Admissions Dashboard (UPDATED)
 *
 * ✅ MTD tab: Region/Centre + metric groups (Target/Achieved/Ach%)
 * ✅ Weekly tab: SAME centre table, but week is controlled by
 *    Date from / Date to at top-left (NO date-wise columns)
 *
 * Funnel: Demo Book → Walkin → Form Fill → Enrollment
 * ============================================================
 */

/** ✅ Hardcoded URLs (your links) */
const MTD_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vR0qjPHfvdf-pldPKHou3dz-lHQQIlh_9uYHLNR8WJjqLKxs-TxVpW3x1IZBo4tXnglxuIs-rvRCMcH/pub?gid=1851496255&single=true&output=csv";

const WEEKLY_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vR0qjPHfvdf-pldPKHou3dz-lHQQIlh_9uYHLNR8WJjqLKxs-TxVpW3x1IZBo4tXnglxuIs-rvRCMcH/pub?gid=1298963145&single=true&output=csv";

/** Funnel thresholds */
const THRESH = {
  demoToWalkin: { good: 50, watch: 30 },
  walkinToFormFill: { good: 45, watch: 25 },
  formFillToEnroll: { good: 75, watch: 50 },
};

const statusPalette = {
  rose: { border: "border-rose-500", text: "text-rose-400", pill: "bg-rose-50 text-rose-600" },
  amber: { border: "border-amber-500", text: "text-amber-400", pill: "bg-amber-50 text-amber-600" },
  emerald: { border: "border-emerald-500", text: "text-emerald-400", pill: "bg-emerald-50 text-emerald-600" },
  indigo: { border: "border-indigo-500", text: "text-indigo-400", pill: "bg-indigo-50 text-indigo-600" },
  slate: { border: "border-slate-500", text: "text-slate-400", pill: "bg-slate-100 text-slate-600" },
};

const cls = (...p) => p.filter(Boolean).join(" ");
const cleanStr = (v) => String(v ?? "").replace(/^"|"$/g, "").trim();
const cleanInt = (v) => parseInt(String(v ?? "").replace(/[^0-9-.]/g, ""), 10) || 0;
const cleanPct = (v) => {
  const s = String(v ?? "").replace("%", "").trim();
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};
const pct = (num, den) => (den > 0 ? (num / den) * 100 : 0);
const formatPP = (x) => `${x > 0 ? "+" : ""}${(Number.isFinite(x) ? x : 0).toFixed(1)}pp`;
const formatDelta = (x) => `${x > 0 ? "+" : ""}${Math.round(Number.isFinite(x) ? x : 0)}`;

function judgeRate(rate, band) {
  if (rate >= band.good) return "emerald";
  if (rate >= band.watch) return "amber";
  return "rose";
}

function funnelLabels() {
  return [
    { key: "demobook", label: "Demo Book", icon: BookOpen, bg: "bg-indigo-500" },
    { key: "walkin", label: "Walkin", icon: UserCheck, bg: "bg-amber-500" },
    { key: "formfill", label: "Form Fill", icon: ClipboardList, bg: "bg-slate-600" },
    { key: "enrollment", label: "Enrollment", icon: GraduationCap, bg: "bg-emerald-600" },
  ];
}

function safeMetric(m, key) {
  return (
    m?.[key] || {
      month: { target: 0, ach: 0, achPct: 0 },
      weeks: {},
    }
  );
}

/** ---------- MTD PARSER (header-driven) ---------- */
function parseMTDCSV(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const grid = lines.map((line) => line.split(",").map(cleanStr));

  // find header row: Region + Centre
  let headerIdx = -1;
  for (let i = 0; i < grid.length; i++) {
    if (
      (grid[i][0] || "").toLowerCase() === "region" &&
      (grid[i][1] || "").toLowerCase() === "centre"
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) throw new Error("MTD tab: couldn't find 'Region' & 'Centre' header row.");

  const groupRow = grid[headerIdx - 1] || [];
  const subRow = grid[headerIdx] || [];

  const want = ["demo book", "walkin", "form fill", "enrollment"];
  const map = {};
  let currentGroup = "";

  for (let c = 0; c < subRow.length; c++) {
    const g = (groupRow[c] || "").toLowerCase().trim();
    if (g) currentGroup = g;

    const sub = (subRow[c] || "").toLowerCase().replace(/\s+/g, "");
    const matched = want.find((m) => currentGroup.includes(m));
    if (!matched) continue;

    if (!map[matched]) map[matched] = {};
    if (sub === "target") map[matched].target = c;
    if (sub === "achieved") map[matched].ach = c;
    if (sub === "ach%" || sub === "%ach") map[matched].pct = c;
  }

  const clusters = {};
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const row = grid[i];
    const region = row[0]?.trim();
    const centre = row[1]?.trim();
    if (!region || !centre) continue;

    if (!clusters[region]) clusters[region] = { centres: {} };
    if (!clusters[region].centres[centre]) clusters[region].centres[centre] = { name: centre, fullMetrics: {} };

    const get = (m) => ({
      target: cleanInt(row[map[m]?.target]),
      ach: cleanInt(row[map[m]?.ach]),
      achPct: cleanPct(row[map[m]?.pct]),
    });

    clusters[region].centres[centre].fullMetrics.demobook = { month: get("demo book"), weeks: {} };
    clusters[region].centres[centre].fullMetrics.walkin = { month: get("walkin"), weeks: {} };
    clusters[region].centres[centre].fullMetrics.formfill = { month: get("form fill"), weeks: {} };
    clusters[region].centres[centre].fullMetrics.enrollment = { month: get("enrollment"), weeks: {} };
  }

  return { clusters };
}

/** ---------- WEEKLY RANGE PARSER (Date from/Date to + same centre table) ---------- */
function parseWeeklyRangeCSV(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const grid = lines.map((line) => line.split(",").map((s) => String(s ?? "").replace(/^"|"$/g, "").trim()));

  // 1) Read Date From / Date To from top-left zone
  let dateFrom = "";
  let dateTo = "";

  for (let r = 0; r < Math.min(grid.length, 25); r++) {
    for (let c = 0; c < Math.min((grid[r] || []).length, 10); c++) {
      const cell = (grid[r][c] || "").toLowerCase().trim();
      if (cell === "date from") dateFrom = grid[r][c + 1] || grid[r][c + 2] || dateFrom;
      if (cell === "date to") dateTo = grid[r][c + 1] || grid[r][c + 2] || dateTo;
    }
  }

  const weekKey = dateFrom && dateTo ? `${dateFrom} to ${dateTo}` : "Selected Week";

  // 2) Find centre table header: Region | Centre
  let headerIdx = -1;
  for (let i = 0; i < grid.length; i++) {
    if ((grid[i][0] || "").toLowerCase() === "region" && (grid[i][1] || "").toLowerCase() === "centre") {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) throw new Error("Weekly tab: couldn't find 'Region' & 'Centre' header row.");

  const groupRow = grid[headerIdx - 1] || [];
  const subRow = grid[headerIdx] || [];

  const want = ["demo book", "walkin", "form fill", "enrollment"];
  const map = {};
  let currentGroup = "";

  for (let c = 0; c < subRow.length; c++) {
    const g = (groupRow[c] || "").toLowerCase().trim();
    if (g) currentGroup = g;

    const sub = (subRow[c] || "").toLowerCase().replace(/\s+/g, "");
    const matched = want.find((m) => currentGroup.includes(m));
    if (!matched) continue;

    if (!map[matched]) map[matched] = {};
    if (sub === "target") map[matched].target = c;
    if (sub === "achieved") map[matched].ach = c;
  }

  const clusters = {};
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const row = grid[i];
    const region = row[0]?.trim();
    const centre = row[1]?.trim();
    if (!region || !centre) continue;

    if (!clusters[region]) clusters[region] = { centres: {} };
    if (!clusters[region].centres[centre]) clusters[region].centres[centre] = { name: centre, fullMetrics: {} };

    const get = (m) => ({
      target: cleanInt(row[map[m]?.target]),
      ach: cleanInt(row[map[m]?.ach]),
    });

    const node = clusters[region].centres[centre];
    const metrics = [
      ["demobook", "demo book"],
      ["walkin", "walkin"],
      ["formfill", "form fill"],
      ["enrollment", "enrollment"],
    ];

    for (const [k, label] of metrics) {
      if (!node.fullMetrics[k]) node.fullMetrics[k] = { month: { target: 0, ach: 0, achPct: 0 }, weeks: {} };
      node.fullMetrics[k].weeks[weekKey] = get(label);
    }
  }

  return { clusters, availableWeeks: [weekKey] };
}

/** ---------- MERGE MODELS ---------- */
function mergeModels(mtdModel, weeklyModel) {
  const out = { clusters: {}, availableWeeks: weeklyModel.availableWeeks || [] };

  const ensure = (region, centre) => {
    if (!out.clusters[region]) out.clusters[region] = { centres: {} };
    if (!out.clusters[region].centres[centre]) out.clusters[region].centres[centre] = { name: centre, fullMetrics: {} };
    return out.clusters[region].centres[centre];
  };

  // weekly first
  Object.entries(weeklyModel.clusters || {}).forEach(([region, rNode]) => {
    Object.entries(rNode.centres || {}).forEach(([centre, cNode]) => {
      const dst = ensure(region, centre);
      Object.entries(cNode.fullMetrics || {}).forEach(([metric, metricObj]) => {
        dst.fullMetrics[metric] = dst.fullMetrics[metric] || { month: { target: 0, ach: 0, achPct: 0 }, weeks: {} };
        dst.fullMetrics[metric].weeks = { ...(dst.fullMetrics[metric].weeks || {}), ...(metricObj.weeks || {}) };
      });
    });
  });

  // then MTD month
  Object.entries(mtdModel.clusters || {}).forEach(([region, rNode]) => {
    Object.entries(rNode.centres || {}).forEach(([centre, cNode]) => {
      const dst = ensure(region, centre);
      Object.entries(cNode.fullMetrics || {}).forEach(([metric, metricObj]) => {
        dst.fullMetrics[metric] = dst.fullMetrics[metric] || { month: { target: 0, ach: 0, achPct: 0 }, weeks: {} };
        dst.fullMetrics[metric].month = metricObj.month || dst.fullMetrics[metric].month;
      });
    });
  });

  return out;
}

/** ---------- RCA UTILS ---------- */
function computeStatsForWeeks(fullMetrics, weekNow, weekPrev) {
  const m = {
    demobook: safeMetric(fullMetrics, "demobook"),
    walkin: safeMetric(fullMetrics, "walkin"),
    formfill: safeMetric(fullMetrics, "formfill"),
    enrollment: safeMetric(fullMetrics, "enrollment"),
  };

  const getW = (metricKey, w) => m[metricKey].weeks?.[w] || { target: 0, ach: 0 };

  const prev = {
    demo: getW("demobook", weekPrev).ach,
    walkin: getW("walkin", weekPrev).ach,
    formfill: getW("formfill", weekPrev).ach,
    enroll: getW("enrollment", weekPrev).ach,
  };
  const now = {
    demo: getW("demobook", weekNow).ach,
    walkin: getW("walkin", weekNow).ach,
    formfill: getW("formfill", weekNow).ach,
    enroll: getW("enrollment", weekNow).ach,
  };
  const mtd = {
    demo: m.demobook.month?.ach || 0,
    walkin: m.walkin.month?.ach || 0,
    formfill: m.formfill.month?.ach || 0,
    enroll: m.enrollment.month?.ach || 0,
  };

  const ratesPrev = {
    d2w: pct(prev.walkin, prev.demo),
    w2f: pct(prev.formfill, prev.walkin),
    f2e: pct(prev.enroll, prev.formfill),
  };
  const ratesNow = {
    d2w: pct(now.walkin, now.demo),
    w2f: pct(now.formfill, now.walkin),
    f2e: pct(now.enroll, now.formfill),
  };

  const deltas = {
    demo: now.demo - prev.demo,
    walkin: now.walkin - prev.walkin,
    formfill: now.formfill - prev.formfill,
    enroll: now.enroll - prev.enroll,
    d2w_pp: ratesNow.d2w - ratesPrev.d2w,
    w2f_pp: ratesNow.w2f - ratesPrev.w2f,
    f2e_pp: ratesNow.f2e - ratesPrev.f2e,
  };

  return { prev, now, mtd, ratesPrev, ratesNow, deltas };
}

function generateRCA(fullMetrics, availableWeeks) {
  const mk = (stage, why, recommendation, status) => ({ stage, why, recommendation, status });

  const weeksSorted = [...(availableWeeks || [])];
  const weekNow = weeksSorted[weeksSorted.length - 1] || "Selected Week";
  const weekPrev = weeksSorted[weeksSorted.length - 2] || weekNow;

  const { prev, now, mtd, ratesNow, ratesPrev, deltas } = computeStatsForWeeks(fullMetrics, weekNow, weekPrev);

  const d2wStatus = judgeRate(ratesNow.d2w, THRESH.demoToWalkin);
  const w2fStatus = judgeRate(ratesNow.w2f, THRESH.walkinToFormFill);
  const f2eStatus = judgeRate(ratesNow.f2e, THRESH.formFillToEnroll);

  const demoStable = Math.abs(deltas.demo) <= Math.max(2, 0.05 * (prev.demo || 1));
  const walkinStable = Math.abs(deltas.walkin) <= Math.max(2, 0.05 * (prev.walkin || 1));
  const formStable = Math.abs(deltas.formfill) <= Math.max(2, 0.05 * (prev.formfill || 1));

  const convCandidates = [
    { k: "Demo→Walkin", v: deltas.d2w_pp },
    { k: "Walkin→Form Fill", v: deltas.w2f_pp },
    { k: "Form Fill→Enroll", v: deltas.f2e_pp },
  ].sort((a, b) => a.v - b.v);

  const volCandidates = [
    { k: "Demo", v: deltas.demo },
    { k: "Walkin", v: deltas.walkin },
    { k: "Form Fill", v: deltas.formfill },
    { k: "Enrollment", v: deltas.enroll },
  ].sort((a, b) => a.v - b.v);

  const worstConv = convCandidates[0];
  const worstVol = volCandidates[0];
  const primaryIsConv = worstConv.v < 0;

  const cards = [];

  cards.push(
    mk(
      "Primary Breakpoint",
      primaryIsConv
        ? `${worstConv.k} conversion dropped ${formatPP(worstConv.v)} in selected week.`
        : `${worstVol.k} volume moved ${formatDelta(worstVol.v)} in selected week.`,
      primaryIsConv
        ? "Plug this leakage first—volume push without conversion fix won’t translate into enrollments."
        : "Validate lead supply + staffing coverage; stabilise execution first.",
      primaryIsConv ? "rose" : "amber"
    )
  );

  cards.push(
    mk(
      "Week Snapshot",
      `Selected week: Demo ${now.demo} | Walkin ${now.walkin} | Form Fill ${now.formfill} | Enroll ${now.enroll}.`,
      "Use this as your quick scan before drilling into the leaking step.",
      "indigo"
    )
  );

  // Walkin RCA
  {
    let ground = "";
    let whys = [];
    if (deltas.d2w_pp < -3 && demoStable) {
      ground = "Walk-ins are lower due to conversion drop (no-show / connect depth), not demo volume.";
      whys = [
        "Same-day confirmation + reminder cadence inconsistent.",
        "Low connect persistence → unconfirmed demos turn into no-shows.",
        "Reschedules not re-anchored to a committed slot.",
      ];
    } else {
      ground = "Walk-in step looks stable; focus shifts to counselling → form fill conversion.";
      whys = ["If form fill is weak, it’s likely counselling quality/friction rather than walk-in supply."];
    }

    cards.push(
      mk(
        "Walkin — RCA",
        `D→W: ${ratesPrev.d2w.toFixed(0)}%→${ratesNow.d2w.toFixed(0)}% (${formatPP(deltas.d2w_pp)}). Ground: ${ground}`,
        `Why to validate: ${whys.join(" ")}`,
        d2wStatus
      )
    );
  }

  // Form Fill RCA
  {
    let ground = "";
    let whys = [];
    if (deltas.w2f_pp < -3 && walkinStable) {
      ground = "Form fill softness is conversion-led (walk-ins exist but not converting).";
      whys = [
        "Pitch inconsistency / weak need diagnosis before form ask.",
        "Parent not present at walk-in, decision deferred.",
        "Form friction: docs/fees clarity causing drop-off.",
      ];
    } else {
      ground = "Form fill looks stable; closure quality likely drives enrollment movement.";
      whys = ["If enrollment is weak, check closure cadence + objection handling."];
    }

    cards.push(
      mk(
        "Form Fill — RCA",
        `W→F: ${ratesPrev.w2f.toFixed(0)}%→${ratesNow.w2f.toFixed(0)}% (${formatPP(deltas.w2f_pp)}). Ground: ${ground}`,
        `Why to validate: ${whys.join(" ")}`,
        w2fStatus
      )
    );
  }

  // Enrollment RCA
  {
    let ground = "";
    let whys = [];
    if (deltas.f2e_pp < -3 && formStable) {
      ground = "Enrollment drop is closure-quality led: forms exist, but conversions to enroll fell.";
      whys = [
        "Fee objection handling weak / offer clarity not crisp.",
        "Follow-up cadence delayed (missed 24-hour closure window).",
        "Batch timing/seat availability mismatch causing deferrals.",
      ];
    } else {
      ground = "Enrollment looks stable; scale volume with guardrails.";
      whys = ["Maintain same-day closure discipline; track reason codes for losses and coach accordingly."];
    }

    cards.push(
      mk(
        "Enrollment — RCA",
        `F→E: ${ratesPrev.f2e.toFixed(0)}%→${ratesNow.f2e.toFixed(0)}% (${formatPP(deltas.f2e_pp)}). Ground: ${ground}`,
        `Why to validate: ${whys.join(" ")}`,
        f2eStatus
      )
    );
  }

  const mtdNote = `MTD: Demo ${mtd.demo} | Walkin ${mtd.walkin} | Form Fill ${mtd.formfill} | Enroll ${mtd.enroll}.`;

  const conclusion = primaryIsConv
    ? `Overall: week performance is conversion-led leakage (${worstConv.k} ${formatPP(worstConv.v)}). Fix leakage first.`
    : `Overall: week performance is volume-led (${worstVol.k} ${formatDelta(worstVol.v)}). Stabilise lead flow + coverage.`;

  return { cards: cards.slice(0, 5), conclusion, mtdNote };
}

/** UI components */
const StatCard = ({ title, value, sub, icon: Icon, badge }) => {
  const pill = statusPalette[badge?.status || "slate"]?.pill || statusPalette.slate.pill;
  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm transition-all hover:shadow-md">
      <div className="flex justify-between items-start mb-2">
        <div className={cls("p-2 rounded-xl", badge?.bg || "bg-slate-700")}>
          {Icon && <Icon size={18} className="text-white" />}
        </div>
        {badge?.text ? (
          <span className={cls("text-[10px] font-black px-2 py-1 rounded-full", pill)}>{badge.text}</span>
        ) : null}
      </div>
      <p className="text-slate-500 text-[10px] font-bold uppercase tracking-wider">{title}</p>
      <div className="flex items-baseline gap-2 mt-1">
        <h3 className="text-2xl font-black text-slate-800 tracking-tight">{value}</h3>
        <p className="text-[10px] text-slate-400 font-medium">{sub}</p>
      </div>
    </div>
  );
};

const InsightCard = ({ item }) => {
  const sc = statusPalette[item.status] || statusPalette.slate;
  return (
    <div className={cls("p-5 rounded-2xl bg-white/5 border-l-4 backdrop-blur-sm", sc.border)}>
      <p className={cls("text-[10px] font-black uppercase mb-1 tracking-widest", sc.text)}>{item.stage}</p>
      <p className="text-sm font-black text-white mb-2 leading-tight">“ {item.why} ”</p>
      <div className="bg-white/10 p-3 rounded-xl border border-white/5">
        <p className="text-[10px] text-slate-400 font-bold uppercase mb-1 tracking-tighter">Recommendation</p>
        <p className="text-[11px] text-indigo-300 leading-relaxed italic font-medium tracking-tight">{item.recommendation}</p>
      </div>
    </div>
  );
};

export default function Dashboard() {
  const [model, setModel] = useState({ clusters: {}, availableWeeks: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedCluster, setSelectedCluster] = useState("");
  const [selectedCentre, setSelectedCentre] = useState("");
  const [timeframe, setTimeframe] = useState("Month");
  const [searchCentre, setSearchCentre] = useState("");

  const labels = funnelLabels();

  async function fetchData() {
    setLoading(true);
    setError(null);

    try {
      const [mtdRes, weeklyRes] = await Promise.all([fetch(MTD_CSV_URL), fetch(WEEKLY_CSV_URL)]);
      if (!mtdRes.ok) throw new Error("MTD CSV fetch failed (check publish permissions).");
      if (!weeklyRes.ok) throw new Error("Weekly CSV fetch failed (check publish permissions).");

      const [mtdText, weeklyText] = await Promise.all([mtdRes.text(), weeklyRes.text()]);

      const mtdModel = parseMTDCSV(mtdText);
      const weeklyModel = parseWeeklyRangeCSV(weeklyText);

      const merged = mergeModels(mtdModel, weeklyModel);
      merged.availableWeeks = weeklyModel.availableWeeks || [];

      // derive MTD funnelSets + RCA
      Object.entries(merged.clusters).forEach(([region, rNode]) => {
        Object.entries(rNode.centres).forEach(([centre, cNode]) => {
          cNode.funnelSets = {
            month: labels.map(({ key, label }) => ({ stage: label, ...safeMetric(cNode.fullMetrics, key).month })),
          };
          const rca = generateRCA(cNode.fullMetrics, merged.availableWeeks);
          cNode.insights = rca.cards;
          cNode.conclusion = rca.conclusion;
          cNode.mtdNote = rca.mtdNote;
        });
      });

      const regions = Object.keys(merged.clusters || {}).sort();
      if (regions.length === 0) throw new Error("No Region/Cluster detected after parsing.");

      const firstCluster = regions[0];
      const centres = Object.keys(merged.clusters[firstCluster].centres || {}).sort();
      const firstCentre = centres[0] || "";

      setModel(merged);
      setSelectedCluster(firstCluster);
      setSelectedCentre(firstCentre);
      setTimeframe("Month");
    } catch (e) {
      setError(e?.message || "Failed to load data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clusterKeys = useMemo(() => Object.keys(model?.clusters || {}).sort(), [model]);

  const centreKeys = useMemo(() => {
    const c = model?.clusters?.[selectedCluster];
    const all = Object.keys(c?.centres || {}).sort();
    const q = searchCentre.trim().toLowerCase();
    if (!q) return all;
    return all.filter((x) => x.toLowerCase().includes(q));
  }, [model, selectedCluster, searchCentre]);

  const current = useMemo(() => {
    const c = model?.clusters?.[selectedCluster];
    return c?.centres?.[selectedCentre] || null;
  }, [model, selectedCluster, selectedCentre]);

  const timeframeTabs = useMemo(() => {
    return [{ id: "Month", label: "MTD Pulse" }, ...(model.availableWeeks || []).map((w) => ({ id: w, label: w }))];
  }, [model.availableWeeks]);

  const displayFunnel = useMemo(() => {
    if (!current) return [];
    if (timeframe === "Month") return current.funnelSets?.month || [];
    return labels.map(({ key, label }) => {
      const w = current.fullMetrics?.[key]?.weeks?.[timeframe] || { target: 0, ach: 0 };
      return { stage: label, target: w.target, ach: w.ach };
    });
  }, [current, timeframe, labels]);

  const trendData = useMemo(() => {
    if (!current) return [];
    const weeks = model.availableWeeks || [];
    if (weeks.length < 1) return [];
    const wNow = weeks[weeks.length - 1];
    return labels.map(({ key, label }) => ({
      stage: label,
      now: current.fullMetrics?.[key]?.weeks?.[wNow]?.ach || 0,
    }));
  }, [current, model.availableWeeks, labels]);

  function badgeFor(stageRow, idx) {
    if (timeframe !== "Month") return null;
    const pctVal = Math.max(0, stageRow.achPct || 0);
    const status = pctVal >= 80 ? "emerald" : pctVal >= 50 ? "amber" : "rose";
    return { text: `${Math.round(pctVal)}% Ach.`, status, bg: labels[idx]?.bg || "bg-slate-700" };
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <Loader2 className="text-indigo-600 animate-spin mb-4" size={48} />
        <p className="text-slate-400 font-black uppercase tracking-widest text-[10px] animate-pulse">
          Processing Admissions Data...
        </p>
      </div>
    );
  }

  if (error || !current) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="bg-white p-8 rounded-3xl shadow-xl border border-slate-200 max-w-md">
          <AlertCircle size={48} className="text-rose-500 mx-auto mb-4" />
          <h2 className="text-xl font-black mb-2 uppercase">Fix Needed</h2>
          <p className="text-slate-500 text-sm mb-6 leading-relaxed">
            {error || "No data found. Check CSV publish permissions."}
          </p>
          <button
            onClick={fetchData}
            className="w-full bg-slate-900 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 hover:bg-black transition-all shadow-lg"
          >
            <RefreshCcw size={18} /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex font-sans text-slate-900 overflow-hidden">
      {/* Sidebar */}
      <div className="w-72 bg-[#0F172A] flex flex-col py-8 border-r border-slate-800 shrink-0">
        <div className="px-6 mb-10 flex items-center gap-3">
          <div className="bg-indigo-500 p-2 rounded-xl shadow-lg shadow-indigo-500/20">
            <GraduationCap size={22} className="text-white" />
          </div>
          <span className="text-white font-black text-lg hidden md:block tracking-tight uppercase">
            RCA Automation
          </span>
        </div>

        <div className="flex-1 overflow-y-auto px-3 space-y-3">
          <div>
            <p className="px-3 text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">
              Select Cluster
            </p>
            <div className="space-y-1">
              {clusterKeys.map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    setSelectedCluster(k);
                    setSearchCentre("");
                    const centres = Object.keys(model.clusters[k].centres || {}).sort();
                    setSelectedCentre(centres[0] || "");
                  }}
                  className={cls(
                    "w-full text-left p-3 rounded-xl text-xs font-black transition-all",
                    selectedCluster === k
                      ? "bg-indigo-600 text-white shadow-lg"
                      : "text-slate-400 hover:bg-slate-800"
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="px-3 text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">
              Select Centre
            </p>
            <div className="px-3 mb-2">
              <input
                value={searchCentre}
                onChange={(e) => setSearchCentre(e.target.value)}
                placeholder="Search centre…"
                className="w-full rounded-xl bg-slate-800/70 border border-slate-700 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1 max-h-[420px] overflow-y-auto pr-1">
              {centreKeys.map((ct) => (
                <button
                  key={ct}
                  onClick={() => setSelectedCentre(ct)}
                  className={cls(
                    "w-full text-left p-3 rounded-xl text-xs font-black transition-all",
                    selectedCentre === ct ? "bg-slate-700 text-white" : "text-slate-400 hover:bg-slate-800"
                  )}
                >
                  {ct}
                </button>
              ))}
              {centreKeys.length === 0 ? (
                <p className="text-xs text-slate-500 px-3 py-4 italic">
                  No centres match your search.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-white/90 backdrop-blur-md border-b border-slate-200 px-8 py-4 flex items-center justify-between z-10">
          <div>
            <div className="flex items-center gap-2 mb-0.5 text-[10px] font-black uppercase tracking-widest text-slate-400">
              <span className="text-indigo-600">
                {selectedCentre} • {selectedCluster}
              </span>
              <span>•</span>
              <span>{timeframe === "Month" ? "MTD Overview" : `Weekly Range: ${timeframe}`}</span>
            </div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight uppercase">
              Performance Hub
            </h1>
          </div>

          <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
            {timeframeTabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setTimeframe(tab.id)}
                className={cls(
                  "px-5 py-2 rounded-lg text-xs font-black transition-all",
                  timeframe === tab.id ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            onClick={fetchData}
            className="bg-slate-900 text-white p-2.5 rounded-xl hover:bg-black transition-transform active:scale-95"
          >
            <RefreshCcw size={16} />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto p-8 space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {displayFunnel.map((f, idx) => {
              const meta = labels[idx];
              const Icon = meta?.icon || BookOpen;
              const badge = badgeFor(f, idx);
              return (
                <StatCard
                  key={f.stage}
                  title={f.stage}
                  value={f.ach}
                  sub={`vs ${f.target} Tar`}
                  icon={Icon}
                  badge={badge}
                />
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Charts */}
            <div className="lg:col-span-8 space-y-6">
              <div className="bg-white p-8 rounded-[2rem] border border-slate-200 shadow-sm">
                <h3 className="font-black text-slate-900 flex items-center gap-2 text-lg uppercase mb-10 tracking-tight">
                  <BarChart3 size={20} className="text-indigo-600" /> Target Fulfillment Comparison
                </h3>
                <div className="h-[350px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={displayFunnel} barGap={12}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="stage" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10, fontWeight: 900 }} dy={10} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                      <Tooltip contentStyle={{ borderRadius: "16px", border: "none", boxShadow: "0 20px 25px -5px rgba(0,0,0,0.1)" }} cursor={{ fill: "#f8fafc" }} />
                      <Bar dataKey="target" name="Goal" fill="#E2E8F0" radius={[4, 4, 4, 4]} barSize={40} />
                      <Bar dataKey="ach" name="Achieved" fill="#4F46E5" radius={[4, 4, 4, 4]} barSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white p-8 rounded-[2rem] border border-slate-200 shadow-sm">
                <h3 className="font-black text-slate-900 flex items-center gap-2 text-lg uppercase tracking-tight mb-8">
                  <Clock size={20} className="text-emerald-500" /> Weekly Snapshot (Latest Range)
                </h3>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={trendData}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="stage" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10, fontWeight: 900 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="now" name="Selected Week Ach" fill="#6366F1" radius={[4, 4, 0, 0]} barSize={30} />
                      <Line type="monotone" dataKey="now" name="Trajectory" stroke="#10B981" strokeWidth={3} dot={{ r: 4 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Strategic RCA */}
            <div className="lg:col-span-4 flex flex-col gap-6">
              <div className="bg-[#0F172A] text-white p-8 rounded-[2rem] shadow-xl flex flex-col h-full relative overflow-hidden">
                <h3 className="font-black mb-3 flex items-center gap-2 text-lg uppercase tracking-tight text-indigo-400 relative z-10">
                  <Lightbulb size={20} /> Strategic RCA
                </h3>

                <p className="text-[11px] text-slate-400 mb-6 leading-relaxed relative z-10">
                  {current.mtdNote}
                </p>

                <div className="space-y-4 flex-1 relative z-10 overflow-y-auto max-h-[560px] pr-2">
                  {(current.insights || []).map((item, idx) => (
                    <InsightCard key={idx} item={item} />
                  ))}
                </div>

                <div className="mt-6 bg-white/5 border border-white/10 rounded-2xl p-4 relative z-10">
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">
                    Overall Conclusion
                  </p>
                  <p className="text-[12px] font-extrabold text-white leading-relaxed">
                    {current.conclusion}
                  </p>
                </div>

                <div className="absolute -right-24 -bottom-24 w-64 h-64 rounded-full bg-indigo-600/20 blur-2xl" />
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}