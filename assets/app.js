(function () {
  "use strict";

  const DISCORD_HANDLE = "ave01";
  const AUDIT_FLAG_KEYS = ["remotes", "cooldowns", "datastore", "strict", "leaks", "scale"];
  function getAuditPrefillFlags(search) {
    const params = new URLSearchParams(search);
    if (params.get("from") !== "audit") return [];
    const requestedFlags = (params.get("flags") || "").split(",");
    return AUDIT_FLAG_KEYS.filter(function (key) {
      return requestedFlags.indexOf(key) !== -1;
    });
  }

  const AUDIT_PREFILL_NOTES = {
    remotes: "RemoteEvent Input Trust: validate client args, types, and server-owned outcomes.",
    cooldowns: "Rate Limiting, Range & Cleanup: per-player throttles, distance checks, PlayerRemoving cleanup.",
    datastore: "DataStore & Reward Integrity: idempotent rewards, bounded retries, save-failure handling.",
    strict: "AI-Generated Code Hotspots: --!strict types, nil guards, replace wait() race conditions.",
    leaks: "Connection & Loop Leaks: check Heartbeat/.Touched connections, bounded loops, cleanup paths.",
    scale: "Multi-Player Latency & Mobile UX: replication load, server hot paths, mobile controls under load."
  };

  /* Exact Before / After Luau rescue scripts */
  const BEFORE_LUAU = [
    "local DealDamage = game.ReplicatedStorage.DealDamage",
    "local RunService = game:GetService(\"RunService\")",
    "",
    "DealDamage.OnServerEvent:Connect(function(player, target, damage, reward)",
    "\t-- [1] Trusts client for damage, reward, and target",
    "\ttarget.Humanoid.Health -= damage",
    "",
    "\t-- [2] No cooldown, range, or alive/enemy checks",
    "\t-- [3] Leaks a new Heartbeat connection on every hit",
    "\tlocal elapsed = 0",
    "\tRunService.Heartbeat:Connect(function(dt)",
    "\t\telapsed += dt",
    "\t\tif elapsed >= 1 then",
    "\t\t\ttarget.Humanoid.Health -= 5",
    "\t\t\telapsed = 0",
    "\t\tend",
    "\tend)",
    "",
    "\t-- [4] Unguarded indexing + deprecated wait() race (double rewards)",
    "\twait(0.1)",
    "\tif target.Humanoid.Health <= 0 then",
    "\t\tplayer.leaderstats.Coins.Value += reward",
    "\tend",
    "end)"
  ].join("\n");

  const AFTER_LUAU = [
    "--!strict",
    "local Players = game:GetService(\"Players\")",
    "local ReplicatedStorage = game:GetService(\"ReplicatedStorage\")",
    "local CollectionService = game:GetService(\"CollectionService\")",
    "",
    "local DealDamage = ReplicatedStorage:WaitForChild(\"DealDamage\") :: RemoteEvent",
    "",
    "local MAX_RANGE = 12",
    "local ATTACK_COOLDOWN = 0.45",
    "local SWORD_DAMAGE = 25",
    "local KILL_REWARD = 50",
    "local BURN_TICKS = 3",
    "local BURN_DAMAGE = 5",
    "",
    "local lastAttack: { [Player]: number } = {}",
    "local activeBurns: { [Model]: thread } = {}",
    "",
    "local function applyBurn(target: Model, hum: Humanoid)",
    "\tlocal existing = activeBurns[target]",
    "\tif existing then",
    "\t\ttask.cancel(existing)",
    "\tend",
    "\tactiveBurns[target] = task.spawn(function()",
    "\t\tfor _ = 1, BURN_TICKS do",
    "\t\t\ttask.wait(1)",
    "\t\t\tif not target.Parent or hum.Health <= 0 then break end",
    "\t\t\thum:TakeDamage(BURN_DAMAGE)",
    "\t\tend",
    "\t\tactiveBurns[target] = nil",
    "\tend)",
    "end",
    "",
    "DealDamage.OnServerEvent:Connect(function(player: Player, target: unknown)",
    "\tif typeof(target) ~= \"Instance\" or not target:IsA(\"Model\") then return end",
    "\tif not CollectionService:HasTag(target, \"Enemy\") then return end",
    "",
    "\tlocal now = os.clock()",
    "\tlocal prev = lastAttack[player]",
    "\tif prev and now - prev < ATTACK_COOLDOWN then return end",
    "",
    "\tlocal char = player.Character",
    "\tif not char then return end",
    "\tlocal attackerRoot = char:FindFirstChild(\"HumanoidRootPart\")",
    "\tlocal attackerHum = char:FindFirstChildOfClass(\"Humanoid\")",
    "\tlocal targetRoot = target:FindFirstChild(\"HumanoidRootPart\")",
    "\tlocal targetHum = target:FindFirstChildOfClass(\"Humanoid\")",
    "",
    "\tif not attackerRoot or not attackerRoot:IsA(\"BasePart\") then return end",
    "\tif not attackerHum or attackerHum.Health <= 0 then return end",
    "\tif not targetRoot or not targetRoot:IsA(\"BasePart\") then return end",
    "\tif not targetHum or targetHum.Health <= 0 then return end",
    "\tif (attackerRoot.Position - targetRoot.Position).Magnitude > MAX_RANGE then return end",
    "",
    "\tlastAttack[player] = now",
    "\ttargetHum:TakeDamage(SWORD_DAMAGE)",
    "",
    "\tif targetHum.Health <= 0 then",
    "\t\t-- Production systems route this through an economy service + last-hit attribution",
    "\t\tlocal stats = player:FindFirstChild(\"leaderstats\")",
    "\t\tlocal coins = stats and stats:FindFirstChild(\"Coins\")",
    "\t\tif coins and coins:IsA(\"IntValue\") then",
    "\t\t\tcoins.Value += KILL_REWARD",
    "\t\tend",
    "\telse",
    "\t\tapplyBurn(target, targetHum)",
    "\tend",
    "end)",
    "",
    "Players.PlayerRemoving:Connect(function(player: Player)",
    "\tlastAttack[player] = nil",
    "end)"
  ].join("\n");

  const DIFF_CALLOUTS = [
    {
      id: 1,
      shortLabel: "Server Authority",
      title: "Server authority vs. client-trusted values",
      body:
        "The original remote lets exploiters pass any `target`, `damage`, and `reward`. The hardened handler accepts only `target: unknown`, checks `Instance`/`Model` + `Enemy` tag, and pulls damage (`SWORD_DAMAGE`) and payout (`KILL_REWARD`) strictly from server constants.",
      beforeLines: [4, 5, 6],
      afterLines: [10, 11, 33, 34, 35, 55]
    },
    {
      id: 2,
      shortLabel: "Guards & Cleanup",
      title: "Cooldown, range & alive guards + PlayerRemoving cleanup",
      body:
        "Adds per-player `os.clock()` cooldown throttling, attacker and target alive checks, `MAX_RANGE` distance validation on the server, and `Players.PlayerRemoving` cleanup so disconnected players never leak entries in `lastAttack`.",
      beforeLines: [8],
      afterLines: [8, 9, 37, 38, 39, 49, 51, 52, 69, 70, 71]
    },
    {
      id: 3,
      shortLabel: "Cancellable Burn",
      title: "Bounded cancellable task.spawn burn vs. leaked Heartbeat",
      body:
        "Every hit in the Before script spawns a permanent `Heartbeat` connection that never disconnects. The After script stores one `thread` per target in `activeBurns`, cancels any existing burn before re-applying, stops after `BURN_TICKS`, and clears the table entry.",
      beforeLines: [9, 10, 11, 12, 13, 14, 15, 16, 17],
      afterLines: [12, 13, 16, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 65]
    },
    {
      id: 4,
      shortLabel: "Strict Types & Race",
      title: "--!strict IsA guards + removing wait(0.1) double-reward race",
      body:
        "Replaces blind dot-indexing with `--!strict`, `WaitForChild` typing, and `:IsA()` checks. Removes `wait(0.1)` so rewards evaluate synchronously against the lethal hit rather than racing across concurrent hits and double-paying.",
      beforeLines: [19, 20, 21, 22, 23],
      afterLines: [1, 6, 48, 50, 57, 58, 59, 60, 61, 62, 63]
    }
  ];

  /* Exact integer-safe Robux quote math at DevEx $0.0038/R$ (19/50 cents per R$).
   * groupRobux = ceil(usd / 0.0038)
   * passRobux  = smallest integer p where floor((p * 7) / 10) >= groupRobux
   */
  function calcRobuxQuote(usdInput) {
    const numUsd = Number(usdInput);
    const cents = Math.round(numUsd * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      return { usd: 0, groupRobux: 0, passRobux: 0, netFromPass: 0 };
    }
    const groupRobux = Math.floor((cents * 50 + 18) / 19);
    let passRobux = Math.floor((groupRobux * 10 + 6) / 7);
    while (Math.floor((passRobux * 7) / 10) < groupRobux) {
      passRobux += 1;
    }
    while (passRobux > 0 && Math.floor(((passRobux - 1) * 7) / 10) >= groupRobux) {
      passRobux -= 1;
    }
    return {
      usd: cents / 100,
      groupRobux,
      passRobux,
      netFromPass: Math.floor((passRobux * 7) / 10)
    };
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatNumber(n) {
    return n.toLocaleString("en-US");
  }

  function formatUsd(n) {
    return Number.isInteger(n)
      ? "$" + n.toLocaleString("en-US")
      : "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* Safe single-pass Luau syntax highlighter (always escapes raw HTML first). */
  const LUAU_KEYWORDS = new Set([
    "local", "function", "end", "if", "then", "else", "elseif", "for", "do",
    "return", "and", "or", "not", "nil", "true", "false", "break"
  ]);
  const LUAU_TYPES = new Set([
    "Player", "Model", "Humanoid", "BasePart", "IntValue", "RemoteEvent",
    "Instance", "thread", "number", "unknown"
  ]);
  const LUAU_TOKEN_RE =
    /(--!strict|--[^\n]*|"(?:\\.|[^"\\])*"|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  function highlightLuauLine(line) {
    if (!line) return " ";
    let out = "";
    let lastIndex = 0;
    LUAU_TOKEN_RE.lastIndex = 0;
    let match;
    while ((match = LUAU_TOKEN_RE.exec(line)) !== null) {
      if (match.index > lastIndex) {
        out += escapeHtml(line.slice(lastIndex, match.index));
      }
      const token = match[0];
      const safe = escapeHtml(token);
      if (token === "--!strict") {
        out += '<span class="tok-dir">' + safe + "</span>";
      } else if (token.startsWith("--")) {
        out += '<span class="tok-cmt">' + safe + "</span>";
      } else if (token.startsWith('"')) {
        out += '<span class="tok-str">' + safe + "</span>";
      } else if (/^\d/.test(token)) {
        out += '<span class="tok-num">' + safe + "</span>";
      } else if (LUAU_KEYWORDS.has(token)) {
        out += '<span class="tok-kw">' + safe + "</span>";
      } else if (LUAU_TYPES.has(token)) {
        out += '<span class="tok-type">' + safe + "</span>";
      } else {
        out += safe;
      }
      lastIndex = match.index + token.length;
    }
    if (lastIndex < line.length) {
      out += escapeHtml(line.slice(lastIndex));
    }
    return out;
  }

  /* Toast feedback */
  let toastTimer = null;
  function showToast(message, isSuccess) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle("is-success", Boolean(isSuccess));
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("is-visible");
    }, 2400);
  }

  /* Clipboard helper with textarea execCommand fallback */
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

  function initDiscordCopyButtons() {
    const buttons = document.querySelectorAll("[data-copy-discord]");
    buttons.forEach(function (btn) {
      const stateEl = btn.querySelector(".copy-state");
      const originalLabel = stateEl ? stateEl.textContent : "";
      let resetTimer = null;
      btn.addEventListener("click", function () {
        copyText(DISCORD_HANDLE)
          .then(function () {
            btn.classList.add("is-copied");
            if (stateEl) stateEl.textContent = "Copied!";
            showToast("Copied Discord handle: " + DISCORD_HANDLE, true);
            window.clearTimeout(resetTimer);
            resetTimer = window.setTimeout(function () {
              btn.classList.remove("is-copied");
              if (stateEl) stateEl.textContent = originalLabel;
            }, 2000);
          })
          .catch(function () {
            showToast("Could not copy automatically — Discord: " + DISCORD_HANDLE, false);
          });
      });
    });
  }

  /* Showcases, Filter Pills & Accessible Modal */
  function initShowcases() {
    const showcases = Array.isArray(window.QUEUE_SHOWCASES) ? window.QUEUE_SHOWCASES : [];
    const filters = Array.isArray(window.QUEUE_SHOWCASE_FILTERS)
      ? window.QUEUE_SHOWCASE_FILTERS
      : ["All"];
    const filterContainer = document.getElementById("showcase-filters");
    const grid = document.getElementById("showcase-grid");
    const countEl = document.getElementById("showcase-count");

    const modalBackdrop = document.getElementById("showcase-modal");
    const modalDialog = modalBackdrop ? modalBackdrop.querySelector(".modal-dialog") : null;
    const modalTitle = document.getElementById("modal-title");
    const modalClose = document.getElementById("modal-close");
    const modalTabVideo = document.getElementById("tab-video");
    const modalTabHood = document.getElementById("tab-hood");
    const panelVideo = document.getElementById("panel-video");
    const panelHood = document.getElementById("panel-hood");
    const videoWrap = document.getElementById("modal-video-wrap");
    const modalSummary = document.getElementById("modal-summary");
    const modalClientNote = document.getElementById("modal-client-note");
    const modalHoodContent = document.getElementById("modal-hood-content");
    const modalYoutubeLink = document.getElementById("modal-youtube-link");
    const modalTags = document.getElementById("modal-tags");

    if (!grid || !filterContainer || !modalBackdrop || !modalDialog) return;

    let activeFilter = "All";
    let lastTriggerEl = null;
    let currentShowcase = null;

    function getIframe() {
      return document.getElementById("modal-iframe");
    }

    function clearIframe() {
      const existing = getIframe();
      if (existing) {
        existing.setAttribute("src", "");
        existing.removeAttribute("src");
        /* Replace iframe node so audio/media stops instantly and no stale src remains */
        const fresh = document.createElement("iframe");
        fresh.id = "modal-iframe";
        fresh.title = "YouTube showcase video player";
        fresh.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
        fresh.allowFullscreen = true;
        fresh.loading = "lazy";
        fresh.referrerPolicy = "strict-origin-when-cross-origin";
        existing.replaceWith(fresh);
      } else if (videoWrap) {
        const fresh = document.createElement("iframe");
        fresh.id = "modal-iframe";
        fresh.title = "YouTube showcase video player";
        fresh.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
        fresh.allowFullscreen = true;
        fresh.loading = "lazy";
        fresh.referrerPolicy = "strict-origin-when-cross-origin";
        videoWrap.appendChild(fresh);
      }
    }

    function loadIframe(item) {
      const iframe = getIframe();
      if (!iframe) return;
      iframe.title = item.title + " — YouTube demo";
      iframe.setAttribute(
        "src",
        "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(item.youtubeId) + "?rel=0"
      );
    }

    function setModalTab(tabName) {
      const showVideo = tabName === "video";
      modalTabVideo.setAttribute("aria-selected", String(showVideo));
      modalTabHood.setAttribute("aria-selected", String(!showVideo));
      panelVideo.hidden = !showVideo;
      panelHood.hidden = showVideo;
    }

    function renderHoodContent(item) {
      let html = "";
      if (item.summary) {
        html +=
          '<div class="hood-section"><h4>Overview</h4><p class="modal-summary" style="margin-top:0;">' +
          escapeHtml(item.summary) +
          "</p></div>";
      }
      if (item.clientNote) {
        html += '<div class="modal-client-note">' + escapeHtml(item.clientNote) + "</div>";
      }
      html += '<div class="hood-section"><h4>Architecture &amp; Flow</h4><ul class="hood-list">';
      (item.architectureNotes || []).forEach(function (note) {
        html += "<li>" + escapeHtml(note) + "</li>";
      });
      html += "</ul></div>";

      html += '<div class="hood-section"><h4>Edge Cases Handled</h4><ul class="hood-list">';
      (item.edgeCases || []).forEach(function (edge) {
        html += "<li>" + escapeHtml(edge) + "</li>";
      });
      html += "</ul></div>";

      html += '<div class="hood-section"><h4>Code Snippet</h4>';
      if (item.snippet) {
        html +=
          '<pre class="hood-snippet-pre"><code>' +
          escapeHtml(item.snippet) +
          "</code></pre>";
      } else {
        html +=
          '<p class="hood-snippet-note">Client commission source code is withheld to respect client ownership. Check the interactive <strong>AI-Code Rescue</strong> Luau diff on this page for a public server-validation sample.</p>';
      }
      html += "</div>";
      modalHoodContent.innerHTML = html;
    }

    function openModal(item, triggerEl) {
      currentShowcase = item;
      lastTriggerEl = triggerEl || document.activeElement;

      modalTitle.textContent = item.title;
      modalSummary.textContent = item.summary;
      if (item.clientNote) {
        modalClientNote.textContent = item.clientNote;
        modalClientNote.hidden = false;
      } else {
        modalClientNote.textContent = "";
        modalClientNote.hidden = true;
      }

      modalTags.innerHTML = (item.tags || [])
        .map(function (t) {
          return '<span class="tag">' + escapeHtml(t) + "</span>";
        })
        .join("");

      modalYoutubeLink.href =
        "https://www.youtube.com/watch?v=" + encodeURIComponent(item.youtubeId);

      renderHoodContent(item);
      setModalTab("video");
      loadIframe(item);

      modalBackdrop.hidden = false;
      document.body.classList.add("modal-open");
      modalClose.focus();
    }

    function closeModal() {
      if (modalBackdrop.hidden) return;
      modalBackdrop.hidden = true;
      document.body.classList.remove("modal-open");
      clearIframe();
      currentShowcase = null;
      if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
        lastTriggerEl.focus();
      }
      lastTriggerEl = null;
    }

    function getFocusableElements() {
      return Array.prototype.slice.call(
        modalDialog.querySelectorAll(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])'
        )
      ).filter(function (el) {
        return el.offsetParent !== null || el === document.activeElement;
      });
    }

    modalTabVideo.addEventListener("click", function () {
      setModalTab("video");
    });
    modalTabHood.addEventListener("click", function () {
      setModalTab("hood");
    });
    modalClose.addEventListener("click", closeModal);
    modalBackdrop.addEventListener("click", function (ev) {
      if (ev.target === modalBackdrop) closeModal();
    });

    document.addEventListener("keydown", function (ev) {
      if (modalBackdrop.hidden) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        closeModal();
        return;
      }
      if (ev.key === "Tab") {
        const focusables = getFocusableElements();
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey) {
          if (document.activeElement === first || !modalDialog.contains(document.activeElement)) {
            ev.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !modalDialog.contains(document.activeElement)) {
            ev.preventDefault();
            first.focus();
          }
        }
      }
    });

    function renderFilters() {
      filterContainer.innerHTML = filters
        .map(function (cat) {
          const isActive = cat === activeFilter;
          return (
            '<button type="button" class="filter-pill' +
            (isActive ? " is-active" : "") +
            '" data-filter="' +
            escapeHtml(cat) +
            '" aria-pressed="' +
            String(isActive) +
            '">' +
            escapeHtml(cat) +
            "</button>"
          );
        })
        .join("");

      filterContainer.querySelectorAll(".filter-pill").forEach(function (btn) {
        btn.addEventListener("click", function () {
          activeFilter = btn.getAttribute("data-filter") || "All";
          renderFilters();
          renderGrid();
        });
      });
    }

    function renderGrid() {
      const visible =
        activeFilter === "All"
          ? showcases
          : showcases.filter(function (item) {
              return Array.isArray(item.categories) && item.categories.indexOf(activeFilter) !== -1;
            });

      if (countEl) {
        countEl.textContent =
          "Showing " + visible.length + " of " + showcases.length + " showcases";
      }

      if (!visible.length) {
        grid.innerHTML =
          '<div class="empty-state">No showcases match <strong>' +
          escapeHtml(activeFilter) +
          "</strong>.</div>";
        return;
      }

      grid.innerHTML = visible
        .map(function (item) {
          const tagsHtml = (item.tags || [])
            .map(function (t) {
              return '<span class="tag">' + escapeHtml(t) + "</span>";
            })
            .join("");
          return (
            '<button type="button" class="card showcase-card" data-showcase-id="' +
            escapeHtml(item.id) +
            '" aria-label="Open showcase: ' +
            escapeHtml(item.title) +
            '">' +
            '<div class="thumb-wrap">' +
            '<img src="https://i.ytimg.com/vi/' +
            escapeHtml(item.youtubeId) +
            '/hqdefault.jpg" alt="' +
            escapeHtml(item.title) +
            ' showcase thumbnail" loading="lazy" width="480" height="360" />' +
            '<span class="play-badge">&#9654; Demo &amp; Notes</span>' +
            "</div>" +
            '<div class="pad">' +
            "<h3>" +
            escapeHtml(item.title) +
            "</h3>" +
            "<p>" +
            escapeHtml(item.summary) +
            "</p>" +
            '<div class="card-foot">' +
            '<div class="tags" style="margin-top:0;">' +
            tagsHtml +
            "</div>" +
            '<span class="card-cta-hint">Inspect &#8594;</span>' +
            "</div>" +
            "</div>" +
            "</button>"
          );
        })
        .join("");

      grid.querySelectorAll(".showcase-card").forEach(function (cardBtn) {
        cardBtn.addEventListener("click", function () {
          const id = cardBtn.getAttribute("data-showcase-id");
          const item = showcases.find(function (s) {
            return s.id === id;
          });
          if (item) openModal(item, cardBtn);
        });
      });
    }

    renderFilters();
    renderGrid();
    clearIframe();
  }

  /* AI-Code Rescue Interactive Diff Viewer */
  function initRescueDiff() {
    const pinBar = document.getElementById("callout-pins");
    const detailEl = document.getElementById("callout-detail");
    const beforeContainer = document.getElementById("diff-before-code");
    const afterContainer = document.getElementById("diff-after-code");
    const diffGrid = document.getElementById("diff-grid");
    const copyAfterBtn = document.getElementById("copy-after-luau");
    const mobileToggleBtns = document.querySelectorAll("[data-diff-view]");

    if (!pinBar || !detailEl || !beforeContainer || !afterContainer || !diffGrid) return;

    let activeCalloutId = 1;

    function findPinForLine(pane, lineNo) {
      for (let i = 0; i < DIFF_CALLOUTS.length; i += 1) {
        const c = DIFF_CALLOUTS[i];
        const lines = pane === "before" ? c.beforeLines : c.afterLines;
        if (lines.indexOf(lineNo) !== -1) return c.id;
      }
      return null;
    }

    function renderCodePane(container, source, pane) {
      const lines = source.split("\n");
      const activeCallout = DIFF_CALLOUTS.find(function (c) {
        return c.id === activeCalloutId;
      });
      const highlightSet = new Set(
        activeCallout ? (pane === "before" ? activeCallout.beforeLines : activeCallout.afterLines) : []
      );
      const highlightClass =
        pane === "before" ? "is-highlighted-before" : "is-highlighted-after";

      container.innerHTML = lines
        .map(function (lineText, idx) {
          const lineNo = idx + 1;
          const pinId = findPinForLine(pane, lineNo);
          const isHit = highlightSet.has(lineNo);
          const classes = ["code-line"];
          if (pinId !== null) classes.push("has-pin");
          if (isHit) classes.push(highlightClass);
          return (
            '<div class="' +
            classes.join(" ") +
            '" data-line="' +
            lineNo +
            '"' +
            (pinId !== null ? ' data-pin="' + pinId + '"' : "") +
            ">" +
            '<span class="line-num">' +
            lineNo +
            "</span>" +
            '<span class="line-code">' +
            highlightLuauLine(lineText) +
            "</span>" +
            "</div>"
          );
        })
        .join("");

      container.querySelectorAll(".code-line[data-pin]").forEach(function (row) {
        row.addEventListener("click", function () {
          const id = Number(row.getAttribute("data-pin"));
          if (id) selectCallout(id);
        });
      });
    }

    function renderCalloutBar() {
      pinBar.innerHTML = DIFF_CALLOUTS.map(function (c) {
        const active = c.id === activeCalloutId;
        return (
          '<button type="button" class="callout-pin-btn' +
          (active ? " is-active" : "") +
          '" data-callout-id="' +
          c.id +
          '" aria-pressed="' +
          String(active) +
          '">' +
          '<span class="pin-num">' +
          c.id +
          "</span>" +
          "<span>" +
          escapeHtml(c.shortLabel) +
          "</span>" +
          "</button>"
        );
      }).join("");

      pinBar.querySelectorAll(".callout-pin-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const id = Number(btn.getAttribute("data-callout-id"));
          if (id) selectCallout(id);
        });
      });
    }

    function renderCalloutDetail() {
      const c = DIFF_CALLOUTS.find(function (item) {
        return item.id === activeCalloutId;
      });
      if (!c) return;
      const bodyHtml = escapeHtml(c.body).replace(/`([^`]+)`/g, "<code>$1</code>");
      detailEl.innerHTML =
        '<div class="callout-detail-head">' +
        '<span class="badge-tag">[' +
        c.id +
        "]</span>" +
        "<span>" +
        escapeHtml(c.title) +
        "</span>" +
        "</div>" +
        "<p>" +
        bodyHtml +
        "</p>";
    }

    function selectCallout(id) {
      activeCalloutId = id;
      renderCalloutBar();
      renderCalloutDetail();
      renderCodePane(beforeContainer, BEFORE_LUAU, "before");
      renderCodePane(afterContainer, AFTER_LUAU, "after");
    }

    mobileToggleBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        const view = btn.getAttribute("data-diff-view");
        diffGrid.setAttribute("data-mobile-view", view);
        mobileToggleBtns.forEach(function (b) {
          const isMatch = b === btn;
          b.classList.toggle("is-active", isMatch);
          b.setAttribute("aria-pressed", String(isMatch));
        });
      });
    });

    if (copyAfterBtn) {
      copyAfterBtn.addEventListener("click", function () {
        copyText(AFTER_LUAU)
          .then(function () {
            showToast("Copied hardened After Luau script", true);
          })
          .catch(function () {
            showToast("Clipboard copy failed — select code manually", false);
          });
      });
    }

    selectCallout(1);
  }

  function showServiceTrack(trackName, focusTab) {
    const tabs = Array.prototype.slice.call(document.querySelectorAll(".service-tab[role='tab']"));
    tabs.forEach(function (tab) {
      const selected = tab.id === "tab-" + trackName;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      const panel = document.getElementById(tab.getAttribute("aria-controls"));
      if (panel) panel.hidden = !selected;
      if (selected && focusTab) tab.focus();
    });
  }

  function initServiceTracks() {
    const tabs = Array.prototype.slice.call(document.querySelectorAll(".service-tab[role='tab']"));
    tabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () {
        showServiceTrack(tab.id.replace("tab-", ""), false);
      });
      tab.addEventListener("keydown", function (ev) {
        let nextIndex = null;
        if (ev.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
        if (ev.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
        if (ev.key === "Home") nextIndex = 0;
        if (ev.key === "End") nextIndex = tabs.length - 1;
        if (nextIndex === null) return;
        ev.preventDefault();
        showServiceTrack(tabs[nextIndex].id.replace("tab-", ""), true);
      });
    });

    document.querySelectorAll("[data-quote-service]").forEach(function (card) {
      card.addEventListener("click", function () {
        const serviceEl = document.getElementById("qb-service");
        const requestedService = card.getAttribute("data-quote-service");
        if (!serviceEl || !requestedService) return;
        const optionExists = Array.prototype.some.call(serviceEl.options, function (option) {
          return option.value === requestedService;
        });
        if (!optionExists) return;
        serviceEl.value = requestedService;
        serviceEl.dispatchEvent(new Event("change", { bubbles: true }));
        const studioTab = document.getElementById("tab-studio");
        if (studioTab && requestedService === "Codebase Security & Performance Audit" && studioTab.getAttribute("aria-selected") !== "true") {
          showServiceTrack("studio", false);
        }
      });
    });
  }

  /* Interactive Quote & Brief Builder */
  function initQuoteBuilder() {
    const serviceEl = document.getElementById("qb-service");
    const usdEl = document.getElementById("qb-usd");
    const frameworkEl = document.getElementById("qb-framework");
    const timelineEl = document.getElementById("qb-timeline");
    const notesEl = document.getElementById("qb-notes");
    const presetBtns = document.querySelectorAll("[data-usd-preset]");
    const outUsd = document.getElementById("qb-out-usd");
    const outGroup = document.getElementById("qb-out-group");
    const outPass = document.getElementById("qb-out-pass");
    const outCheck = document.getElementById("qb-out-check");
    const previewEl = document.getElementById("qb-brief-preview");
    const copyBriefBtn = document.getElementById("qb-copy-brief");

    if (!serviceEl || !usdEl || !frameworkEl || !timelineEl || !previewEl || !copyBriefBtn) {
      return;
    }

    const STUDIO_SERVICES = [
      "Full Game-Loop Architecture & Refactor",
      "Codebase Security & Performance Audit",
      "Ongoing Maintenance & Retainer",
      "Ongoing Engineering Retainer"
    ];
    const QUICK_PRESETS = [40, 60, 100, 150, 350];
    const STUDIO_PRESETS = [150, 350, 500, 1000, 2500];
    let currentBrief = "";
    let usdUserTyped = false;
    let lastAutoUsd = 100;

    function defaultUsdForService(value) {
      if (value === "Codebase Security & Performance Audit") return 150;
      if (value === "Full Game-Loop Architecture & Refactor") return 350;
      if (value === "Ongoing Maintenance & Retainer" || value === "Ongoing Engineering Retainer") return 250;
      return null;
    }

    function applyServiceDefaultUsd(force) {
      const def = defaultUsdForService(serviceEl.value);
      if (def !== null) {
        if (force || !usdUserTyped || Number(usdEl.value) < 150) {
          usdEl.value = String(def);
          lastAutoUsd = def;
        }
      } else if (!usdUserTyped && Number(usdEl.value) === lastAutoUsd && STUDIO_SERVICES.indexOf(serviceEl.value) === -1) {
        usdEl.value = "100";
        lastAutoUsd = 100;
      }
    }

    function applyAuditPrefill() {
      const matchedFlags = getAuditPrefillFlags(window.location.search);
      const tipEl = document.getElementById("qb-audit-tip");
      if (tipEl) tipEl.hidden = true;
      if (!matchedFlags.length || !notesEl) return;

      const noteLines = ["Self-audit findings to review:"];
      matchedFlags.forEach(function (key) {
        noteLines.push("- " + AUDIT_PREFILL_NOTES[key]);
      });
      notesEl.value = noteLines.join("\n");
      usdUserTyped = false;

      if (matchedFlags.length >= 4) {
        serviceEl.value = "Codebase Security & Performance Audit";
        showServiceTrack("studio", false);
        usdEl.value = "150";
        lastAutoUsd = 150;
      } else {
        serviceEl.value = "Bug Fix & AI-Code Rescue";
        showServiceTrack("indie", false);
        usdEl.value = "100";
        lastAutoUsd = 100;
        if (tipEl) tipEl.hidden = false;
      }
      showToast("Loaded " + matchedFlags.length + " self-audit findings into your quote brief.", true);
    }

    function syncServicePresets() {
      const isStudio = STUDIO_SERVICES.indexOf(serviceEl.value) !== -1;
      const presets = isStudio ? STUDIO_PRESETS : QUICK_PRESETS;
      presetBtns.forEach(function (btn, index) {
        const value = presets[index];
        btn.hidden = value === undefined;
        if (value === undefined) return;
        btn.setAttribute("data-usd-preset", String(value));
        btn.textContent = "$" + value;
      });
    }

    function syncPresetActive(usdValue) {
      presetBtns.forEach(function (btn) {
        const val = Number(btn.getAttribute("data-usd-preset"));
        btn.classList.toggle("is-active", val === Math.round(usdValue));
      });
    }

    function updateQuote() {
      const raw = Number(usdEl.value);
      const usd = Number.isFinite(raw) && raw > 0 ? raw : 0;
      const q = calcRobuxQuote(usd);

      syncPresetActive(q.usd);

      outUsd.textContent = q.usd > 0 ? formatUsd(q.usd) : "—";
      outGroup.textContent = q.groupRobux > 0 ? formatNumber(q.groupRobux) + " R$" : "—";
      outPass.textContent = q.passRobux > 0 ? formatNumber(q.passRobux) + " R$" : "—";
      if (outCheck) {
        outCheck.innerHTML =
          q.groupRobux > 0
            ? "DevEx rate <code>$0.0038/R$</code> &middot; Game Pass / Dev Product net after 30% fee: <code>" +
              formatNumber(q.netFromPass) +
              " R$</code>"
            : "Enter a positive USD estimate to calculate exact Robux payouts.";
      }

      const notes = (notesEl ? notesEl.value : "").trim();
      const lines = [
        "**Commission Brief — Queue (Discord: " + DISCORD_HANDLE + ")**",
        "- Service: " + serviceEl.value,
        "- Estimated Scope / Budget: " +
          (q.usd > 0
            ? formatUsd(q.usd) +
              " USD | " +
              formatNumber(q.groupRobux) +
              " R$ (Group Payout) | " +
              formatNumber(q.passRobux) +
              " R$ (Game Pass / Dev Product, covers 30% fee)"
            : "TBD / Custom quote"),
        "- Framework / Repo: " + frameworkEl.value,
        "- Timeline: " + timelineEl.value,
        "- Notes: " + (notes || "[Describe system requirements, UI hookups, or bugs here]")
      ];
      currentBrief = lines.join("\n");
      previewEl.textContent = currentBrief;
    }

    presetBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        usdUserTyped = true;
        usdEl.value = btn.getAttribute("data-usd-preset");
        updateQuote();
      });
    });

    function handleServiceChange() {
      const tipEl = document.getElementById("qb-audit-tip");
      if (tipEl) tipEl.hidden = true;
      syncServicePresets();
      applyServiceDefaultUsd(false);
      updateQuote();
    }

    [serviceEl, usdEl, frameworkEl, timelineEl, notesEl].forEach(function (el) {
      if (!el) return;
      el.addEventListener("input", el === usdEl ? function () {
        usdUserTyped = true;
        updateQuote();
      } : el === serviceEl ? handleServiceChange : updateQuote);
      el.addEventListener("change", el === serviceEl ? handleServiceChange : updateQuote);
    });

    copyBriefBtn.addEventListener("click", function () {
      copyText(currentBrief)
        .then(function () {
          showToast("Formatted Discord brief copied! Paste it to " + DISCORD_HANDLE, true);
        })
        .catch(function () {
          showToast("Clipboard unavailable — select and copy the brief above.", false);
        });
    });

    applyAuditPrefill();
    syncServicePresets();
    updateQuote();
  }

  /* Expose math helper for deterministic verification */
  window.QueueQuoteMath = { calcRobuxQuote: calcRobuxQuote };

  document.addEventListener("DOMContentLoaded", function () {
    initDiscordCopyButtons();
    initShowcases();
    initRescueDiff();
    initServiceTracks();
    initQuoteBuilder();
  });
})();
