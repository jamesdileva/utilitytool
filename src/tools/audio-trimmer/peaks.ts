export interface PeakColumn {
  min: number;
  max: number;
}

/** Per-column min/max envelope across all channels (union) for waveform drawing. */
export function computePeaks(buffer: AudioBuffer, width: number): PeakColumn[] {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    channels.push(buffer.getChannelData(ch));
  }
  const total = buffer.length;
  const peaks: PeakColumn[] = [];
  for (let col = 0; col < width; col += 1) {
    const from = Math.floor((col / width) * total);
    const to = Math.max(from + 1, Math.floor(((col + 1) / width) * total));
    let min = 1;
    let max = -1;
    for (const data of channels) {
      const end = Math.min(to, data.length);
      for (let i = from; i < end; i += 1) {
        const v = data[i];
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (max < min) {
      min = 0;
      max = 0;
    }
    peaks.push({ min, max });
  }
  return peaks;
}
