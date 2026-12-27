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

  const DATASTORE_BEFORE_LUAU = [
    "local DataStoreService = game:GetService(\"DataStoreService\")",
    "local MarketplaceService = game:GetService(\"MarketplaceService\")",
    "local store = DataStoreService:GetDataStore(\"PlayerEconomy\")",
    "",
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    "\tlocal player = game.Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "\tlocal coins = player.leaderstats.Coins",
    "",
    "\t-- [1] Grants before knowing whether the save succeeded",
    "\tcoins.Value += 100",
    "",
    "\t-- [2] SetAsync overwrites newer data; retries can grant again",
    "\tstore:SetAsync(\"player_\" .. receiptInfo.PlayerId, { Coins = coins.Value })",
    "\treturn Enum.ProductPurchaseDecision.PurchaseGranted",
    "end"
  ].join("\n");

  const DATASTORE_AFTER_LUAU = [
    "--!strict",
    "local DataStoreService = game:GetService(\"DataStoreService\")",
    "local MarketplaceService = game:GetService(\"MarketplaceService\")",
    "local Players = game:GetService(\"Players\")",
    "local store = DataStoreService:GetDataStore(\"PlayerEconomy\")",
    "",
    "type ReceiptInfo = {",
    "\tPlayerId: number,",
    "\tPurchaseId: string,",
    "}",
    "type SaveData = {",
    "\tcoins: number,",
    "\treceipts: { [string]: boolean },",
    "}",
    "",
    "local GRANT = 100",
    "",
    "MarketplaceService.ProcessReceipt = function(receiptInfo: ReceiptInfo): Enum.ProductPurchaseDecision",
    "\tlocal player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "\tif not player then return Enum.ProductPurchaseDecision.NotProcessedYet end",
    "\tlocal alreadyProcessed = false",
    "\tlocal ok, err = pcall(function()",
    "\t\tstore:UpdateAsync(\"player_\" .. receiptInfo.PlayerId, function(data: SaveData?): SaveData?",
    "\t\t\talreadyProcessed = false",
    "\t\t\tlocal nextData: SaveData = data or { coins = 0, receipts = {} }",
    "\t\t\tif nextData.receipts[receiptInfo.PurchaseId] then",
    "\t\t\t\talreadyProcessed = true",
    "\t\t\t\t-- [1] Reset on retry; return nil to skip duplicate write",
    "\t\t\t\treturn nil",
    "\t\t\tend",
    "\t\t\tnextData.receipts[receiptInfo.PurchaseId] = true",
    "\t\t\tnextData.coins += GRANT",
    "\t\t\treturn nextData",
    "\t\tend)",
    "\tend)",
    "\tif not ok then",
    "\t\twarn(err)",
    "\t\treturn Enum.ProductPurchaseDecision.NotProcessedYet",
    "\tend",
    "\tif not alreadyProcessed then",
    "\t\tlocal stats = player:FindFirstChild(\"leaderstats\")",
    "\t\tlocal coins = stats and stats:FindFirstChild(\"Coins\")",
    "\t\tif coins and coins:IsA(\"IntValue\") then",
    "\t\t\tcoins.Value += GRANT",
    "\t\tend",
    "\tend",
    "\treturn Enum.ProductPurchaseDecision.PurchaseGranted",
    "end"
  ].join("\n");

  const CONNECTION_BEFORE_LUAU = [
    "local RunService = game:GetService(\"RunService\")",
    "local pad = script.Parent",
    "local lastTouch = {}",
    "",
    "pad.Touched:Connect(function(hit)",
    "\tlocal player = game.Players:GetPlayerFromCharacter(hit.Parent)",
    "\tif not player then return end",
    "\tlocal now = tick()",
    "\tif lastTouch[player] and now - lastTouch[player] < 1 then return end",
    "\tlastTouch[player] = now",
    "\t-- [1] Legacy spawn/wait can fire after teardown",
    "\tspawn(function()",
    "\t\twait(1)",
    "\t\tplayer.leaderstats.Coins.Value += 10",
    "\tend)",
    "end)",
    "",
    "-- [2] Neither connection is stored or disconnected",
    "RunService.Heartbeat:Connect(function()",
    "\t-- Repeated work continues after pad removal",
    "end)"
  ].join("\n");

  const CONNECTION_AFTER_LUAU = [
    "--!strict",
    "local Players = game:GetService(\"Players\")",
    "local RunService = game:GetService(\"RunService\")",
    "",
    "local pad = script.Parent :: BasePart",
    "local COOLDOWN = 1",
    "local REWARD = 10",
    "local lastTouched: { [Player]: number } = {}",
    "local connections: { RBXScriptConnection } = {}",
    "",
    "local function onTouched(hit: BasePart)",
    "\tlocal character = hit.Parent",
    "\tif not character then return end",
    "\tlocal player = Players:GetPlayerFromCharacter(character)",
    "\tif not player then return end",
    "\tlocal now = os.clock()",
    "\tlocal previous = lastTouched[player]",
    "\tif previous and now - previous < COOLDOWN then return end",
    "\tlastTouched[player] = now",
    "\ttask.spawn(function()",
    "\t\ttask.wait(1)",
    "\t\tif not pad.Parent or not player.Parent then return end",
    "\t\tlocal stats = player:FindFirstChild(\"leaderstats\")",
    "\t\tlocal coins = stats and stats:FindFirstChild(\"Coins\")",
    "\t\tif coins and coins:IsA(\"IntValue\") then",
    "\t\t\tcoins.Value += REWARD",
    "\t\tend",
    "\tend)",
    "end",
    "",
    "table.insert(connections, pad.Touched:Connect(onTouched))",
    "table.insert(connections, RunService.Heartbeat:Connect(function()",
    "\t-- Bounded per-frame work belongs here",
    "end))",
    "table.insert(connections, Players.PlayerRemoving:Connect(function(player: Player)",
    "\tlastTouched[player] = nil",
    "end))",
    "",
    "local function teardown()",
    "\tfor _, connection in ipairs(connections) do",
    "\t\tconnection:Disconnect()",
    "\tend",
    "\ttable.clear(connections)",
    "\ttable.clear(lastTouched)",
    "end",
    "",
    "table.insert(connections, pad.AncestryChanged:Connect(function(_child: Instance, parent: Instance?)",
    "\tif parent then return end",
    "\tteardown()",
    "end))"
  ].join("\n");

  const RESCUE_SCENARIOS = [
    {
      id: "remote",
      label: "Exploitable Remote",
      before: BEFORE_LUAU,
      after: AFTER_LUAU,
      callouts: DIFF_CALLOUTS
    },
    {
      id: "datastore",
      label: "DataStore Double-Payout",
      before: DATASTORE_BEFORE_LUAU,
      after: DATASTORE_AFTER_LUAU,
      callouts: [
        {
          id: 1,
          shortLabel: "Atomic Update",
          title: "UpdateAsync transform commits data without yielding",
          body: "The Before script grants first and overwrites with `SetAsync`. The After script uses one non-yielding `UpdateAsync` transform to update the balance and receipt ledger together.",
          beforeLines: [9, 10, 12, 13],
          afterLines: [22, 23, 24, 31, 32, 33, 34, 35]
        },
        {
          id: 2,
          shortLabel: "PurchaseId Ledger",
          title: "Receipt retries remain idempotent",
          body: "A saved `PurchaseId` sets `alreadyProcessed` and returns `nil` to cancel redundant writes. The live balance changes only after a successful new save, so receipt retries do not grant the purchase twice.",
          beforeLines: [12, 13, 14],
          afterLines: [26, 27, 28, 29, 30, 40, 41, 42, 43, 44, 45, 46]
        },
        {
          id: 3,
          shortLabel: "Save Failure",
          title: "Grant only after the save succeeds",
          body: "A failed save returns `NotProcessedYet`, allowing Roblox to retry. `PurchaseGranted` is returned only after `UpdateAsync` completes successfully.",
          beforeLines: [13, 14],
          afterLines: [36, 37, 38, 39, 47]
        }
      ]
    },
    {
      id: "connections",
      label: "Connection Leak & wait() Race",
      before: CONNECTION_BEFORE_LUAU,
      after: CONNECTION_AFTER_LUAU,
      callouts: [
        {
          id: 1,
          shortLabel: "Per-Player Debounce",
          title: "os.clock() cooldowns are isolated per player",
          body: "The After handler keeps a per-player `os.clock()` timestamp and rejects touches inside `COOLDOWN` without blocking other players.",
          beforeLines: [8, 9, 10],
          afterLines: [16, 17, 18, 19]
        },
        {
          id: 2,
          shortLabel: "Modern Task Timing",
          title: "task.wait() and task.spawn() replace legacy timing",
          body: "The delayed reward uses `task.spawn()` and `task.wait(1)`, then checks that the pad and player still exist and uses guarded instances instead of blind indexing.",
          beforeLines: [11, 12, 13, 14, 15],
          afterLines: [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]
        },
        {
          id: 3,
          shortLabel: "Stored Connections",
          title: "Every connection is disconnected on teardown",
          body: "Touched, Heartbeat, PlayerRemoving, and AncestryChanged handles are stored. Removal calls `teardown()`, which disconnects every handle and clears state.",
          beforeLines: [5, 18, 19, 20, 21],
          afterLines: [31, 32, 33, 34, 39, 40, 41, 42, 43, 44, 45, 47, 48, 49, 50]
        },
        {
          id: 4,
          shortLabel: "Player Cleanup",
          title: "Player state is cleared on leave and removal",
          body: "PlayerRemoving removes per-player debounce entries, while teardown clears any remaining timestamps instead of retaining players after the pad is gone.",
          beforeLines: [3, 9, 10],
          afterLines: [35, 36, 37, 43, 44]
        }
      ]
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
    "return", "and", "or", "not", "nil", "true", "false", "break", "export", "type", "in"
  ]);
  const LUAU_TYPES = new Set([
    "Player", "Model", "Humanoid", "BasePart", "IntValue", "RemoteEvent", "RBXScriptConnection",
    "Instance", "thread", "number", "string", "boolean", "unknown"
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

  function initMobileNav() {
    const toggle = document.getElementById("nav-toggle");
    const drawer = document.getElementById("mobile-nav-drawer");
    if (!toggle || !drawer) return;

    function setOpen(isOpen, restoreFocus) {
      toggle.setAttribute("aria-expanded", String(isOpen));
      toggle.classList.toggle("is-open", isOpen);
      drawer.hidden = !isOpen;
      if (!isOpen && restoreFocus) toggle.focus();
    }

    toggle.addEventListener("click", function () {
      const isOpen = toggle.getAttribute("aria-expanded") === "true";
      setOpen(!isOpen, false);
    });

    drawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        setOpen(false, false);
      });
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !drawer.hidden) {
        setOpen(false, true);
      }
    });

    document.addEventListener("click", function (ev) {
      if (drawer.hidden) return;
      if (!drawer.contains(ev.target) && !toggle.contains(ev.target)) {
        setOpen(false, false);
      }
    });

    window.addEventListener("resize", function () {
      if (window.innerWidth > 860 && !drawer.hidden) {
        setOpen(false, false);
      }
    });
  }

  function initReveal() {
    const items = document.querySelectorAll("[data-reveal]");
    if (!items.length) return;
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced || typeof window.IntersectionObserver !== "function") {
      items.forEach(function (el) {
        el.classList.add("is-revealed");
      });
      return;
    }

    document.documentElement.classList.add("js-reveal");
    const observer = new window.IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -40px 0px", threshold: 0.05 }
    );

    items.forEach(function (el) {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.94) {
        el.classList.add("is-revealed");
      } else {
        observer.observe(el);
      }
    });
  }

  /* Swap the inline SVG fallback for the uploaded Roblox icon automatically once present in /assets/ */
  function initLabIcon() {
    const wrap = document.getElementById("lab-icon-wrap");
    if (!wrap) return;
    const candidates = [
      "./assets/Rubber%20Duck%20Bunker%20-%20Roblox%20Icon.jpg",
      "./assets/duck-icon.jpg",
      "./assets/duck-icon.png"
    ];

    function tryIndex(idx) {
      if (idx >= candidates.length) return;
      const probe = new Image();
      probe.onload = function () {
        if (probe.naturalWidth > 0) {
          const img = document.createElement("img");
          img.className = "lab-icon-img";
          img.src = candidates[idx];
          img.alt = "Don't Squeak The Duck game icon";
          img.width = 56;
          img.height = 56;
          wrap.innerHTML = "";
          wrap.appendChild(img);
        } else {
          tryIndex(idx + 1);
        }
      };
      probe.onerror = function () {
        tryIndex(idx + 1);
      };
      probe.src = candidates[idx];
    }

    tryIndex(0);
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

  /* Build prioritized real-frame YouTube thumbnail fallback list */
  function buildThumbVariants(item) {
    const list = [];
    if (Array.isArray(item.thumbFrames) && item.thumbFrames.length) {
      item.thumbFrames.forEach(function (f) {
        list.push("maxres" + f + ".jpg");
        list.push("sd" + f + ".jpg");
        list.push("hq" + f + ".jpg");
      });
    }
    list.push("maxresdefault.jpg", "sddefault.jpg", "hqdefault.jpg");
    return list;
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
    const modalCopyLink = document.getElementById("modal-copy-link");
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
      modalTabVideo.tabIndex = showVideo ? 0 : -1;
      modalTabHood.tabIndex = showVideo ? -1 : 0;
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

      html +=
        '<div class="hood-section"><div class="hood-contract-head"><h4>Interface Contract (Sanitized)</h4>' +
        (item.snippet ? '<button type="button" class="btn btn-glass btn-sm" id="copy-interface">Copy Interface</button>' : "") +
        "</div>";
      if (item.snippet) {
        html +=
          '<p class="hood-contract-note">Illustrative contract written fresh — client source remains private.</p>' +
          '<pre class="hood-snippet-pre"><code>' +
          item.snippet.split("\n").map(highlightLuauLine).join("\n") +
          "</code></pre>";
      } else {
        html +=
          '<p class="hood-snippet-note">Client commission source code is withheld to respect client ownership. Check the interactive <strong>AI-Code Rescue</strong> Luau diff on this page for a public server-validation sample.</p>';
      }
      html += "</div>";
      modalHoodContent.innerHTML = html;
      const copyInterfaceBtn = document.getElementById("copy-interface");
      if (copyInterfaceBtn && item.snippet) {
        copyInterfaceBtn.addEventListener("click", function () {
          copyText(item.snippet)
            .then(function () {
              showToast("Copied sanitized interface contract", true);
            })
            .catch(function () {
              showToast("Clipboard copy failed — select the interface manually", false);
            });
        });
      }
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
    [modalTabVideo, modalTabHood].forEach(function (tab, index, tabs) {
      tab.addEventListener("keydown", function (ev) {
        let nextIndex = null;
        if (ev.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
        if (ev.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
        if (ev.key === "Home") nextIndex = 0;
        if (ev.key === "End") nextIndex = tabs.length - 1;
        if (nextIndex === null) return;
        ev.preventDefault();
        setModalTab(nextIndex === 0 ? "video" : "hood");
        tabs[nextIndex].focus();
      });
    });
    if (modalCopyLink) {
      modalCopyLink.addEventListener("click", function () {
        if (!currentShowcase) return;
        const canonical = document.querySelector('link[rel="canonical"]');
        const url = new URL(canonical ? canonical.href : "https://aveloy.github.io/");
        url.search = "";
        url.hash = "";
        url.searchParams.set("showcase", currentShowcase.id);
        copyText(url.href)
          .then(function () {
            showToast("Copied showcase link", true);
          })
          .catch(function () {
            showToast("Clipboard copy failed — use the address bar instead", false);
          });
      });
    }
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

    function useNextThumbnail(img) {
      const variants = (img.getAttribute("data-variants") || "").split(",").filter(Boolean);
      const currentIndex = Number(img.getAttribute("data-thumbnail-index")) || 0;
      const nextIndex = currentIndex + 1;
      const youtubeId = img.getAttribute("data-youtube-id");
      if (!youtubeId || nextIndex >= variants.length) return;
      img.setAttribute("data-thumbnail-index", String(nextIndex));
      img.src = "https://i.ytimg.com/vi/" + encodeURIComponent(youtubeId) + "/" + variants[nextIndex];
    }

    function bindThumbnailFallback(img) {
      img.addEventListener("error", function () {
        useNextThumbnail(img);
      });
      img.addEventListener("load", function () {
        if (img.naturalWidth <= 120) useNextThumbnail(img);
      });
      if (img.complete && img.naturalWidth > 0 && img.naturalWidth <= 120) {
        useNextThumbnail(img);
      }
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
          const hookHtml = item.hook
            ? '<span class="thumb-hook">' + escapeHtml(item.hook) + "</span>"
            : "";
          const metaParts = [];
          if (item.date) metaParts.push(item.date);
          if (item.duration) metaParts.push(item.duration);
          const metaHtml = metaParts.length
            ? '<span class="thumb-meta">' + escapeHtml(metaParts.join(" · ")) + "</span>"
            : "";
          const variants = buildThumbVariants(item);
          const pos = item.thumbPos || "50% 50%";
          const scale = typeof item.thumbScale === "number" ? item.thumbScale : 1;
          const imgStyle =
            "--thumb-pos:" + escapeHtml(pos) + ";--thumb-scale:" + String(scale) + ";";

          return (
            '<button type="button" class="card showcase-card" data-showcase-id="' +
            escapeHtml(item.id) +
            '" aria-label="Open showcase: ' +
            escapeHtml(item.title) +
            '">' +
            '<div class="thumb-wrap">' +
            '<img src="https://i.ytimg.com/vi/' +
            escapeHtml(item.youtubeId) +
            "/" +
            escapeHtml(variants[0]) +
            '" data-youtube-id="' +
            escapeHtml(item.youtubeId) +
            '" data-variants="' +
            escapeHtml(variants.join(",")) +
            '" data-thumbnail-index="0" style="' +
            imgStyle +
            '" alt="' +
            escapeHtml(item.title) +
            ' gameplay showcase frame" loading="lazy" width="1280" height="720" />' +
            hookHtml +
            metaHtml +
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

      grid.querySelectorAll(".thumb-wrap img").forEach(bindThumbnailFallback);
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
    const requestedShowcaseId = new URLSearchParams(window.location.search).get("showcase");
    const requestedShowcase = showcases.find(function (item) {
      return item.id === requestedShowcaseId;
    });
    if (requestedShowcase) openModal(requestedShowcase, null);
  }

  /* AI-Code Rescue Interactive Diff Viewer */
  function initRescueDiff() {
    const pinBar = document.getElementById("callout-pins");
    const detailEl = document.getElementById("callout-detail");
    const beforeContainer = document.getElementById("diff-before-code");
    const afterContainer = document.getElementById("diff-after-code");
    const beforeCount = document.getElementById("diff-before-count");
    const afterCount = document.getElementById("diff-after-count");
    const diffGrid = document.getElementById("diff-grid");
    const copyAfterBtn = document.getElementById("copy-after-luau");
    const mobileToggleBtns = document.querySelectorAll("[data-diff-view]");
    const scenarioTabs = Array.prototype.slice.call(document.querySelectorAll("[data-rescue-scenario]"));
    const scenarioPanel = document.getElementById("rescue-scenario-panel");

    if (!pinBar || !detailEl || !beforeContainer || !afterContainer || !diffGrid) return;

    let activeScenario = RESCUE_SCENARIOS[0];
    let activeCalloutId = 1;

    function findPinForLine(pane, lineNo) {
      for (let i = 0; i < activeScenario.callouts.length; i += 1) {
        const c = activeScenario.callouts[i];
        const lines = pane === "before" ? c.beforeLines : c.afterLines;
        if (lines.indexOf(lineNo) !== -1) return c.id;
      }
      return null;
    }

    function renderCodePane(container, source, pane) {
      const lines = source.split("\n");
      const activeCallout = activeScenario.callouts.find(function (c) {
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
      pinBar.innerHTML = activeScenario.callouts.map(function (c) {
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
      const c = activeScenario.callouts.find(function (item) {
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
      renderCodePane(beforeContainer, activeScenario.before, "before");
      renderCodePane(afterContainer, activeScenario.after, "after");
      if (beforeCount) beforeCount.textContent = activeScenario.before.split("\n").length + " lines";
      if (afterCount) afterCount.textContent = activeScenario.after.split("\n").length + " lines";
    }

    function selectScenario(id, focusTab) {
      const scenario = RESCUE_SCENARIOS.find(function (item) {
        return item.id === id;
      });
      if (!scenario) return;
      activeScenario = scenario;
      activeCalloutId = 1;
      scenarioTabs.forEach(function (tab) {
        const selected = tab.getAttribute("data-rescue-scenario") === id;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        if (selected) {
          if (scenarioPanel) scenarioPanel.setAttribute("aria-labelledby", tab.id);
          if (focusTab) tab.focus();
        }
      });
      selectCallout(1);
    }

    scenarioTabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () {
        selectScenario(tab.getAttribute("data-rescue-scenario"), false);
      });
      tab.addEventListener("keydown", function (ev) {
        let nextIndex = null;
        if (ev.key === "ArrowRight") nextIndex = (index + 1) % scenarioTabs.length;
        if (ev.key === "ArrowLeft") nextIndex = (index - 1 + scenarioTabs.length) % scenarioTabs.length;
        if (ev.key === "Home") nextIndex = 0;
        if (ev.key === "End") nextIndex = scenarioTabs.length - 1;
        if (nextIndex === null) return;
        ev.preventDefault();
        selectScenario(scenarioTabs[nextIndex].getAttribute("data-rescue-scenario"), true);
      });
    });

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
        copyText(activeScenario.after)
          .then(function () {
            showToast("Copied After script: " + activeScenario.label, true);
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
      "Ongoing Maintenance & Retainer"
    ];
    const QUICK_PRESETS = [40, 60, 100, 150, 350];
    const STUDIO_PRESETS = [150, 350, 500, 1000, 2500];
    let currentBrief = "";
    let usdUserTyped = false;
    let lastAutoUsd = 100;

    function defaultUsdForService(value) {
      if (value === "Codebase Security & Performance Audit") return 150;
      if (value === "Full Game-Loop Architecture & Refactor") return 350;
      if (value === "Ongoing Maintenance & Retainer") return 250;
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
      const params = new URLSearchParams(window.location.search);
      const isCleanAudit = params.get("from") === "audit" && params.get("flags") === "clean";
      const tipEl = document.getElementById("qb-audit-tip");
      if (tipEl) tipEl.hidden = true;
      if (!matchedFlags.length || !notesEl) {
        if (isCleanAudit && notesEl) {
          notesEl.value = "Preventative review requested: all 6 self-audit checks marked Protected (0 flags). Review for gaps not covered by the checklist.";
          serviceEl.value = "Codebase Security & Performance Audit";
          showServiceTrack("studio", false);
          usdEl.value = "150";
          lastAutoUsd = 150;
          usdUserTyped = false;
          if (tipEl) {
            tipEl.textContent = "0 flags across all 6 checks. This brief requests a preventative review.";
            tipEl.hidden = false;
          }
          showToast("Loaded your clean self-audit as a preventative-review brief.", true);
        }
        return;
      }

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
    initMobileNav();
    initReveal();
    initLabIcon();
    initDiscordCopyButtons();
    initShowcases();
    initRescueDiff();
    initServiceTracks();
    initQuoteBuilder();
  });
})();
