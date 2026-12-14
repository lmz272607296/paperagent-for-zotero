const win = Zotero.getMainWindow();
const synth = win.speechSynthesis;
if (synth) {
  synth.getVoices();
  await new Promise(resolve => win.setTimeout(resolve, 1000));
}
return { speechSynthesis: !!synth, utterance: typeof win.SpeechSynthesisUtterance,
  voices: synth ? synth.getVoices().map(v => ({ name: v.name, lang: v.lang, local: v.localService, default: v.default })) : [] };
