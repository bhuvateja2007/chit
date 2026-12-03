import React, {useEffect, useRef, useState} from 'react';

export function createFixedStepper(stepMs = 1000 / 60, maxSubSteps = 4) {
  let lastTime = 0;
  let accumulator = 0;
  const dtSec = stepMs / 1000;

  return (timestampMs: number, stepFn: (dt: number) => void) => {
    if (lastTime === 0) {
      lastTime = timestampMs;
      stepFn(dtSec);
      return;
    }
    const rawDelta = Math.min(250, Math.max(0, timestampMs - lastTime));
    lastTime = timestampMs;
    accumulator += rawDelta;

    let steps = 0;
    while (accumulator >= stepMs && steps < maxSubSteps) {
      stepFn(dtSec);
      accumulator -= stepMs;
      steps++;
    }
    if (steps === maxSubSteps) {
      accumulator = 0;
    }
  };
}

export function prepareCanvas(
  ctx: CanvasRenderingContext2D,
  logicalWidth: number,
  logicalHeight: number,
) {
  const canvas = ctx.canvas;
  if (canvas.width !== logicalWidth) {
    canvas.width = logicalWidth;
  }
  if (canvas.height !== logicalHeight) {
    canvas.height = logicalHeight;
  }
}

export function drawAsset(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined | null,
  x: number,
  y: number,
  w: number,
  h: number,
  fallback?: (ctx: CanvasRenderingContext2D) => void,
) {
  if (image && image.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, x, y, w, h);
  } else if (fallback) {
    fallback(ctx);
  }
}

export function useAssets(manifest: Record<string, string>) {
  const [assets, setAssets] = useState<Record<string, HTMLImageElement>>({});
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const entries = Object.entries(manifest);
    if (entries.length === 0) {
      setIsReady(true);
      return;
    }

    const loadedMap: Record<string, HTMLImageElement> = {};
    let settledCount = 0;

    const checkDone = () => {
      settledCount++;
      if (!cancelled && settledCount >= entries.length) {
        setAssets({...loadedMap});
        setIsReady(true);
      }
    };

    entries.forEach(([key, url]) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        loadedMap[key] = img;
        checkDone();
      };
      img.onerror = () => {
        checkDone();
      };
      img.src = url;
    });

    const safetyTimer = window.setTimeout(() => {
      if (!cancelled) {
        setAssets({...loadedMap});
        setIsReady(true);
      }
    }, 1500);

    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
    };
  }, [manifest]);

  return {assets, isReady};
}

export function useModalDialog(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof dialog.showModal === 'function' && !dialog.open) {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute('open', 'true');
      }
    } else {
      dialog.setAttribute('open', 'true');
    }
    return () => {
      if (dialog && dialog.open && typeof dialog.close === 'function') {
        try {
          dialog.close();
        } catch {
          dialog.removeAttribute('open');
        }
      }
    };
  }, [dialogRef]);
}

export function useOverlayFocusNavigation(
  containerRef: React.RefObject<HTMLElement | null>,
  active: boolean,
) {
  useEffect(() => {
    if (!active || !containerRef.current) return;
    const container = containerRef.current;
    const firstBtn = container.querySelector<HTMLElement>(
      'button:not([disabled]), input:not([disabled])',
    );
    firstBtn?.focus?.();
  }, [containerRef, active]);
}

class ProceduralGameAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 0.45;

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext})
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    gainScale = 0.25,
    endFreq?: number,
  ) {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(20, endFreq),
          now + durationSec,
        );
      }
      const peak = Math.max(0.001, this.volume * gainScale);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Ignore audio autoplay blocks
    }
  }

  playHoverMicroTone() {
    this.playTone(540, 0.045, 'sine', 0.08, 620);
  }

  playCrispClick() {
    this.playTone(720, 0.065, 'triangle', 0.18, 420);
  }

  playFootstepWood() {
    // Paper rustle / tactile wood tap
    this.playTone(210, 0.09, 'triangle', 0.22, 130);
  }

  playConfirmSelect() {
    this.playTone(523.25, 0.1, 'sine', 0.2, 659.25);
  }

  playLevelUpStinger() {
    this.playTone(440, 0.14, 'triangle', 0.22, 587.33);
    window.setTimeout(() => {
      this.playTone(587.33, 0.22, 'triangle', 0.25, 880);
    }, 110);
  }

  playCoinPickup() {
    this.playTone(987.77, 0.09, 'sine', 0.22, 1318.51);
  }

  playVictoryFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      window.setTimeout(() => {
        this.playTone(n, 0.2, 'triangle', 0.24);
      }, idx * 90);
    });
  }

  playDefeatMotif() {
    const notes = [392.0, 349.23, 311.13, 261.63];
    notes.forEach((n, idx) => {
      window.setTimeout(() => {
        this.playTone(n, 0.22, 'sawtooth', 0.15);
      }, idx * 105);
    });
  }

  playErrorBuzz() {
    this.playTone(155, 0.16, 'sawtooth', 0.18, 115);
  }
}

export const gameAudio = new ProceduralGameAudio();
