import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { SpeechModel, SpeechSource, VoiceProvider, VoiceSettings } from '../../data';
import { fill, revealPart } from './page';
import { actionsHTML, buttonHTML, esc, openSelect, said, section, selectHTML } from './rows';
import type { RowOpts } from './rows';

const MB = (b: number): string => String(Math.max(1, Math.round(b / 1_000_000)));
export function modelWords(m: SpeechModel): string {
  if (m.state === 'ready') return 'Ready, ' + MB(m.size) + ' MB';
  if (m.state === 'fetching') return 'Downloading, ' + MB(m.done) + ' of ' + MB(m.size) + ' MB';
  return 'Not downloaded';
}
const PROVIDERS: ReadonlyArray<{ value: VoiceProvider | 'none'; label: string; desc: string }> = [
  { value: 'none', label: 'None', desc: 'No voice.' },
  { value: 'elevenlabs', label: 'ElevenLabs', desc: 'Needs an API key.' },
  { value: 'fish_audio', label: 'Fish Audio', desc: 'Needs an API key.' },
  { value: 'local', label: 'A server on this computer', desc: 'OpenAI-compatible, like Kokoro or Piper.' }
];
const providerLabel = (p: VoiceProvider | null): string => PROVIDERS.find((x) => x.value === (p ?? 'none'))?.label ?? 'None';

