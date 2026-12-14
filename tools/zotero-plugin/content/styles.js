var PA_CSS = `
/* ============ Paper Agent · 基础 ============ */
.pa-root, .pa-root * { box-sizing: border-box; }
.pa-root {
  --pa-accent: #875044;
  --pa-accent2: #a95d63;
  --pa-sand: #e3c6b5;
  --pa-peach: #ffc6b0;
  --pa-apricot: #ffc3b3;
  --pa-rose: #ffbfbf;
  --pa-bg: #f9eee7;
  --pa-bg2: #fff8f3;
  --pa-bg3: #e3c6b5;
  --pa-fg: #392d2a;
  --pa-fg2: #715b53;
  --pa-border: rgba(108, 68, 49, 0.17);
  --pa-shadow: 0 8px 24px rgba(108, 68, 49, 0.09);
  --pa-radius: 14px;
  font-family: -apple-system, "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
  color: var(--pa-fg);
  font-size: 13px;
}
@media (prefers-color-scheme: dark) {
  .pa-root {
    --pa-bg: #2b2322;
    --pa-bg2: #362b29;
    --pa-bg3: #4c3934;
    --pa-fg: #f8e9df;
    --pa-fg2: #d3b5a9;
    --pa-accent: #ffc6b0;
    --pa-accent2: #ffbfbf;
    --pa-border: rgba(255, 198, 176, 0.19);
    --pa-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
  }
}

/* ============ 右侧 Dock ============ */
#pa-dock {
  background: var(--pa-bg);
  border-left: 1px solid var(--pa-border);
  color-scheme: light dark;
  flex-direction: column;
}
#pa-launcher-rail { display: flex; flex-direction: column; align-items: center; flex: 0 0 42px; width: 42px; padding: 8px 3px; background: var(--pa-bg); border-left: 1px solid var(--pa-border); }
.pa-launcher { width: 34px; height: 36px; padding: 3px; border: 1px solid transparent; border-radius: 11px; background: transparent; cursor: pointer; }
.pa-launcher img { display: block; width: 28px; height: 28px; }
.pa-launcher:hover, .pa-launcher[aria-expanded="true"] { background: var(--pa-peach); border-color: #b67d68; }
.pa-root button:focus-visible, .pa-root select:focus-visible, .pa-root summary:focus-visible { outline: 2px solid var(--pa-accent); outline-offset: 2px; }
#pa-dock-splitter {
  min-width: 6px;
  width: 6px;
  background: transparent;
  cursor: col-resize;
  opacity: 0.75;
  transition: background 0.15s;
}
#pa-dock-splitter:hover { background: #e3c6b5; }
#pa-dock-splitter grippy { opacity: 0.35; }

#pa-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  width: 100%; min-width: 0; flex: 1;
  background: var(--pa-bg);
  overflow: hidden;
}

/* ---- 顶部标签页 ---- */
.pa-tabbar {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  padding: 8px 8px 0;
  background: var(--pa-bg2);
  border-bottom: 1px solid var(--pa-border);
  user-select: none;
  flex: none;
}
.pa-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  border-radius: 10px 10px 0 0;
  border: 1px solid transparent;
  border-bottom: none;
  background: transparent;
  color: var(--pa-fg2);
  font-size: 12.5px;
  font-family: inherit;
  cursor: pointer;
  position: relative;
  transition: background 0.15s, color 0.15s;
}
.pa-tab:hover { color: var(--pa-fg); background: color-mix(in srgb, var(--pa-bg3) 55%, transparent); }
.pa-tab.pa-active {
  background: var(--pa-bg);
  color: var(--pa-fg);
  border-color: var(--pa-border);
  box-shadow: 0 1px 0 var(--pa-bg);
}
.pa-tab-ico {
  width: 19px; height: 19px; border-radius: 6px;
  background: linear-gradient(135deg, var(--pa-accent), var(--pa-accent2));
  color: #fff; font-size: 10px; font-weight: 700;
  display: inline-flex; align-items: center; justify-content: center;
}
.pa-tab-spacer { flex: 1; }
.pa-badge {
  min-width: 15px; height: 15px; padding: 0 4px; border-radius: 999px;
  background: #ef4444; color: #fff; font-size: 9.5px; line-height: 15px;
  text-align: center;
}
.pa-iconbtn {
  width: 26px; height: 26px; border-radius: 8px; border: none; cursor: pointer;
  background: transparent; color: var(--pa-fg2); font-size: 14px; line-height: 1;
  display: flex; align-items: center; justify-content: center;
  transition: background 0.15s, color 0.15s;
}
.pa-iconbtn:hover { background: var(--pa-bg3); color: var(--pa-fg); }
.pa-iconbtn.pa-active { background: color-mix(in srgb, var(--pa-accent) 16%, transparent); color: var(--pa-accent); }
.pa-dockbtn { margin-bottom: 4px; }

/* ---- 视图 ---- */
.pa-view { flex: 1; min-height: 0; min-width: 0; width: 100%; display: flex; flex-direction: column; }
.pa-agent-view { display: flex; }
.pa-trans-view { display: flex; overflow-y: auto; padding: 0 0 16px; }

/* ---- Agent 头部 ---- */
.pa-ctxbar {
  display: flex; align-items: flex-start; gap: 8px;
  padding: 9px 12px; font-size: 11.5px; color: var(--pa-fg2);
  background: var(--pa-bg2);
  border-bottom: 1px solid var(--pa-border);
  flex: none;
}
.pa-ctx-main { flex: 1; min-width: 0; }
.pa-ctx-title {
  font-size: 12px; color: var(--pa-fg); font-weight: 600;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  margin-bottom: 4px;
}
.pa-ctx-sub { display: flex; align-items: center; gap: 6px; }
.pa-session-select {
  flex: 1; min-width: 0; max-width: 100%;
  border: 1px solid var(--pa-border); border-radius: 7px;
  background: var(--pa-bg); color: var(--pa-fg2);
  font-size: 10.8px; font-family: inherit; padding: 2px 5px; outline: none;
}
.pa-pinbtn {
  flex: none; border: 1px solid var(--pa-border); border-radius: 7px;
  background: var(--pa-bg); color: var(--pa-fg2); cursor: pointer;
  font-size: 10.5px; padding: 3px 7px; white-space: nowrap;
}
.pa-pinbtn.pa-active { border-color: color-mix(in srgb, var(--pa-accent) 50%, var(--pa-border)); color: var(--pa-accent); }

.pa-toolbar {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 8px 12px 2px; flex: none;
}
.pa-modes { display: inline-flex; border: 1px solid var(--pa-border); border-radius: 8px; overflow: hidden; }
.pa-mode-btn {
  border: none; background: var(--pa-bg2); color: var(--pa-fg2); cursor: pointer;
  font-size: 11.5px; font-family: inherit; padding: 4px 10px;
}
.pa-mode-btn + .pa-mode-btn { border-left: 1px solid var(--pa-border); }
.pa-mode-btn.pa-active { background: linear-gradient(120deg, var(--pa-accent), var(--pa-accent2)); color: #fff; font-weight: 600; }
.pa-toggle { display: inline-flex; align-items: center; gap: 3px; cursor: pointer; font-size: 11.3px; color: var(--pa-fg2); }
.pa-toggle input { accent-color: var(--pa-accent); }
.pa-minibtn {
  margin-left: auto; border: 1px solid var(--pa-border); border-radius: 7px;
  background: var(--pa-bg2); color: var(--pa-fg2); cursor: pointer;
  font-size: 10.8px; font-family: inherit; padding: 3px 8px;
}
.pa-minibtn:hover { border-color: var(--pa-accent); color: var(--pa-accent); }

.pa-chips { display: flex; gap: 6px; padding: 6px 12px 2px; flex-wrap: wrap; flex: none; }
.pa-chip {
  border: 1px solid var(--pa-border); background: var(--pa-bg2); color: var(--pa-fg);
  padding: 4px 10px; border-radius: 999px; font-size: 11.3px; cursor: pointer;
  font-family: inherit; transition: all 0.15s;
}
.pa-chip:hover { border-color: var(--pa-accent); color: var(--pa-accent); background: color-mix(in srgb, var(--pa-accent) 8%, var(--pa-bg)); }
.pa-chip.pa-chip-active { background: var(--pa-accent); border-color: var(--pa-accent); color: #fff; }

/* ---- 消息 ---- */
.pa-msgs { flex: 1; min-height: 0; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.pa-msgs::-webkit-scrollbar { width: 8px; }
.pa-msgs::-webkit-scrollbar-thumb { background: var(--pa-bg3); border-radius: 8px; }
.pa-empty { padding: 18px 12px; color: var(--pa-fg2); }
.pa-empty-title { font-size: 20px; font-weight: 700; letter-spacing: 0.3px; background: linear-gradient(120deg, var(--pa-accent), var(--pa-accent2)); -webkit-background-clip: text; background-clip: text; color: transparent; margin-bottom: 4px; }
.pa-empty-sub { font-size: 12px; margin-bottom: 12px; }
.pa-empty-list { margin: 0; padding-left: 18px; font-size: 11.8px; line-height: 1.8; }

.pa-msg { display: flex; gap: 8px; width: 100%; min-width: 0; max-width: 100%; flex: none; }
.pa-msg .pa-avatar {
  width: 24px; height: 24px; border-radius: 8px; flex: none; margin-top: 2px;
  background: linear-gradient(135deg, var(--pa-accent), var(--pa-accent2));
  color: #fff; font-size: 10.5px; font-weight: 700;
  display: flex; align-items: center; justify-content: center;
}
.pa-msg.pa-user { flex-direction: row-reverse; }
.pa-msg.pa-user .pa-avatar { background: var(--pa-bg3); color: var(--pa-fg2); }
.pa-bubble {
  border-radius: 12px; padding: 9px 12px; line-height: 1.62; font-size: 12.8px;
  background: var(--pa-bg2); border: 1px solid var(--pa-border);
  flex: 1; min-width: 0; max-width: 100%; overflow-wrap: anywhere; white-space: normal;
  user-select: text;
}
.pa-msg.pa-user .pa-bubble { flex: 0 1 auto; max-width: 88%; background: linear-gradient(120deg, var(--pa-apricot), var(--pa-rose)); color: #392d2a; border: none; border-radius: 16px 16px 4px 16px; white-space: pre-wrap; }
.pa-msg.pa-assistant .pa-bubble { box-shadow: var(--pa-shadow); padding: 14px; border-radius: 4px 16px 16px; line-height: 1.8; }
.pa-bubble h3 { margin: 6px 0 4px; font-size: 13px; }
.pa-bubble p { margin: 4px 0; }
.pa-bubble ul { margin: 4px 0; padding-left: 18px; }
.pa-bubble li { margin: 2px 0; }
.pa-bubble code { background: rgba(180, 117, 87, 0.13); padding: 1px 5px; border-radius: 5px; font-family: Consolas, monospace; font-size: 11.8px; }
.pa-bubble pre { background: var(--pa-bg3); padding: 8px 10px; border-radius: 8px; overflow-x: auto; font-size: 11.5px; }
.pa-bubble a { color: var(--pa-accent); }
.pa-msg.pa-user .pa-bubble a { color: #703c30; text-decoration: underline; }
.pa-msg.pa-system .pa-bubble { background: transparent; border: 1px dashed var(--pa-border); color: var(--pa-fg2); font-size: 11.5px; }
.pa-trace { flex: 1; min-width: 0; padding-top: 4px; }
.pa-trace-line { font-size: 10.8px; color: var(--pa-fg2); line-height: 1.6; overflow-wrap: anywhere; }
.pa-trace { margin-top: 10px; border-top: 1px solid var(--pa-border); }
.pa-trace summary { cursor: pointer; color: var(--pa-fg2); font-size: 11px; padding: 5px 0; }
.pa-table-wrap { max-width: 100%; overflow-x: auto; }
.pa-bubble table { border-collapse: collapse; font-size: 12px; width: 100%; color: var(--pa-fg); }
.pa-bubble th, .pa-bubble td { border: 1px solid var(--pa-border); padding: 6px 8px; text-align: left; }
.pa-bubble th { background: var(--pa-bg); }
.pa-message .pa-trace { margin-left: 32px; }

.pa-typing { display: inline-flex; gap: 4px; padding: 4px 2px; }
.pa-typing i { width: 6px; height: 6px; border-radius: 50%; background: var(--pa-accent); animation: pa-blink 1.2s infinite; }
.pa-typing i:nth-child(2) { animation-delay: 0.2s; }
.pa-typing i:nth-child(3) { animation-delay: 0.4s; }
@keyframes pa-blink { 0%, 60%, 100% { opacity: 0.25; transform: translateY(0); } 30% { opacity: 1; transform: translateY(-3px); } }

.pa-composer { border-top: 1px solid var(--pa-border); padding: 9px 10px 10px; background: var(--pa-bg); flex: none; }
.pa-inputrow { display: flex; gap: 8px; align-items: flex-end; }
.pa-input {
  flex: 1; resize: none; border: 1px solid var(--pa-border); border-radius: 10px;
  padding: 8px 10px; font-size: 12.8px; font-family: inherit; line-height: 1.5;
  background: var(--pa-bg2); color: var(--pa-fg); max-height: 150px; min-height: 36px;
  outline: none; transition: border 0.15s;
}
.pa-input:focus { border-color: var(--pa-accent); }
.pa-send {
  height: 36px; padding: 0 14px; border: none; border-radius: 10px; cursor: pointer;
  background: linear-gradient(120deg, var(--pa-accent), var(--pa-accent2)); color: #fff;
  font-size: 12.5px; font-weight: 600; font-family: inherit; transition: filter 0.15s;
}
.pa-send:hover { filter: brightness(1.1); }
.pa-send:disabled { opacity: 0.5; cursor: default; }
.pa-hint { font-size: 10.2px; color: var(--pa-fg2); margin-top: 5px; text-align: right; }

/* ---- 翻译 ---- */
.pa-trans-head {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 10px 12px; background: var(--pa-bg2); border-bottom: 1px solid var(--pa-border);
  position: sticky; top: 0; z-index: 2;
}
.pa-trans-title { font-weight: 600; font-size: 13px; }
.pa-trans-badge {
  font-size: 10px; padding: 1px 7px; border-radius: 999px;
  background: color-mix(in srgb, var(--pa-accent) 14%, transparent);
  color: var(--pa-accent); border: 1px solid color-mix(in srgb, var(--pa-accent) 30%, transparent);
}
.pa-trans-badge.pa-busy { animation: pa-pulse 1.2s infinite; }
@keyframes pa-pulse { 0%,100% { opacity: 0.55; } 50% { opacity: 1; } }
.pa-head-spacer { flex: 1; }
.pa-trans-tools {
  display: flex; gap: 6px; align-items: center; padding: 9px 12px 2px; flex-wrap: wrap;
}
.pa-trans-tools select {
  border: 1px solid var(--pa-border); border-radius: 7px; background: var(--pa-bg2);
  color: var(--pa-fg); font-size: 11px; font-family: inherit; padding: 4px 6px; outline: none;
}
.pa-trans-block { padding: 9px 12px 0; }
.pa-trans-label {
  display: flex; align-items: center; justify-content: space-between;
  font-size: 11px; color: var(--pa-fg2); margin-bottom: 5px; font-weight: 600;
  letter-spacing: 0.2px;
}
.pa-trans-meta { font-weight: 400; font-size: 10.2px; opacity: 0.85; }
.pa-trans-input {
  width: 100%; min-height: 92px; max-height: 220px; resize: vertical;
  border: 1px solid var(--pa-border); border-radius: 10px; padding: 8px 10px;
  background: var(--pa-bg2); color: var(--pa-fg); font-size: 12.4px; line-height: 1.6;
  font-family: inherit; outline: none;
}
.pa-trans-input:focus { border-color: var(--pa-accent); }
.pa-trans-btnrow { display: flex; gap: 7px; margin-top: 7px; }
.pa-ipa-credit { display: inline-block; font-size: 10px; color: var(--pa-fg2); margin-top: 7px; text-decoration: none; }
.pa-ipa-credit:hover { text-decoration: underline; }
.pa-ipa { white-space: pre-wrap; overflow-wrap: anywhere; font-family: "Segoe UI", "Arial", sans-serif; font-size: 12px; line-height: 1.65; color: var(--pa-fg2); padding: 2px 0 4px; }
.pa-speech-tools { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 3px; }
.pa-speech-tools .pa-minibtn { margin-left: 0; }
.pa-speech-tools button[aria-pressed="true"] { background: var(--pa-peach); color: #392d2a; }
.pa-speech-status { display: block; min-height: 0; font-size: 10.5px; line-height: 1.6; color: var(--pa-fg2); margin-top: 4px; }
.pa-readalong { max-height: 125px; overflow-y: auto; overflow-wrap: anywhere; white-space: pre-wrap; font-size: 12px; line-height: 1.9; padding: 7px 9px; margin-top: 5px; border: 1px solid var(--pa-border); border-radius: 8px; user-select: text; }
.pa-readalong mark { color: #392d2a; background: #ffc6b0; border-radius: 3px; padding: 1px 2px; }
.pa-speak-result { margin-top: 6px; }
.pa-trans-out {
  min-height: 64px; border: 1px solid var(--pa-border); border-radius: 10px;
  padding: 10px 12px; background: var(--pa-bg2); font-size: 13px; line-height: 1.72;
  white-space: pre-wrap; user-select: text; overflow-wrap: anywhere;
}
.pa-trans-out.pa-trans-placeholder { color: var(--pa-fg2); font-size: 11.8px; }
.pa-trans-error { color: #ef4444; font-size: 11.8px; }
.pa-trans-history { padding-bottom: 8px; }
.pa-history-list { display: flex; flex-direction: column; gap: 5px; }
.pa-hist-empty { color: var(--pa-fg2); font-size: 11px; padding: 3px 0; }
.pa-hist-card {
  border: 1px solid var(--pa-border); border-radius: 9px; padding: 6px 8px;
  background: var(--pa-bg); cursor: pointer; transition: border 0.15s;
}
.pa-hist-card:hover { border-color: var(--pa-accent); }
.pa-hist-src { font-size: 10.8px; color: var(--pa-fg2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pa-hist-out { font-size: 11.5px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ---- 设置 ---- */
.pa-settings { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 14px 18px; }
.pa-set-h {
  font-size: 11px; font-weight: 700; color: var(--pa-accent);
  text-transform: uppercase; letter-spacing: 0.6px;
  margin: 16px 0 6px; padding-bottom: 4px; border-bottom: 1px solid var(--pa-border);
}
.pa-set-h:first-child { margin-top: 2px; }
.pa-set-hint { font-size: 10.7px; color: var(--pa-fg2); line-height: 1.65; margin: 6px 0 2px; padding: 7px 9px; background: var(--pa-bg2); border-radius: 8px; }
.pa-settings label { display: block; font-size: 11.3px; color: var(--pa-fg2); margin: 9px 0 4px; }
.pa-settings label.pa-toggle { display: inline-flex; margin: 8px 10px 0 0; }
.pa-settings input, .pa-settings select, .pa-settings textarea {
  width: 100%; border: 1px solid var(--pa-border); border-radius: 9px; padding: 7px 9px;
  font-size: 12.2px; background: var(--pa-bg2); color: var(--pa-fg); font-family: inherit; outline: none;
}
.pa-settings label.pa-toggle input { width: auto; }
.pa-settings input:focus, .pa-settings textarea:focus, .pa-settings select:focus { border-color: var(--pa-accent); }
.pa-settings textarea { resize: vertical; min-height: 54px; line-height: 1.5; }
.pa-btnrow { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
.pa-btn {
  padding: 7px 13px; border-radius: 9px; border: 1px solid var(--pa-border); cursor: pointer;
  background: var(--pa-bg2); color: var(--pa-fg); font-size: 12px; font-family: inherit; transition: all 0.15s;
}
.pa-btn:hover { border-color: var(--pa-accent); color: var(--pa-accent); }
.pa-btn.pa-primary { background: linear-gradient(120deg, var(--pa-accent), var(--pa-accent2)); color: #fff; border: none; font-weight: 600; }
.pa-btn.pa-primary:hover { filter: brightness(1.1); }
.pa-btn.pa-danger:hover { border-color: #ef4444; color: #ef4444; }

/* ---- 条目侧栏 section ---- */
.pa-section { display: flex; flex-direction: column; gap: 9px; padding: 2px 0 10px; }
.pa-srow { display: flex; gap: 6px; flex-wrap: wrap; }
.pa-sbtn {
  padding: 5px 11px; border-radius: 8px; border: 1px solid var(--pa-border); cursor: pointer;
  background: var(--pa-bg2); color: var(--pa-fg); font-size: 11.5px; font-family: inherit; transition: all 0.15s;
}
.pa-sbtn:hover { border-color: var(--pa-accent); color: var(--pa-accent); }
.pa-sbtn.pa-primary { background: linear-gradient(120deg, var(--pa-accent), var(--pa-accent2)); color: #fff; border: none; }
.pa-sbtn:disabled { opacity: 0.55; cursor: default; }
.pa-status { font-size: 11.5px; color: var(--pa-fg2); min-height: 16px; line-height: 1.5; }
.pa-summary {
  font-size: 12px; line-height: 1.6; background: var(--pa-bg2); border: 1px solid var(--pa-border);
  border-radius: 10px; padding: 9px 11px; max-height: 190px; overflow-y: auto; white-space: pre-wrap;
}
.pa-graphbox { border: 1px solid var(--pa-border); border-radius: 10px; overflow: hidden; background: var(--pa-bg); }
.pa-graphbox svg { display: block; width: 100%; height: auto; }
.pa-graphhead { display: flex; align-items: center; gap: 8px; padding: 7px 10px; background: var(--pa-bg2); font-size: 11.5px; color: var(--pa-fg2); border-bottom: 1px solid var(--pa-border); }
.pa-graphhead .pa-legend { display: flex; gap: 9px; margin-left: auto; }
.pa-legend span { display: inline-flex; align-items: center; gap: 4px; }
.pa-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.pa-muted { color: var(--pa-fg2); font-size: 11.5px; }
.pa-tab-ico, .pa-msg .pa-avatar, .pa-mode-btn.pa-active, .pa-send, .pa-btn.pa-primary, .pa-sbtn.pa-primary { background: linear-gradient(120deg, var(--pa-peach), var(--pa-rose)); color: #392d2a; }
.pa-empty-title { color: var(--pa-accent); background: none; }
.pa-input { min-width: 0; }
.pa-msg.pa-assistant .pa-avatar { display: none; }
.pa-tab { padding: 9px 10px; white-space: nowrap; }
.pa-pdf-card { margin: 14px 12px 8px; padding: 14px; border: 1px solid var(--pa-border); border-radius: 14px; background: var(--pa-bg2); box-shadow: var(--pa-shadow); }
.pa-pdf-card h3 { margin: 0 0 6px; font-size: 14px; }
.pa-pdf-card p { font-size: 11.5px; line-height: 1.6; color: var(--pa-fg2); }
.pa-pdf-status { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11.5px; line-height: 1.7; margin-top: 8px; }
.pa-root button:disabled { opacity: .55; cursor: default; }
`;
