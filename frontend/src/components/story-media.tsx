'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { type StoryMedia } from '@/lib/blocks';
import { useAuthenticatedMedia } from '@/lib/use-authenticated-media';

function Unavailable({ retry }: { retry: () => void }) {
  return <div className="story-media-state"><p role="alert">Media could not be loaded.</p>
    <button className="outline" type="button" onClick={retry}>Try again</button></div>;
}

export function StoryImage({ asset, caption }: { asset: StoryMedia; caption: string | null }) {
  const frame = useRef<HTMLDivElement>(null);
  const [requested, setRequested] = useState(false);
  const [decodeFailed, setDecodeFailed] = useState(false);
  const media = useAuthenticatedMedia(requested ? asset.url : null);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setRequested(true);
        observer.disconnect();
      }
    }, { rootMargin: '240px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="story-image" ref={frame}>
      {media.failed || decodeFailed ? <Unavailable retry={() => { setDecodeFailed(false); media.retry(); }} />
        : media.src ? <Image unoptimized src={media.src} alt={caption || 'Story photograph'} width={320} height={186}
          onError={() => setDecodeFailed(true)} />
        : <p className="story-media-state" role="status">Loading image…</p>}
    </div>
  );
}

function clockTime(seconds: number) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return Math.floor(safe / 60) + ':' + String(safe % 60).padStart(2, '0');
}

export function StoryAudio({ asset, children, readOnly }: { asset: StoryMedia; children: React.ReactNode; readOnly: boolean }) {
  const [requested, setRequested] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackError, setPlaybackError] = useState('');
  const player = useRef<HTMLAudioElement>(null);
  const media = useAuthenticatedMedia(requested ? asset.url : null);

  async function toggle() {
    if (!requested) { setRequested(true); return; }
    if (!player.current) return;
    if (!player.current.paused) { player.current.pause(); return; }
    setPlaybackError('');
    try { await player.current.play(); }
    catch { setPlaybackError('This audio could not be played.'); }
  }

  return (
    <div className="story-audio-row">
      {(!readOnly || !media.src) && <button type="button" className="outline" onClick={toggle} disabled={requested && !media.src}>
        {playing ? 'Pause' : requested && !media.src && !media.failed ? 'Loading…' : 'Play'}
      </button>}
      <div className="story-audio-main">
        <div className="story-waveforms" aria-hidden="true">
          {[0, 1, 2].map(segment => <Image key={segment} src="/icons/story-waveform.svg" alt=""
            width={90} height={24} unoptimized className="story-waveform" />)}
        </div>
        {children}
      </div>
      {(!readOnly || !media.src) && <span className="story-time">{clockTime(position)} / {clockTime(duration)}</span>}
      {media.failed && <Unavailable retry={media.retry} />}
      {playbackError && <p role="alert" className="error">{playbackError}</p>}
      {media.src && <audio ref={player} src={media.src} controls={readOnly} autoPlay preload="metadata" aria-label="Story audio"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onTimeUpdate={event => setPosition(event.currentTarget.currentTime)}
        onDurationChange={event => setDuration(event.currentTarget.duration)}
        onError={() => setPlaybackError('This audio could not be played.')} />}
    </div>
  );
}

export function StoryVideo({ asset, children }: { asset: StoryMedia; children: React.ReactNode }) {
  const [requested, setRequested] = useState(false);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const media = useAuthenticatedMedia(requested ? asset.url : null);

  return (
    <div className={requested ? 'story-media-row' : 'story-video-start'}>
      {requested ? <div className="story-video">
        {media.failed || playbackFailed ? <Unavailable retry={() => { setPlaybackFailed(false); media.retry(); }} />
          : media.src ? <video controls autoPlay playsInline preload="metadata" aria-label="Story video" src={media.src}
            onError={() => setPlaybackFailed(true)} />
          : <p className="story-media-state" role="status">Loading video…</p>}
      </div> : <button type="button" className="button" onClick={() => setRequested(true)}>Play video</button>}
      {children}
    </div>
  );
}
