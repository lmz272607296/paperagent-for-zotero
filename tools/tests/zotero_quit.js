const scope = Cu.getGlobalForObject(Zotero.PaperAgent.ui.open);
if (Zotero.PaperAgent.translation.pdf.status().some(job => job.status === "running")) throw new Error("PDF job is still running");
await scope.paSaveSessionsSoon.flush();
await scope.PA_SESSION_SAVE;
Zotero.getMainWindow().setTimeout(() => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit), 1000);
return { quitScheduled: true, sessionSaveFlushed: true };
