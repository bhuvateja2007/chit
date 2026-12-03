import React, {useEffect, useRef} from 'react';

export interface BackgroundMusicProps {
  url?: string;
  isPlaying: boolean;
  isMuted: boolean;
  volume?: number;
}

export default function BackgroundMusic({
  isPlaying,
  isMuted,
  volume = 0.2,
}: BackgroundMusicProps) {
  const timerRef = useRef<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!isPlaying || isMuted || volume <= 0) {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    // Gentle procedural tanpura/parlor lounge harmonic drone when user interacts
    const chords = [196.0, 246.94, 293.66, 392.0];
    let step = 0;

    const playAmbientNote = () => {
      if (typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext})
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!ctxRef.current) {
        try {
          ctxRef.current = new AudioCtx();
        } catch {
          return;
        }
      }
      const ctx = ctxRef.current;
      if (ctx.state !== 'running') return;

      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const freq = chords[step % chords.length];
        step++;
        osc.frequency.setValueAtTime(freq, now);
        const peak = Math.max(0.001, Math.min(0.05, volume * 0.08));
        gain.gain.setValueAtTime(0.0005, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.8);
        gain.gain.exponentialRampToValueAtTime(0.0005, now + 2.6);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 2.7);
      } catch {
        // Ignore audio context blocks
      }
    };

    timerRef.current = window.setInterval(playAmbientNote, 2800);
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isPlaying, isMuted, volume]);

  return null;
}
