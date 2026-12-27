/* Structured commission showcase data for Queue (aveloy.github.io).
 * Grounded strictly in verified YouTube showcase metadata without fabricated client metrics.
 * `thumbFrames` selects the cleanest real YouTube-extracted frames (`1`/`2`/`3` -> maxres/sd/hq fallback).
 * `thumbPos` / `thumbScale` tightly crop out Roblox Studio toolbars & taskbars to focus on gameplay/UI.
 */
window.QUEUE_SHOWCASE_FILTERS = [
  "All",
  "Progression",
  "Combat & Events",
  "Economy",
  "Mobile UI",
  "Backend"
];

window.QUEUE_SHOWCASES = [
  {
    id: "economy-infiltration-raids",
    title: "Economy: Infiltration Raids",
    hook: "Server Raid Loop",
    duration: "1:05",
    date: "APR 2026",
    thumbFrames: [1, 3],
    thumbPos: "50% 54%",
    thumbScale: 1.24,
    youtubeId: "lL2sJeDQTfg",
    tags: ["Commission", "Economy", "Raid Loop"],
    categories: ["Economy", "Combat & Events", "Backend"],
    summary:
      "Infiltration raid loop with server-run objective phases, disconnect cleanup, and validated economy payouts.",
    clientNote: null,
    architectureNotes: [
      "Server-owned raid state machine coordinates raid entry, active objective flow, completion, and reset phases.",
      "Economy rewards are awarded server-side only after a validated raid resolution rather than trusting client triggers.",
      "Decoupled objective and reward hooks allow new raid tiers or payout tables to be adjusted without rewriting core loop code."
    ],
    edgeCases: [
      "Guarded completion paths prevent duplicate reward payouts if a raid ends simultaneously for multiple triggers.",
      "Player leave/disconnect and mid-raid death cleanup ensure stale participants do not stall active raid progression.",
      "Entry and objective remote requests validate player eligibility and current raid state before mutating currency."
    ],
    snippet: [
      "--!strict",
      "export type RaidState = \"Lobby\" | \"Starting\" | \"Active\" | \"Resolving\"",
      "export type RaidSnapshot = {",
      "\tstate: RaidState,",
      "\traidId: string,",
      "\trewardGranted: boolean,",
      "}",
      "local transitions: { [RaidState]: { [RaidState]: boolean } } = {",
      "\tLobby = { Starting = true },",
      "\tStarting = { Active = true, Lobby = true },",
      "\tActive = { Resolving = true, Lobby = true },",
      "\tResolving = { Lobby = true },",
      "}",
      "export type RaidService = {",
      "\tgetSnapshot: (player: Player, raidId: string) -> RaidSnapshot?,",
      "\trequestStart: (player: Player, raidId: string) -> (boolean, string),",
      "\trequestLeave: (player: Player, raidId: string) -> boolean,",
      "}",
      "local function canTransition(from: RaidState, to: RaidState): boolean",
      "\treturn transitions[from][to] == true",
      "end",
      "return { canTransition = canTransition }"
    ].join("\n")
  },
  {
    id: "devil-trigger-progression",
    title: "Devil Trigger Transformation Progression",
    hook: "3-Stage State Machine",
    duration: "0:46",
    date: "JUN 2026",
    thumbFrames: [2, 1],
    thumbPos: "36% 56%",
    thumbScale: 1.38,
    youtubeId: "QvJXiOPWlfI",
    tags: ["Commission", "Progression", "State System"],
    categories: ["Progression", "Combat & Events"],
    summary:
      "Base, Devil Trigger, and Sin Devil Trigger forms driven by a server-validated state machine with safe respawn cleanup.",
    clientNote: null,
    architectureNotes: [
      "Explicit finite-state progression governs legal transitions across Base, Devil Trigger, and Sin Devil Trigger forms.",
      "Server validates unlock criteria and transformation eligibility before committing active form changes.",
      "Client visuals and HUD feedback mirror replicated state transitions cleanly without holding authoritative progression logic."
    ],
    edgeCases: [
      "Transition debounces block rapid toggle spam from desyncing client effects or stacking duplicate stat modifiers.",
      "Character respawn and form-exit cleanup restore base stats safely so transformation buffs do not linger across deaths.",
      "Out-of-order requests attempting to skip prerequisites (e.g., jumping straight to a locked stage) are rejected server-side."
    ],
    snippet: [
      "--!strict",
      "export type Form = \"Base\" | \"DevilTrigger\" | \"SinDevilTrigger\"",
      "export type FormSnapshot = {",
      "\tform: Form,",
      "\tunlocked: { [Form]: boolean },",
      "\trevision: number,",
      "}",
      "local transitions: { [Form]: { [Form]: boolean } } = {",
      "\tBase = { DevilTrigger = true },",
      "\tDevilTrigger = { Base = true, SinDevilTrigger = true },",
      "\tSinDevilTrigger = { DevilTrigger = true, Base = true },",
      "}",
      "export type TransformationService = {",
      "\tgetSnapshot: (player: Player) -> FormSnapshot,",
      "\trequestForm: (player: Player, form: Form) -> (boolean, string),",
      "\tresetForRespawn: (player: Player) -> (),",
      "}",
      "local function canTransition(from: Form, to: Form): boolean",
      "\treturn transitions[from][to] == true",
      "end",
      "return { canTransition = canTransition }"
    ].join("\n")
  },
  {
    id: "skill-stat-tree",
    title: "Skill & Stat Tree System",
    hook: "Branching Node Graph",
    duration: "0:45",
    date: "APR 2025",
    thumbFrames: [3, 1],
    thumbPos: "39% 57%",
    thumbScale: 1.34,
    youtubeId: "a45SR0cKKnQ",
    tags: ["Commission", "Skill Tree", "UI Hookup"],
    categories: ["Progression", "Backend"],
    summary:
      "Data-driven skill and stat tree with prerequisite checks, atomic point spending, and live replicated UI bindings.",
    clientNote: null,
    architectureNotes: [
      "Data-driven node graph defines prerequisites, branch links, point costs, and stat effects outside UI scripts.",
      "Server validates prerequisite ownership, maximum node rank, and available points atomically on every unlock request.",
      "UI binds directly to replicated unlock state so node locks, requirements, and active upgrades stay accurate."
    ],
    edgeCases: [
      "Rejects repeated/rapid purchase clicks once points are exhausted or a node reaches its cap to prevent double-spending.",
      "Blocks unlocking downstream branch nodes if parent prerequisites are missing from server-side player state.",
      "Guards against malformed or unknown node IDs passed over remote events."
    ],
    snippet: [
      "--!strict",
      "export type UnlockState = \"Idle\" | \"Validating\" | \"Committed\" | \"Rejected\"",
      "export type SkillNode = {",
      "\tid: string,",
      "\tprerequisites: { string },",
      "\tmaxRank: number,",
      "\tpointCost: number,",
      "}",
      "local transitions: { [UnlockState]: { [UnlockState]: boolean } } = {",
      "\tIdle = { Validating = true },",
      "\tValidating = { Committed = true, Rejected = true },",
      "\tCommitted = { Idle = true },",
      "\tRejected = { Idle = true },",
      "}",
      "export type SkillTreeService = {",
      "\tgetNode: (nodeId: string) -> SkillNode?,",
      "\trequestUnlock: (player: Player, nodeId: string) -> (boolean, string),",
      "\tgetRank: (player: Player, nodeId: string) -> number,",
      "}",
      "local function canTransition(from: UnlockState, to: UnlockState): boolean",
      "\treturn transitions[from][to] == true",
      "end",
      "return { canTransition = canTransition }"
    ].join("\n")
  },
  {
    id: "mission-quest-system",
    title: "Mission & Quest System (PC + Mobile)",
    hook: "PC + Mobile Quests",
    duration: "0:57",
    date: "MAY 2025",
    thumbFrames: [3, 2],
    thumbPos: "20% 34%",
    thumbScale: 1.65,
    youtubeId: "R35yWzhnP14",
    tags: ["Commission", "Missions", "Mobile UI"],
    categories: ["Progression", "Mobile UI"],
    summary:
      "Recon, Delivery, and Bounty mission runner with server-checked completion and touch-safe PC/mobile UI hookups.",
    clientNote: null,
    architectureNotes: [
      "Unified mission runner handles distinct objective templates (Recon, Delivery, Bounty) through shared lifecycle hooks.",
      "Server tracks active mission assignment, step progression, and completion verification before granting payouts.",
      "Responsive UI hookups keep mission tracking, prompts, and turn-in controls usable on both PC and mobile viewports."
    ],
    edgeCases: [
      "Prevents accepting conflicting or duplicate active missions and handles abandon/reset transitions cleanly.",
      "Touch-friendly button sizing and layout anchoring avoid overlapping default mobile movement and jump controls.",
      "Guards objective progress events against stale mission IDs after a quest has already completed or been cancelled."
    ],
    snippet: [
      "--!strict",
      "export type MissionState = \"Available\" | \"Active\" | \"Ready\" | \"Completed\" | \"Cancelled\"",
      "export type Mission = {",
      "\tid: string,",
      "\tkind: \"Recon\" | \"Delivery\" | \"Bounty\",",
      "\tstate: MissionState,",
      "\tprogress: number,",
      "\ttarget: number,",
      "}",
      "local transitions: { [MissionState]: { [MissionState]: boolean } } = {",
      "\tAvailable = { Active = true },",
      "\tActive = { Ready = true, Cancelled = true },",
      "\tReady = { Completed = true, Cancelled = true },",
      "\tCompleted = {},",
      "\tCancelled = { Available = true },",
      "}",
      "export type MissionService = {",
      "\taccept: (player: Player, missionId: string) -> (boolean, string),",
      "\tabandon: (player: Player, missionId: string) -> boolean,",
      "\tturnIn: (player: Player, missionId: string) -> (boolean, string),",
      "}",
      "local function canTransition(from: MissionState, to: MissionState): boolean",
      "\treturn transitions[from][to] == true",
      "end",
      "return { canTransition = canTransition }"
    ].join("\n")
  },
  {
    id: "progression-system-revised",
    title: "Progression System (Revised)",
    hook: "Modular Tier Backend",
    duration: "0:39",
    date: "APR 2025",
    thumbFrames: [1, 2],
    thumbPos: "36% 54%",
    thumbScale: 1.36,
    youtubeId: "6HZ-xNRvZ6k",
    tags: ["Commission", "Progression", "Backend"],
    categories: ["Progression", "Backend"],
    summary:
      "Refactored advancement backend separating tier config, spillover math, and server-only replication snapshots.",
    clientNote: null,
    architectureNotes: [
      "Refactored monolithic advancement logic into modular configuration and server service layers for easier maintenance.",
      "Centralized threshold and tier calculation so progression rules live in one authoritative place instead of scattered scripts.",
      "Clean replication boundary sends UI-ready snapshots to clients while keeping mutation authority strictly on the server."
    ],
    edgeCases: [
      "Handles multi-tier spillover and boundary values consistently when advancement crosses more than one threshold at once.",
      "Guards against invalid or negative delta inputs before updating player progression state.",
      "Isolates profile read/write hooks so future content additions do not break existing player advancement records."
    ],
    snippet: [
      "--!strict",
      "export type ProgressionState = \"Loading\" | \"Ready\" | \"Applying\" | \"Closed\"",
      "export type ProgressionSnapshot = {",
      "\tstate: ProgressionState,",
      "\ttier: number,",
      "\texperience: number,",
      "\trevision: number,",
      "}",
      "local transitions: { [ProgressionState]: { [ProgressionState]: boolean } } = {",
      "\tLoading = { Ready = true, Closed = true },",
      "\tReady = { Applying = true, Closed = true },",
      "\tApplying = { Ready = true, Closed = true },",
      "\tClosed = {},",
      "}",
      "export type ProgressionService = {",
      "\tgetSnapshot: (player: Player) -> ProgressionSnapshot?,",
      "\tapplyExperience: (player: Player, delta: number) -> (boolean, string),",
      "\tclose: (player: Player) -> (),",
      "}",
      "local function canTransition(from: ProgressionState, to: ProgressionState): boolean",
      "\treturn transitions[from][to] == true",
      "end",
      "return { canTransition = canTransition }"
    ].join("\n")
  },
  {
    id: "shinobi-gauntlet-event",
    title: "Shinobi Mock Battle / Gauntlet Event",
    hook: "Wave Arena Controller",
    duration: null,
    date: null,
    thumbFrames: null,
    thumbPos: "50% 50%",
    thumbScale: 1.04,
    youtubeId: "GIZFRjSojWA",
    tags: ["Commission", "Event System", "Scripting Only"],
    categories: ["Combat & Events", "Backend"],
    summary:
      "Round-based gauntlet event controller managing joins, spawns, eliminations, and leak-free resets (map by client).",
    clientNote: "Map provided by client; scripting scope only.",
    architectureNotes: [
      "Dedicated event controller sequences arena state, round/wave progression, and match teardown independently of map geometry.",
      "Server arbitrates participant registration, active combat eligibility, and victory/elimination transitions.",
      "Clean lifecycle reset restores spawns and event flags between runs so back-to-back sessions start reliably."
    ],
    edgeCases: [
      "Handles early participant disconnects or eliminations cleanly without leaving the gauntlet soft-locked.",
      "Prevents late or duplicate join requests from disrupting an in-progress battle round.",
      "Guards arena cleanup and event connections so repeated event cycles do not leak listeners."
    ],
    snippet: [
      "--!strict",
      "export type EventState = \"Lobby\" | \"Countdown\" | \"Round\" | \"Intermission\" | \"Cleanup\"",
      "export type EventSnapshot = {",
      "\tstate: EventState,",
      "\tround: number,",
      "\tparticipantCount: number,",
      "\trevision: number,",
      "}",
      "local transitions: { [EventState]: { [EventState]: boolean } } = {",
      "\tLobby = { Countdown = true },",
      "\tCountdown = { Round = true, Cleanup = true },",
      "\tRound = { Intermission = true, Cleanup = true },",
      "\tIntermission = { Round = true, Cleanup = true },",
      "\tCleanup = { Lobby = true },",
      "}",
      "export type GauntletService = {",
      "\tgetSnapshot: (player: Player) -> EventSnapshot,",
      "\trequestJoin: (player: Player) -> (boolean, string),",
      "\trequestLeave: (player: Player) -> boolean,",
      "}",
      "local function canTransition(from: EventState, to: EventState): boolean",
      "\treturn transitions[from][to] == true",
      "end",
      "return { canTransition = canTransition }"
    ].join("\n")
  }
];
