export interface PerformanceMetrics {
  fps: number;
  lowFps: number;
  jitter: number;
  rtt: number;
  packetLoss: number;
  heapUsed: number;
}

export class PerformanceMonitor {
  private frameTimes: number[] = [];
  private lastFrameTimestamp = 0;
  private rttMs = 12;
  private packetLossPct = 0;

  recordFrame(timestampMs: number): void {
    if (this.lastFrameTimestamp > 0) {
      const dt = timestampMs - this.lastFrameTimestamp;
      if (dt > 0 && dt < 500) {
        this.frameTimes.push(dt);
        if (this.frameTimes.length > 120) {
          this.frameTimes.shift();
        }
      }
    }
    this.lastFrameTimestamp = timestampMs;
  }

  setNetworkStats(rttMs: number, packetLossPct = 0): void {
    this.rttMs = Math.max(0, Math.round(rttMs));
    this.packetLossPct = Math.max(0, Math.min(100, Math.round(packetLossPct)));
  }

  getMetrics(): PerformanceMetrics {
    if (this.frameTimes.length === 0) {
      return {
        fps: 60,
        lowFps: 58,
        jitter: 1,
        rtt: this.rttMs,
        packetLoss: this.packetLossPct,
        heapUsed: 24,
      };
    }
    const avgDt =
      this.frameTimes.reduce((acc, v) => acc + v, 0) / this.frameTimes.length;
    const sorted = [...this.frameTimes].sort((a, b) => b - a);
    const worstDt = sorted[0] || avgDt;
    const fps = Math.min(120, Math.round(1000 / Math.max(1, avgDt)));
    const lowFps = Math.min(fps, Math.round(1000 / Math.max(1, worstDt)));
    const jitter = Math.round(
      Math.abs(worstDt - avgDt) * 10,
    ) / 10;

    const perfAny = performance as unknown as {
      memory?: {usedJSHeapSize: number};
    };
    const heapUsed = perfAny.memory
      ? Math.round(perfAny.memory.usedJSHeapSize / (1024 * 1024))
      : 28;

    return {
      fps,
      lowFps,
      jitter,
      rtt: this.rttMs,
      packetLoss: this.packetLossPct,
      heapUsed,
    };
  }
}