export function mountVoice(host: HTMLElement, src: SpeechSource | undefined = data().speech): { refresh: () => Promise<void>; reveal: () => void } {
  if (!src) { host.replaceChildren(); return { refresh: async () => undefined, reveal: () => undefined }; }
  const speech = src;
  let model: SpeechModel | null = null, modelError = '', voice: VoiceSettings = { provider: null, localUrl: null }, hasKey = false, busy = false, poll = 0, drawn = '';
  const draw = (): void => {
    const dict: RowOpts[] = model
      ? [{
        label: 'Speech model', sub: model.failed ?? 'Turns what you say into text, on this computer.',
        control: '<span class="k7-row__value" data-model-state="' + model.state + '">' + esc(modelWords(model)) + '</span>' +
          actionsHTML(model.state === 'absent' ? buttonHTML('Download', { attrs: { 'data-speech': 'fetch' } }) : model.state === 'ready' ? buttonHTML('Delete', { variant: 'ghost', attrs: { 'data-speech': 'delete', 'aria-label': 'Delete the speech model' } }) : '')
      }, { label: 'Language', value: model.language ?? 'Automatic' }]
      : [{ label: 'Speech model', sub: modelError || 'Reading the speech model.' }];
    const p = voice.provider;
    const keyRow: RowOpts[] = p === 'elevenlabs' || p === 'fish_audio'
      ? [hasKey
        ? { label: 'API key', control: actionsHTML(buttonHTML('Change', { attrs: { 'data-voice': 'change-key' } }), buttonHTML('Remove', { variant: 'ghost', attrs: { 'data-voice': 'remove-key', 'aria-label': 'Remove the ' + providerLabel(p) + ' key' } })) }
        : { label: 'API key', control: kit.html.field({ id: 'hx-voice-key', secret: true, ariaLabel: providerLabel(p) + ' API key', placeholder: 'Paste the key' }) + actionsHTML(buttonHTML('Save', { variant: 'primary', attrs: { 'data-voice': 'save-key' } })) }]
      : p === 'local'
        ? [{ label: 'Speech address', control: kit.html.field({ id: 'hx-voice-url', inputType: 'url', ariaLabel: 'Speech address', value: voice.localUrl ?? '', placeholder: 'http://127.0.0.1:8880/v1/audio/speech', mono: true }) + actionsHTML(buttonHTML('Save', { variant: 'primary', attrs: { 'data-voice': 'save-url' } })) }]
        : [];
    const html = section('Dictation', dict, { 'data-part': 'dictation' }) +
      section('Voice', [{ label: 'Voice', sub: 'Talking to bots arrives in a later update.', control: selectHTML('voice', 'Voice', providerLabel(p)) }, ...keyRow], { 'data-part': 'voice', id: 'hx-set-voice' });
    if (html === drawn && host.firstChild) return;
    drawn = html;
    fill(host, html);
  };
  const readModel = async (): Promise<void> => {
    try { model = await speech.model(); modelError = ''; } catch (e) { model = null; modelError = 'The speech model could not be read: ' + said(e); }
    window.clearTimeout(poll);
    if (model?.state === 'fetching') poll = window.setTimeout(() => { void readModel().then(draw); }, 500);
  };
  const readVoice = async (): Promise<void> => {
    try { voice = await speech.voice(); hasKey = voice.provider === 'elevenlabs' || voice.provider === 'fish_audio' ? await speech.hasKey(voice.provider) : false; } catch (e) { kit.notify(said(e)); }
  };
  const act = (p: Promise<unknown>, done?: string): void => {
    if (busy) return;
    busy = true;
    p.then(() => { if (done) kit.notify(done); }, (e: unknown) => { kit.notify(said(e)); }).finally(() => { busy = false; void Promise.all([readModel(), readVoice()]).then(draw); });
  };
  host.addEventListener('click', (e) => {
    const t = e.target as Element;
    const s = t.closest<HTMLElement>('[data-speech]')?.dataset['speech'];
    if (s === 'fetch') { act(speech.fetchModel().then((m) => { model = m; })); return; }
    if (s === 'delete') { act(speech.deleteModel().then((m) => { model = m; }), 'Speech model deleted; the mic fetches it again'); return; }
    const sel = t.closest<HTMLElement>('[data-select="voice"]');
    if (sel) {
      openSelect(sel, { label: 'Voice', value: voice.provider ?? 'none', choices: PROVIDERS, onPick: (v) => {
        const provider = v === 'none' ? null : (v as VoiceProvider);
        if (provider === 'local' && !voice.localUrl) { voice = { ...voice, provider }; hasKey = false; draw(); host.querySelector<HTMLInputElement>('#hx-voice-url')?.focus(); return; }
        act(speech.setVoice({ provider, localUrl: voice.localUrl }));
      } });
      return;
    }
    const v = t.closest<HTMLElement>('[data-voice]')?.dataset['voice'];
    const p = voice.provider;
    if (v === 'save-key' && (p === 'elevenlabs' || p === 'fish_audio')) {
      const input = host.querySelector<HTMLInputElement>('#hx-voice-key');
      const key = input?.value.trim() ?? '';
      if (input) input.value = '';
      if (!key) { kit.notify('Paste the key first'); return; }
      act(speech.setKey(p, key).then(() => speech.setVoice({ provider: p, localUrl: voice.localUrl })), 'Saved on this computer');
    } else if (v === 'change-key') { hasKey = false; draw(); host.querySelector<HTMLInputElement>('#hx-voice-key')?.focus(); }
    else if (v === 'remove-key' && (p === 'elevenlabs' || p === 'fish_audio')) act(speech.deleteKey(p), 'The key was removed');
    else if (v === 'save-url') {
      const url = host.querySelector<HTMLInputElement>('#hx-voice-url')?.value.trim() ?? '';
      if (!url) { kit.notify('Type the server’s speech address first'); return; }
      act(speech.setVoice({ provider: 'local', localUrl: url }), 'Saved');
    }
  });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const id = (e.target as HTMLElement).id;
    if (id === 'hx-voice-key' || id === 'hx-voice-url') { e.preventDefault(); host.querySelector<HTMLElement>(id === 'hx-voice-key' ? '[data-voice="save-key"]' : '[data-voice="save-url"]')?.click(); }
  });
  draw();
  const refresh = async (): Promise<void> => { await Promise.all([readModel(), readVoice()]); draw(); };
  void refresh();
  return { refresh, reveal: () => { revealPart(host.querySelector('#hx-set-voice')?.closest('.k7-section') ?? null); } };
}
