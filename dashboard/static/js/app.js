/**
 * HumanifyAI dashboard — handles API calls and DOM updates.
 * No external dependencies; plain vanilla JS.
 *
 * Security notes:
 *  - All text is inserted via textContent / value, never innerHTML with user data.
 *  - API responses that render into the DOM are escaped before display.
 */

"use strict";

const $ = (id) => document.getElementById(id);

// ── DOM refs ──────────────────────────────────────────────────────────────
const inputText    = $("inputText");
const outputText   = $("outputText");
const placeholder  = $("outputPlaceholder");
const charCount    = $("charCount");
const analyzeBtn   = $("analyzeBtn");
const transformBtn = $("transformBtn");
const copyBtn      = $("copyBtn");
const sampleBtn    = $("sampleBtn");
const errorBanner  = $("errorBanner");
const errorMsg     = $("errorMsg");
const scoreSection = $("scoreSection");
const suggestionsSection = $("suggestionsSection");
const featuresSection    = $("featuresSection");
const requestStatus = $("requestStatus");
let draftRevision = 0;

// ── Char counter ──────────────────────────────────────────────────────────
inputText.addEventListener("input", () => {
  const len = inputText.value.length;
  charCount.textContent = `${len.toLocaleString()} / 10,000`;
  charCount.style.color = len > 9000 ? "#f87171" : "";
  invalidateDraft();
});

for (const id of ["optContractions", "optFormal", "optVariety", "optPassive"]) {
  $(id).addEventListener("change", invalidateDraft);
}

sampleBtn.addEventListener("click", () => {
  inputText.value = "In conclusion, it is important to note that the implementation of this strategy will facilitate better outcomes. Furthermore, the team does not need to utilize every available tool in order to make progress.";
  inputText.dispatchEvent(new Event("input"));
  inputText.focus();
});

// ── Copy button ───────────────────────────────────────────────────────────
copyBtn.addEventListener("click", () => {
  navigator.clipboard.writeText(outputText.value).then(() => {
    copyBtn.textContent = "Copied!";
    setTimeout(() => { copyBtn.textContent = "Copy"; }, 2000);
  }).catch(() => showError("Copy failed. Select the output text and copy it manually."));
});

$("closeErrorBtn").addEventListener("click", clearError);

// ── Buttons ───────────────────────────────────────────────────────────────
analyzeBtn.addEventListener("click", () => runAnalyze());
transformBtn.addEventListener("click", () => runTransform());

// ── API helpers ───────────────────────────────────────────────────────────
function getOptions() {
  return {
    use_contractions: $("optContractions").checked,
    simplify_formal:  $("optFormal").checked,
    vary_sentences:   $("optVariety").checked,
    rewrite_passive:  $("optPassive").checked,
  };
}

function setLoading(activeButton = null) {
  for (const button of [analyzeBtn, transformBtn]) {
    button.disabled = activeButton !== null;
    button.classList.toggle("loading", button === activeButton);
  }
  requestStatus.textContent = activeButton === analyzeBtn ? "Analyzing draft…"
    : activeButton === transformBtn ? "Rewriting draft…" : "";
}

function clearResults() {
  placeholder.hidden = false;
  outputText.hidden = true;
  outputText.value = "";
  copyBtn.hidden = true;
  scoreSection.hidden = true;
  suggestionsSection.hidden = true;
  featuresSection.hidden = true;
}

function invalidateDraft() {
  draftRevision += 1;
  clearError();
  clearResults();
  setLoading();
}

function showError(msg) {
  errorMsg.textContent = msg;
  errorBanner.hidden = false;
}

function clearError() {
  errorBanner.hidden = true;
}

async function apiPost(endpoint, body) {
  const res = await fetch(endpoint, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = Array.isArray(data.detail)
      ? data.detail.map((item) => item.msg || "Invalid input").join("; ")
      : data.detail;
    throw new Error(detail || `Server error ${res.status}`);
  }
  return data;
}

