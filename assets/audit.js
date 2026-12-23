(function () {
  "use strict";

  const CHECKS = [
    {
      key: "remotes",
      title: "RemoteEvent Input Trust",
      why: "Exploiters can forge client arguments to deal arbitrary damage, grant rewards, skip costs, or affect another player's objects.",
      fix: "Validate argument types and Instance classes on the server; check permissions and ownership; recompute damage, prices, and rewards from server state."
    },
    {
      key: "cooldowns",
      title: "Rate Limiting, Range & Cleanup",
      why: "Remote spam and impossible-range actions can bypass gameplay rules, while stale per-player entries retain memory after players leave.",
      fix: "Add server-side os.clock() throttles, distance and alive-state guards, and Players.PlayerRemoving cleanup for every per-player table."
    },
    {
      key: "datastore",
      title: "DataStore & Reward Integrity",
      why: "Duplicate callbacks or retries can pay twice, and unvalidated values or failed saves can corrupt progression and player purchases.",
      fix: "Make reward transactions idempotent, validate values before writing, bound retries with backoff, and surface save failures for safe retry or reconciliation."
    },
    {
      key: "strict",
      title: "AI-Generated Code Hotspots",
      why: "Unchecked nil paths and timing races can break under real player timing, while loose types hide integration errors until production.",
      fix: "Enable --!strict at the affected boundary, add explicit type and nil guards, and replace wait()-dependent reward logic with deterministic state transitions."
    },
    {
      key: "leaks",
      title: "Connection & Loop Leaks",
      why: "Repeated Heartbeat or .Touched connections and unbounded tasks continue running after their owner is gone, causing duplicate effects and worsening lag.",
      fix: "Store and Disconnect connections, cancel superseded tasks, bound loop iterations, and clean up on destruction, death, and player removal."
    },
    {
      key: "scale",
      title: "Multi-Player Latency & Mobile UX",
      why: "High remote frequency, excess replication, and desktop-only interactions can turn a single-player success into multiplayer rubber-banding and unusable mobile controls.",
      fix: "Profile a populated test server, batch noncritical replication, move expensive work off hot paths, and test touch targets and HUD behavior on mobile."
    }
  ];
  const RESPONSE_LABELS = ["Protected", "Unsure / Partial", "Exposed / Missing"];

  const form = document.getElementById("audit-form");
  const scoreEl = document.getElementById("audit-score");
  const bandEl = document.getElementById("audit-band");
  const progressEl = document.getElementById("audit-progress");
  const meterEl = document.getElementById("audit-meter");
  const meterFill = document.getElementById("audit-meter-fill");
  const findingsEl = document.getElementById("audit-findings");
  const copyBtn = document.getElementById("audit-copy");
  const sendLink = document.getElementById("audit-send");
  const resetBtn = document.getElementById("audit-reset");
  const toast = document.getElementById("toast");
  if (!form || !scoreEl || !bandEl || !findingsEl || !copyBtn || !sendLink || !resetBtn) return;

  let currentReport = "";
  let toastTimer = null;

  function showToast(message, isSuccess) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle("is-success", Boolean(isSuccess));
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("is-visible");
    }, 2400);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () {
        return legacyCopy(text);
      });
    }
    return legacyCopy(text);
  }

  function legacyCopy(text) {
    return new Promise(function (resolve, reject) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try {
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error("Copy command returned false"));
      } catch (err) {
        document.body.removeChild(ta);
        reject(err);
      }
    });
  }

  function getResults() {
    return CHECKS.map(function (check, index) {
      const selected = form.querySelector('input[name="' + check.key + '"]:checked');
      return Object.assign({}, check, { score: selected ? Number(selected.value) : null, order: index });
    });
  }

  function getBand(score) {
    if (score >= 7) return { label: "High Risk", key: "high" };
    if (score >= 3) return { label: "Moderate Risk", key: "moderate" };
    return { label: "Low Observed Risk", key: "low" };
  }

  function buildReport(results, score, band, answered) {
    const flagged = results.filter(function (result) {
      return result.score !== null && result.score >= 1;
    }).sort(function (a, b) {
      return b.score - a.score || a.order - b.order;
    });
    const lines = [
      "# 5-Minute Roblox Exploit & Lag Self-Audit",
      "",
      "Score: " + score + " / 12 — " + band.label,
      "Answered: " + answered + " / " + CHECKS.length,
      "",
      "Self-diagnostic only; this is not a formal penetration test.",
      "",
      "## Prioritized Findings"
    ];
    if (!flagged.length) {
      lines.push("", "No items flagged as Unsure / Partial or Exposed / Missing.");
    }
    flagged.forEach(function (result) {
      lines.push(
        "",
        "### " + result.title + " — " + RESPONSE_LABELS[result.score] + " (" + result.score + ")",
        "- Why it breaks: " + result.why,
        "- First fix to apply: " + result.fix
      );
    });
    return lines.join("\n");
  }

  function appendFindingText(item, label, text) {
    const paragraph = document.createElement("p");
    const strong = document.createElement("strong");
    strong.textContent = label;
    paragraph.appendChild(strong);
    paragraph.appendChild(document.createTextNode(" " + text));
    item.appendChild(paragraph);
  }

  function renderFindings(results) {
    const flagged = results.filter(function (result) {
      return result.score !== null && result.score >= 1;
    }).sort(function (a, b) {
      return b.score - a.score || a.order - b.order;
    });
    findingsEl.replaceChildren();
    if (!flagged.length) {
      const empty = document.createElement("li");
      empty.className = "audit-empty";
      empty.textContent = "No flagged items yet. Select “Unsure / Partial” or “Exposed / Missing” on a check to add it here.";
      findingsEl.appendChild(empty);
      return;
    }
    flagged.forEach(function (result) {
      const item = document.createElement("li");
      item.className = "audit-finding";
      item.setAttribute("data-finding", result.key);
      item.setAttribute("data-score", String(result.score));

      const head = document.createElement("div");
      head.className = "audit-finding-head";
      const title = document.createElement("h4");
      title.textContent = result.title;
      const response = document.createElement("span");
      response.className = "audit-response";
      response.textContent = RESPONSE_LABELS[result.score] + " (" + result.score + ")";
      head.appendChild(title);
      head.appendChild(response);
      item.appendChild(head);
      appendFindingText(item, "Why it breaks:", result.why);
      appendFindingText(item, "First fix to apply:", result.fix);
      findingsEl.appendChild(item);
    });
  }

  function render() {
    const results = getResults();
    const answered = results.filter(function (result) {
      return result.score !== null;
    }).length;
    const score = results.reduce(function (total, result) {
      return total + (result.score || 0);
    }, 0);
    const band = getBand(score);
    const flaggedKeys = results.filter(function (result) {
      return result.score !== null && result.score >= 1;
    }).map(function (result) {
      return result.key;
    });

    scoreEl.textContent = score + " / 12";
    bandEl.textContent = band.label;
    bandEl.setAttribute("data-risk", band.key);
    progressEl.textContent = answered + " of " + CHECKS.length + " checks answered.";
    if (meterEl && meterFill) {
      meterFill.style.width = (score / 12) * 100 + "%";
      meterEl.setAttribute("data-risk", band.key);
      meterEl.setAttribute("aria-valuenow", String(score));
      meterEl.setAttribute("aria-valuetext", score + " out of 12, " + band.label);
    }
    sendLink.setAttribute("href", "../?from=audit&flags=" + flaggedKeys.join(",") + "#contact");
    renderFindings(results);
    currentReport = buildReport(results, score, band, answered);
  }

  form.addEventListener("change", render);
  copyBtn.addEventListener("click", function () {
    copyText(currentReport).then(function () {
      showToast("Audit report copied as Markdown.", true);
    }).catch(function () {
      showToast("Clipboard unavailable — allow clipboard access and try again.", false);
    });
  });
  resetBtn.addEventListener("click", function () {
    form.reset();
    render();
    showToast("Audit reset.", true);
  });

  render();
})();
