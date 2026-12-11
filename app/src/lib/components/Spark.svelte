<script lang="ts">
  // Lightweight sparkline: one SVG path, auto-scaled, gaps where data is missing.
  let { data, color = 'var(--cyan)', height = 32, min, max, fill = false, label = '' }:
    { data: number[]; color?: string; height?: number; min?: number; max?: number; fill?: boolean; label?: string } = $props();

  const path = $derived.by(() => {
    const xs = data;
    const ok = xs.filter((x) => Number.isFinite(x));
    if (ok.length < 2) return { line: '', area: '' };
    let lo = min ?? Math.min(...ok), hi = max ?? Math.max(...ok);
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.08;
    lo -= pad; hi += pad;
    const n = xs.length;
    let line = '', pen = false, first = -1, last = -1;
    xs.forEach((x, i) => {
      if (!Number.isFinite(x)) { pen = false; return; }
      const px = (i / (n - 1)) * 100, py = 100 - ((x - lo) / (hi - lo)) * 100;
      line += `${pen ? 'L' : 'M'}${px.toFixed(2)},${py.toFixed(2)}`;
      pen = true;
      if (first < 0) first = px;
      last = px;
    });
    const area = fill && line ? `${line}L${last},100L${first},100Z` : '';
    return { line, area };
  });
</script>

<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width:100%;height:{height}px;display:block" role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : 'true'}>
  {#if path.area}<path d={path.area} fill={color} opacity="0.12" />{/if}
  <path d={path.line} fill="none" stroke={color} stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
</svg>