// ── Analyze only ──────────────────────────────────────────────────────────
async function runAnalyze() {
  const text = inputText.value.trim();
  if (!text) { showError("Please enter some text first."); return; }

  clearError();
  clearResults();
  const revision = ++draftRevision;
  setLoading(analyzeBtn);

  try {
    const result = await apiPost("/api/v1/analyze", { text });
    if (revision !== draftRevision) return;
    renderScoreCard("beforeScore", "beforeGrade", "beforeMeta", result);
    $("afterCard").hidden = true;
    $("improvement").textContent = "";
    scoreSection.hidden = false;
    renderSuggestions(result.suggestions);
    renderFeatures(result.features);
  } catch (err) {
    if (revision === draftRevision) showError(err.message);
  } finally {
    if (revision === draftRevision) setLoading();
  }
}

// ── Transform ─────────────────────────────────────────────────────────────
async function runTransform() {
  const text = inputText.value.trim();
  if (!text) { showError("Please enter some text first."); return; }

  clearError();
  clearResults();
  const revision = ++draftRevision;
  setLoading(transformBtn);

  try {
    const result = await apiPost("/api/v1/transform", {
      text,
      options: getOptions(),
    });
    if (revision !== draftRevision) return;

    // Show output
    placeholder.hidden = true;
    outputText.hidden  = false;
    outputText.value          = result.transformed_text;
    copyBtn.hidden            = false;

    // Scores
    renderScoreCard("beforeScore", "beforeGrade", "beforeMeta", result.before_score);
    renderScoreCard("afterScore", "afterGrade", null, result.after_score);

    const imp = result.improvement;
    const impEl = $("improvement");
    impEl.textContent = (imp >= 0 ? "+" : "") + imp.toFixed(1) + " pts";
    impEl.className   = "improvement " + (imp >= 0 ? "positive" : "negative");

    $("afterCard").hidden = false;
    scoreSection.hidden   = false;

    renderSuggestions(result.after_score.suggestions);
    renderFeatures(result.after_score.features);
  } catch (err) {
    if (revision === draftRevision) showError(err.message);
  } finally {
    if (revision === draftRevision) setLoading();
  }
}

// ── Render helpers ────────────────────────────────────────────────────────
function renderScoreCard(scoreId, gradeId, metaId, data) {
  const scoreEl = $(scoreId);
  const gradeEl = $(gradeId);

  scoreEl.textContent = data.score.toFixed(1);

  // Color the score based on value
  if (data.score >= 70) {
    scoreEl.style.color = "#34d399";
  } else if (data.score >= 50) {
    scoreEl.style.color = "#fbbf24";
  } else {
    scoreEl.style.color = "#f87171";
  }

  gradeEl.textContent = `Grade ${data.grade}`;

  if (metaId) {
    $(metaId).textContent = `${data.word_count} words · ${data.sentence_count} sentences`;
  }
}

function renderSuggestions(suggestions) {
  const list = $("suggestionsList");
  list.innerHTML = "";    // safe — no user data inserted here

  if (!suggestions || suggestions.length === 0) {
    suggestionsSection.hidden = true;
    return;
  }

  suggestions.forEach((tip) => {
    const li = document.createElement("li");
    li.textContent = tip;    // textContent, not innerHTML
    list.appendChild(li);
  });

  suggestionsSection.hidden = false;
}

function renderFeatures(features) {
  const grid = $("featuresGrid");
  grid.innerHTML = "";    // safe — keys/values are numbers from our own API

  if (!features || Object.keys(features).length === 0) {
    featuresSection.hidden = true;
    return;
  }

  Object.entries(features).forEach(([name, value]) => {
    const item  = document.createElement("div");
    item.className = "feature-item";

    const label = document.createElement("div");
    label.className   = "feature-name";
    label.textContent = name.replace(/_/g, " ");

    const barWrap = document.createElement("div");
    barWrap.className = "feature-bar-wrap";

    const bar = document.createElement("div");
    bar.className = "feature-bar";
    bar.style.width = `${Math.min(100, value)}%`;
    bar.style.background = barColor(value);

    const val = document.createElement("div");
    val.className   = "feature-val";
    val.textContent = value.toFixed(1);

    barWrap.appendChild(bar);
    item.append(label, barWrap, val);
    grid.appendChild(item);
  });

  featuresSection.hidden = false;
}

function barColor(value) {
  if (value >= 75) return "#34d399";
  if (value >= 50) return "#fbbf24";
  return "#f87171";
}
