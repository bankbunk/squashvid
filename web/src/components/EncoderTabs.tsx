import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { Film, SlidersHorizontal, Volume2, Captions, ShieldCheck } from 'lucide-react';
import type { ComposerSavedState, EncoderConfig, SourceType } from '@shared/types.ts';

type TabKey = ComposerSavedState['activeSettingsTab'];

const TABS: Array<{ id: TabKey; label: string; icon: typeof Film }> = [
  { id: 'video', label: 'Video', icon: Film },
  { id: 'dimensions', label: 'Dimensions & Filters', icon: SlidersHorizontal },
  { id: 'audio', label: 'Audio', icon: Volume2 },
  { id: 'subtitles', label: 'Subtitles & Meta', icon: Captions },
  { id: 'delivery', label: 'Delivery & Auth', icon: ShieldCheck },
];

const X26X_PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'];

interface EncoderTabsProps {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  config: EncoderConfig;
  onChange: (patch: Partial<EncoderConfig>) => void;
  cookies: string;
  onCookiesChange: (val: string) => void;
  archivePassword?: string;
  onArchivePasswordChange?: (val: string) => void;
}

export function EncoderTabs({
  activeTab,
  onTabChange,
  config,
  onChange,
  cookies,
  onCookiesChange,
  archivePassword = '',
  onArchivePasswordChange,
}: EncoderTabsProps) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelRefs = useRef<Partial<Record<TabKey, HTMLDivElement | null>>>({});

  // Sync hidden="until-found" beforematch so Ctrl+F opens matching inactive tab!
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    for (const t of TABS) {
      const el = panelRefs.current[t.id];
      if (!el) continue;
      const onMatch = () => onTabChange(t.id);
      el.addEventListener('beforematch', onMatch);
      cleanups.push(() => el.removeEventListener('beforematch', onMatch));
    }
    return () => cleanups.forEach((fn) => fn());
  }, [onTabChange]);

  // Apply hidden="until-found" cleanly via DOM attribute
  useEffect(() => {
    for (const t of TABS) {
      const el = panelRefs.current[t.id];
      if (!el) continue;
      if (t.id === activeTab) {
        el.removeAttribute('hidden');
      } else {
        el.setAttribute('hidden', 'until-found');
      }
    }
  }, [activeTab]);

  function selectTab(tab: TabKey, index: number, focus = false) {
    onTabChange(tab);
    const btn = tabRefs.current[index];
    if (btn) {
      if (focus) btn.focus();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const cur = TABS.findIndex((t) => t.id === activeTab);
    if (cur === -1) return;
    let next = -1;
    if (e.key === 'ArrowRight') next = (cur + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (cur - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next !== -1) {
      e.preventDefault();
      selectTab(TABS[next].id, next, true);
    }
  }

  const isAudioOnly = config.videoCodec === 'none';
  const isCopyVideo = config.videoCodec === 'copy';
  const isAv1 = config.videoCodec === 'libsvtav1';
  const isHevc = config.videoCodec === 'libx265';
  const isH264 = config.videoCodec === 'libx264';

  const crfRange = isAv1 ? { min: 18, max: 60, rec: '42–50' } : isHevc ? { min: 16, max: 38, rec: '24–30' } : { min: 16, max: 34, rec: '21–26' };

  return (
    <div style={{ borderTop: '1px solid var(--border)' }}>
      <div
        role="tablist"
        aria-label="Encoder settings sections"
        className="enc-tablist"
        onKeyDown={onKeyDown}
      >
        {TABS.map((t, idx) => {
          const Icon = t.icon;
          const selected = t.id === activeTab;
          return (
            <button
              key={t.id}
              ref={(el) => { tabRefs.current[idx] = el; }}
              id={`${baseId}-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className="enc-tab"
              onClick={() => selectTab(t.id, idx)}
            >
              <Icon size={14} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="enc-panels">
        {/* VIDEO TAB */}
        <div
          ref={(el) => { panelRefs.current.video = el; }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-video`}
          className="enc-panel"
        >
          <div className="enc-panel-inner stack-md">
            <div className="form-grid-3">
              <div className="field">
                <label htmlFor={`${baseId}-vcodec`} className="field-label">Video Encoder</label>
                <select
                  id={`${baseId}-vcodec`}
                  className="select"
                  value={config.videoCodec}
                  onChange={(e) => {
                    const vc = e.target.value as EncoderConfig['videoCodec'];
                    const patch: Partial<EncoderConfig> = { videoCodec: vc };
                    if (vc === 'libsvtav1') {
                      patch.encoderPreset = '6';
                      patch.crf = 46;
                      patch.bitDepth = 10;
                    } else if (vc === 'libx265') {
                      patch.encoderPreset = 'medium';
                      patch.crf = 28;
                      patch.bitDepth = 10;
                    } else if (vc === 'libx264') {
                      patch.encoderPreset = 'medium';
                      patch.crf = 24;
                      patch.bitDepth = 8;
                    } else if (vc === 'none') {
                      patch.container = config.audioCodec === 'libopus' ? 'opus' : config.audioCodec === 'flac' ? 'flac' : 'm4a';
                    }
                    if (vc !== 'none' && ['m4a', 'opus', 'flac'].includes(config.container)) {
                      patch.container = 'mp4';
                    }
                    onChange(patch);
                  }}
                >
                  <option value="libsvtav1">AV1 (SVT-AV1-Essential · Default)</option>
                  <option value="libx265">H.265 / HEVC (libx265 · Apple/Older devices)</option>
                  <option value="libx264">H.264 / AVC (libx264 · Universal)</option>
                  <option value="copy">Stream Copy (No Video Re-encode)</option>
                  <option value="none">None (Audio Only)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-container`} className="field-label">Container</label>
                <select
                  id={`${baseId}-container`}
                  className="select"
                  value={config.container}
                  onChange={(e) => onChange({ container: e.target.value as EncoderConfig['container'] })}
                >
                  {isAudioOnly ? (
                    <>
                      <option value="m4a">M4A (AAC · Universal)</option>
                      <option value="opus">OPUS (Best efficiency)</option>
                      <option value="flac">FLAC (Lossless)</option>
                    </>
                  ) : (
                    <>
                      <option value="mp4">MP4 (Best player/Bunkr preview)</option>
                      <option value="mkv">MKV (All subs &amp; audio codecs)</option>
                      <option value="webm">WEBM (AV1 + Opus)</option>
                    </>
                  )}
                </select>
              </div>

              {!isAudioOnly && !isCopyVideo ? (
                <div className="field">
                  <label className="field-label">
                    Color Depth
                    <span className="field-hint">{isH264 ? '8-bit only' : '10-bit stops dark banding'}</span>
                  </label>
                  <div className="segmented" style={{ width: '100%' }}>
                    <button
                      type="button"
                      className={`seg-btn ${config.bitDepth === 8 || isH264 ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => onChange({ bitDepth: 8 })}
                    >
                      8-bit
                    </button>
                    <button
                      type="button"
                      className={`seg-btn accent ${config.bitDepth === 10 && !isH264 ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      disabled={isH264}
                      onClick={() => onChange({ bitDepth: 10 })}
                    >
                      10-bit
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {!isAudioOnly && !isCopyVideo ? (
              <>
                <div className="form-grid-2">
                  <div className="field">
                    <label className="field-label">Rate Control Mode</label>
                    <div className="segmented" style={{ width: '100%' }}>
                      <button
                        type="button"
                        className={`seg-btn accent ${config.rateControl === 'crf' ? 'active' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => onChange({ rateControl: 'crf', twoPass: false })}
                      >
                        Constant Quality (CRF)
                      </button>
                      <button
                        type="button"
                        className={`seg-btn accent ${config.rateControl === 'abr' ? 'active' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => onChange({ rateControl: 'abr' })}
                      >
                        Avg Bitrate (kbps)
                      </button>
                      <button
                        type="button"
                        className={`seg-btn accent ${config.rateControl === 'target_mb' ? 'active' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => onChange({ rateControl: 'target_mb', twoPass: true })}
                      >
                        Target Size (MB)
                      </button>
                    </div>
                  </div>

                  {config.rateControl === 'crf' ? (
                    <div className="field">
                      <label htmlFor={`${baseId}-crf`} className="field-label">
                        Constant Quality (CRF)
                        <span className="field-hint">Lower = sharper · sweet spot {crfRange.rec}</span>
                      </label>
                      <div className="range-wrap">
                        <input
                          id={`${baseId}-crf`}
                          type="range"
                          min={crfRange.min}
                          max={crfRange.max}
                          step={1}
                          value={config.crf}
                          onChange={(e) => onChange({ crf: Number(e.target.value) })}
                        />
                        <span className="range-val">CRF {config.crf}</span>
                      </div>
                    </div>
                  ) : config.rateControl === 'abr' ? (
                    <div className="field">
                      <label htmlFor={`${baseId}-abr`} className="field-label">
                        Average Video Bitrate (kbps)
                        <span className="field-hint">Your HandBrake baseline: 950 kbps</span>
                      </label>
                      <div className="row">
                        <input
                          id={`${baseId}-abr`}
                          type="number"
                          className="input mono"
                          min={150}
                          max={25000}
                          step={50}
                          value={config.bitrateKbps}
                          onChange={(e) => onChange({ bitrateKbps: Math.max(150, Number(e.target.value) || 950) })}
                        />
                        {!isAv1 ? (
                          <label className="check-row" style={{ whiteSpace: 'nowrap' }}>
                            <input
                              type="checkbox"
                              checked={config.twoPass}
                              onChange={(e) => onChange({ twoPass: e.target.checked })}
                            />
                            <span>2-Pass</span>
                          </label>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <div className="field">
                      <label htmlFor={`${baseId}-tmb`} className="field-label">
                        Target Output File Size (MB)
                        <span className="field-hint">Bunkr hard max: 2000 MB (cap ≤ 1900)</span>
                      </label>
                      <input
                        id={`${baseId}-tmb`}
                        type="number"
                        className="input mono"
                        min={20}
                        max={1920}
                        step={25}
                        value={config.targetSizeMb}
                        onChange={(e) => onChange({ targetSizeMb: Math.max(20, Math.min(1920, Number(e.target.value) || 450)) })}
                      />
                    </div>
                  )}
                </div>

                <div className="form-grid-4">
                  <div className="field">
                    <label htmlFor={`${baseId}-epreset`} className="field-label">
                      Encoder Preset
                      <span className="field-hint">{isAv1 ? '0 slow – 12 fast' : 'Slower = smaller'}</span>
                    </label>
                    {isAv1 ? (
                      <div className="range-wrap" style={{ height: 34 }}>
                        <input
                          id={`${baseId}-epreset`}
                          type="range"
                          min={2}
                          max={12}
                          step={1}
                          value={Number(config.encoderPreset) || 6}
                          onChange={(e) => onChange({ encoderPreset: e.target.value })}
                        />
                        <span className="range-val" style={{ minWidth: 28 }}>P{config.encoderPreset}</span>
                      </div>
                    ) : (
                      <select
                        id={`${baseId}-epreset`}
                        className="select"
                        value={X26X_PRESETS.includes(config.encoderPreset) ? config.encoderPreset : 'medium'}
                        onChange={(e) => onChange({ encoderPreset: e.target.value })}
                      >
                        {X26X_PRESETS.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="field">
                    <label htmlFor={`${baseId}-profile`} className="field-label">Profile</label>
                    <select
                      id={`${baseId}-profile`}
                      className="select"
                      disabled={isAv1}
                      value={config.encoderProfile}
                      onChange={(e) => onChange({ encoderProfile: e.target.value })}
                    >
                      <option value="auto">Auto</option>
                      {isHevc ? (
                        <>
                          <option value="main10">main10</option>
                          <option value="main">main</option>
                        </>
                      ) : (
                        <>
                          <option value="high">high</option>
                          <option value="main">main</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor={`${baseId}-level`} className="field-label">Level</label>
                    <select
                      id={`${baseId}-level`}
                      className="select"
                      disabled={isAv1}
                      value={config.encoderLevel}
                      onChange={(e) => onChange({ encoderLevel: e.target.value })}
                    >
                      <option value="auto">Auto</option>
                      <option value="4.0">4.0</option>
                      <option value="4.1">4.1</option>
                      <option value="5.0">5.0</option>
                      <option value="5.1">5.1</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor={`${baseId}-extra`} className="field-label">Extra FFmpeg Args</label>
                    <input
                      id={`${baseId}-extra`}
                      type="text"
                      className="input mono"
                      placeholder="optional flags"
                      value={config.extraVideoArgs}
                      onChange={(e) => onChange({ extraVideoArgs: e.target.value })}
                    />
                  </div>
                </div>

                <div className="row-wrap" style={{ gap: 20, alignItems: 'flex-start' }}>
                  {isAv1 ? (
                    <div className="field" style={{ flex: '1 1 320px', maxWidth: 460 }}>
                      <label htmlFor={`${baseId}-fg`} className="field-label">
                        <span>Film Grain Synthesis (<code className="mono">AV1</code>)</span>
                        <span className="field-hint">Adds ~35% encode time when ON</span>
                      </label>
                      <select
                        id={`${baseId}-fg`}
                        className="select mono"
                        style={{ height: 30, fontSize: 11.5 }}
                        value={Number(config.av1FilmGrain || 0)}
                        onChange={(e) => onChange({ av1FilmGrain: Number(e.target.value) })}
                      >
                        <option value={0}>Off (0) — Clean / well-lit / normal videos (default, fastest)</option>
                        <option value={4}>Subtle (4) — Lightly dim video or slightly smooth skin</option>
                        <option value={6}>Light (6) — Dim bedroom lighting with mild camera fuzz</option>
                        <option value={8}>Medium (8) — Dark noisy high-ISO camera / visible grain</option>
                        <option value={12}>Heavy (12) — Very grainy low-light or classic film grain</option>
                      </select>
                      <span className="check-sub" style={{ marginTop: 2 }}>
                        Keep <strong>Off</strong> for normal clean videos. Turn on (<strong>4–6</strong> mild, <strong>8–12</strong> noisy) only when footage is visibly dark/grainy or faces look overly smooth/waxy — it strips raw noise to shrink size, then reconstructs natural grain on playback.
                      </span>
                    </div>
                  ) : null}
                  {isHevc ? (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={config.aqDarkBias}
                        onChange={(e) => onChange({ aqDarkBias: e.target.checked })}
                      />
                      <span>
                        Dark-scene tuning (<code className="mono">aq-mode=3</code>)
                        <span className="check-sub">Protects dim low-light shadows from blocking</span>
                      </span>
                    </label>
                  ) : null}
                  {config.container === 'mp4' ? (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={config.faststart}
                        onChange={(e) => onChange({ faststart: e.target.checked })}
                      />
                      <span>
                        Web optimized (<code className="mono">+faststart</code>)
                        <span className="check-sub">Moves index to start for instant Bunkr streaming</span>
                      </span>
                    </label>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>
        </div>

        {/* DIMENSIONS & FILTERS TAB */}
        <div
          ref={(el) => { panelRefs.current.dimensions = el; }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-dimensions`}
          className="enc-panel"
        >
          <div className="enc-panel-inner stack-md">
            <div className="form-grid-3">
              <div className="field">
                <label htmlFor={`${baseId}-res`} className="field-label">
                  Max Resolution
                  <span className="field-hint">Never upscales smaller sources</span>
                </label>
                <select
                  id={`${baseId}-res`}
                  className="select"
                  disabled={isAudioOnly || isCopyVideo}
                  value={config.maxResolution}
                  onChange={(e) => onChange({ maxResolution: e.target.value as EncoderConfig['maxResolution'] })}
                >
                  <option value="source">Same as source</option>
                  <option value="2160">4K (≤ 2160p)</option>
                  <option value="1440">QHD (≤ 1440p)</option>
                  <option value="1080">Full HD (≤ 1080p)</option>
                  <option value="720">HD (≤ 720p)</option>
                  <option value="480">SD (≤ 480p)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-fps`} className="field-label">
                  Framerate (FPS)
                  <span className="field-hint">60→30 cuts encode time ~50%</span>
                </label>
                <select
                  id={`${baseId}-fps`}
                  className="select"
                  disabled={isAudioOnly || isCopyVideo}
                  value={config.maxFps}
                  onChange={(e) => onChange({ maxFps: e.target.value as EncoderConfig['maxFps'] })}
                >
                  <option value="source">Same as source</option>
                  <option value="60">60 fps</option>
                  <option value="30">30 fps (Recommended)</option>
                  <option value="24">24 fps</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label">
                  Framerate Mode
                  <span className="field-hint">Peak never duplicates 24fps</span>
                </label>
                <div className="segmented" style={{ width: '100%' }}>
                  <button
                    type="button"
                    disabled={isAudioOnly || isCopyVideo || config.maxFps === 'source'}
                    className={`seg-btn accent ${config.fpsMode === 'peak' ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => onChange({ fpsMode: 'peak' })}
                  >
                    Peak (Cap)
                  </button>
                  <button
                    type="button"
                    disabled={isAudioOnly || isCopyVideo || config.maxFps === 'source'}
                    className={`seg-btn accent ${config.fpsMode === 'cfr' ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => onChange({ fpsMode: 'cfr' })}
                  >
                    Constant (CFR)
                  </button>
                </div>
              </div>
            </div>

            <div className="form-grid-3">
              <div className="field">
                <label htmlFor={`${baseId}-denoise`} className="field-label">
                  Low-Light Denoise
                  <span className="field-hint">Tames webcam grain</span>
                </label>
                <select
                  id={`${baseId}-denoise`}
                  className="select"
                  disabled={isAudioOnly || isCopyVideo}
                  value={config.denoise}
                  onChange={(e) => onChange({ denoise: e.target.value as EncoderConfig['denoise'] })}
                >
                  <option value="off">Off (Keep natural detail)</option>
                  <option value="light">Light (hqdn3d · dark-room grain)</option>
                  <option value="medium">Medium (Noisy camera sensor)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-tstart`} className="field-label">
                  Trim Start
                  <span className="field-hint">Optional HH:MM:SS</span>
                </label>
                <input
                  id={`${baseId}-tstart`}
                  type="text"
                  className="input mono"
                  placeholder="00:00:00"
                  value={config.trimStart}
                  onChange={(e) => onChange({ trimStart: e.target.value })}
                />
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-tend`} className="field-label">
                  Trim End
                  <span className="field-hint">Optional HH:MM:SS</span>
                </label>
                <input
                  id={`${baseId}-tend`}
                  type="text"
                  className="input mono"
                  placeholder="01:00:00"
                  value={config.trimEnd}
                  onChange={(e) => onChange({ trimEnd: e.target.value })}
                />
              </div>
            </div>

            <label className="check-row">
              <input
                type="checkbox"
                disabled={isAudioOnly || isCopyVideo}
                checked={config.deinterlace}
                onChange={(e) => onChange({ deinterlace: e.target.checked })}
              />
              <span>
                Deinterlace (<code className="mono">bwdif</code>)
                <span className="check-sub">Only enable for older interlaced broadcast / camcorder footage</span>
              </span>
            </label>
          </div>
        </div>

        {/* AUDIO TAB */}
        <div
          ref={(el) => { panelRefs.current.audio = el; }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-audio`}
          className="enc-panel"
        >
          <div className="enc-panel-inner stack-md">
            <div className="form-grid-3">
              <div className="field">
                <label htmlFor={`${baseId}-acodec`} className="field-label">
                  Audio Codec
                  <span className="field-hint">Stereo/binaural preserved</span>
                </label>
                <select
                  id={`${baseId}-acodec`}
                  className="select"
                  value={config.audioCodec}
                  onChange={(e) => {
                    const ac = e.target.value as EncoderConfig['audioCodec'];
                    const patch: Partial<EncoderConfig> = { audioCodec: ac };
                    if (isAudioOnly) {
                      patch.container = ac === 'libopus' ? 'opus' : ac === 'flac' ? 'flac' : 'm4a';
                    }
                    onChange(patch);
                  }}
                >
                  <option value="copy">Copy original (default · lossless)</option>
                  <option value="aac">AAC Stereo (Re-encode)</option>
                  <option value="libopus">Opus Stereo (Re-encode)</option>
                  <option value="flac">FLAC Lossless (Auto-MKV/FLAC)</option>
                  <option value="none">Strip Audio (Mute)</option>
                </select>
                {config.audioCodec === 'copy' ? (
                  <span style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>
                    Bit-exact passthrough; incompatible codecs auto-convert at matching source bitrate.
                  </span>
                ) : null}
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-abr-a`} className="field-label">Audio Bitrate</label>
                <select
                  id={`${baseId}-abr-a`}
                  className="select"
                  disabled={['copy', 'flac', 'none'].includes(config.audioCodec)}
                  value={config.audioBitrateKbps}
                  onChange={(e) => onChange({ audioBitrateKbps: Number(e.target.value) })}
                >
                  <option value={96}>96 kbps</option>
                  <option value={128}>128 kbps</option>
                  <option value={160}>160 kbps (Great for Opus)</option>
                  <option value={192}>192 kbps (Recommended AAC)</option>
                  <option value={256}>256 kbps (Transparent AAC)</option>
                  <option value={320}>320 kbps (Max)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-sr`} className="field-label">Sample Rate</label>
                <select
                  id={`${baseId}-sr`}
                  className="select"
                  disabled={['copy', 'none'].includes(config.audioCodec)}
                  value={config.audioSampleRate}
                  onChange={(e) => onChange({ audioSampleRate: e.target.value as EncoderConfig['audioSampleRate'] })}
                >
                  <option value="source">Same as source (Recommended)</option>
                  <option value="48000">48 kHz</option>
                  <option value="44100">44.1 kHz</option>
                </select>
              </div>
            </div>

            <div className="row-wrap" style={{ gap: 20 }}>
              <label className="check-row">
                <input
                  type="checkbox"
                  disabled={['copy', 'none'].includes(config.audioCodec)}
                  checked={config.audioCopyIfSmaller}
                  onChange={(e) => onChange({ audioCopyIfSmaller: e.target.checked })}
                />
                <span>
                  Smart copy if source audio is already ≤ target bitrate
                  <span className="check-sub">Avoids double-encoding loss on existing AAC/Opus tracks</span>
                </span>
              </label>

              <label className="check-row">
                <input
                  type="checkbox"
                  disabled={['copy', 'none'].includes(config.audioCodec)}
                  checked={config.audioNormalize}
                  onChange={(e) => onChange({ audioNormalize: e.target.checked })}
                />
                <span>
                  Loudness normalize (<code className="mono">-16 LUFS</code>)
                  <span className="check-sub">Keep OFF to preserve original quiet-to-loud dynamic range</span>
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* SUBTITLES & METADATA TAB */}
        <div
          ref={(el) => { panelRefs.current.subtitles = el; }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-subtitles`}
          className="enc-panel"
        >
          <div className="enc-panel-inner form-grid-2">
            <label className="check-row">
              <input
                type="checkbox"
                checked={config.keepSubtitles}
                onChange={(e) => onChange({ keepSubtitles: e.target.checked })}
              />
              <span>
                Preserve embedded subtitles
                <span className="check-sub">Safely skips bitmap PGS subs in MP4 to avoid mux crashes</span>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={config.embedYtdlpSubs}
                onChange={(e) => onChange({ embedYtdlpSubs: e.target.checked })}
              />
              <span>
                Download &amp; embed yt-dlp subtitles
                <span className="check-sub">Fetches available captions on supported media pages</span>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={config.keepChapters}
                onChange={(e) => onChange({ keepChapters: e.target.checked })}
              />
              <span>
                Keep chapter markers
                <span className="check-sub">Preserves chapter timestamps in videos</span>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={config.keepMetadata}
                onChange={(e) => onChange({ keepMetadata: e.target.checked })}
              />
              <span>
                Preserve container metadata
                <span className="check-sub">Title, author, date, and track language tags</span>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={config.sponsorBlock}
                onChange={(e) => onChange({ sponsorBlock: e.target.checked })}
              />
              <span>
                Remove sponsors via SponsorBlock
                <span className="check-sub">yt-dlp sources only (sponsor &amp; self-promo segments)</span>
              </span>
            </label>
          </div>
        </div>

        {/* DELIVERY & AUTH TAB */}
        <div
          ref={(el) => { panelRefs.current.delivery = el; }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-delivery`}
          className="enc-panel"
        >
          <div className="enc-panel-inner stack-md">
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
              Applies independently of your encoding preset — changing these keeps your active preset selected, and switching presets preserves these choices.
            </div>
            <div className="form-grid-3">
              <div className="field">
                <label htmlFor={`${baseId}-over`} className="field-label">If Output &gt; 1,950 MB (Bunkr / TG Limit)</label>
                <select
                  id={`${baseId}-over`}
                  className="select"
                  value={config.overLimitPolicy}
                  onChange={(e) => onChange({ overLimitPolicy: e.target.value as EncoderConfig['overLimitPolicy'] })}
                >
                  <option value="reencode_1900">Auto 2-pass target ~1,880 MB (1 file)</option>
                  <option value="split_video">Lossless split into playable _part01.mp4</option>
                  <option value="split_zip">Stored split .zip archive (1,850 MB parts)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-delivery`} className="field-label">Default Destination (Ctrl↵ / Inbox)</label>
                <select
                  id={`${baseId}-delivery`}
                  className="select"
                  value={config.delivery || 'bunkr'}
                  onChange={(e) => onChange({ delivery: e.target.value as EncoderConfig['delivery'] })}
                >
                  <option value="bunkr">Bunkr only</option>
                  <option value="both">Bunkr + Telegram (asks recipients)</option>
                  <option value="telegram">Telegram only (asks recipients · ≤ 2 GB)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-srcovr`} className="field-label">Source Type Override</label>
                <select
                  id={`${baseId}-srcovr`}
                  className="select"
                  value={config.sourceOverride}
                  onChange={(e) => onChange({ sourceOverride: e.target.value as SourceType })}
                >
                  <option value="auto">Auto-detect (Recommended)</option>
                  <option value="direct">Force Direct HTTP (aria2c)</option>
                  <option value="ytdlp">Force yt-dlp extractor</option>
                  <option value="hls">Force HLS / DASH stream</option>
                  <option value="embed">Force Stream Mirror (MixDrop / VOE / Lulu)</option>
                  <option value="archive">Force Archive unpack</option>
                  <option value="torrent">Force .torrent</option>
                  <option value="magnet">Force Magnet URI</option>
                </select>
              </div>
            </div>

            <div className="form-grid-3">
              <div className="field">
                <label htmlFor={`${baseId}-ytq`} className="field-label">yt-dlp Source Quality</label>
                <select
                  id={`${baseId}-ytq`}
                  className="select"
                  value={config.ytdlpQuality}
                  onChange={(e) => onChange({ ytdlpQuality: e.target.value as EncoderConfig['ytdlpQuality'] })}
                >
                  <option value="best">Best available</option>
                  <option value="2160">Up to 4K (2160p)</option>
                  <option value="1080">Up to 1080p</option>
                  <option value="720">Up to 720p</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-nonvid`} className="field-label">Non-Video Files (Torrents / Zips)</label>
                <select
                  id={`${baseId}-nonvid`}
                  className="select"
                  value={config.nonVideoPolicy}
                  onChange={(e) => onChange({ nonVideoPolicy: e.target.value as EncoderConfig['nonVideoPolicy'] })}
                >
                  <option value="skip">Skip (compress videos only)</option>
                  <option value="upload_as_is">Also upload images/audio as-is</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-cname`} className="field-label">Custom Output Filename</label>
                <input
                  id={`${baseId}-cname`}
                  type="text"
                  className="input"
                  placeholder="Optional (leave blank for original)"
                  value={config.customName}
                  onChange={(e) => onChange({ customName: e.target.value })}
                />
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-pl`} className="field-label">Playlist Items (yt-dlp)</label>
                <input
                  id={`${baseId}-pl`}
                  type="text"
                  className="input mono"
                  placeholder="e.g. 1-5,8 (with playlist checked)"
                  value={config.playlistItems}
                  onChange={(e) => onChange({ playlistItems: e.target.value })}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.autoFitTimeout}
                  onChange={(e) => onChange({ autoFitTimeout: e.target.checked })}
                />
                <span>
                  Auto-fit 6-hour GitHub limit
                  <span className="check-sub">8s sample probe steps preset faster if predicted &gt; 5h</span>
                </span>
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.neverInflate}
                  onChange={(e) => onChange({ neverInflate: e.target.checked })}
                />
                <span>
                  Never-inflate guard
                  <span className="check-sub">Uploads untouched original if encode saves &lt; 4%</span>
                </span>
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.unpackArchives}
                  onChange={(e) => onChange({ unpackArchives: e.target.checked })}
                />
                <span>
                  Auto-unpack archives (.zip / .7z / .rar)
                  <span className="check-sub">Extracts, deletes archive immediately, compresses videos</span>
                </span>
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.fallbackToRelease}
                  onChange={(e) => onChange({ fallbackToRelease: e.target.checked })}
                />
                <span>
                  Fallback to private GitHub Release
                  <span className="check-sub">If Bunkr rejects upload, saves finished file safely</span>
                </span>
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={config.extractPlaylist}
                  onChange={(e) => onChange({ extractPlaylist: e.target.checked })}
                />
                <span>
                  Extract full playlist (yt-dlp)
                  <span className="check-sub">Downloads every video in a playlist link</span>
                </span>
              </label>
              <label className="check-row">
                <input
                  type="checkbox"
                  {...({ switch: '' } as Record<string, string>)}
                  checked={config.torrentWarp !== false}
                  onChange={(e) => onChange({ torrentWarp: e.target.checked })}
                />
                <span>
                  Cloudflare WARP tunnel (Torrents / Magnets)
                  <span className="check-sub">Isolated Free WARP WireGuard (TCP+UDP) inside runner</span>
                </span>
              </label>
            </div>

            <div className="divider" />

            <div className="form-grid-3">
              <div className="field">
                <label htmlFor={`${baseId}-ref`} className="field-label">Custom Referer Header</label>
                <input
                  id={`${baseId}-ref`}
                  type="url"
                  className="input mono"
                  placeholder="https://example.com/"
                  value={config.referer}
                  onChange={(e) => onChange({ referer: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-ua`} className="field-label">Custom User-Agent</label>
                <input
                  id={`${baseId}-ua`}
                  type="text"
                  className="input mono"
                  placeholder="Default Chrome UA"
                  value={config.userAgent}
                  onChange={(e) => onChange({ userAgent: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-arcpw`} className="field-label">
                  Archive Password
                  <span className="field-hint">One-time · never saved</span>
                </label>
                <input
                  id={`${baseId}-arcpw`}
                  type="password"
                  className="input mono"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="Optional"
                  value={archivePassword}
                  onChange={(e) => onArchivePasswordChange?.(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor={`${baseId}-cookies`} className="field-label">
                One-Time Cookies (Netscape cookies.txt or raw Cookie header)
                <span className="field-hint">AES-256-GCM encrypted · never saved in history or settings</span>
              </label>
              <textarea
                id={`${baseId}-cookies`}
                className="textarea mono"
                style={{ minHeight: 62, fontSize: 11.5 }}
                placeholder="Paste cookies for login-gated downloads (wiped automatically once the job finishes)..."
                value={cookies}
                onChange={(e) => onCookiesChange(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
