<script lang="ts">
  let { size = 64, outer = 0, inner = 0, outerColor = 'var(--yellow)', innerColor = 'var(--blue)', label = '', aria = '' }:
    { size?: number; outer?: number; inner?: number; outerColor?: string; innerColor?: string; label?: string; aria?: string } = $props();
  const r1 = $derived(size * 0.42);
  const r2 = $derived(size * 0.28);
  const w1 = $derived(size * 0.094);
  const w2 = $derived(size * 0.078);
  const c1 = $derived(2 * Math.PI * r1);
  const c2 = $derived(2 * Math.PI * r2);
  const clamp = (x: number) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
</script>

<svg width={size} height={size} viewBox="0 0 {size} {size}" role="img" aria-label={aria}>
  <g transform="rotate(-90 {size / 2} {size / 2})">
    <circle cx={size / 2} cy={size / 2} r={r1} fill="none" stroke="rgba(255,255,255,.1)" stroke-width={w1} />
    <circle cx={size / 2} cy={size / 2} r={r1} fill="none" stroke={outerColor} stroke-width={w1} stroke-linecap="round"
      stroke-dasharray="{c1 * clamp(outer)} {c1}" style="transition: stroke-dasharray .6s cubic-bezier(.2,.8,.2,1)" />
    <circle cx={size / 2} cy={size / 2} r={r2} fill="none" stroke="rgba(255,255,255,.1)" stroke-width={w2} />
    <circle cx={size / 2} cy={size / 2} r={r2} fill="none" stroke={innerColor} stroke-width={w2} stroke-linecap="round"
      stroke-dasharray="{c2 * clamp(inner)} {c2}" style="transition: stroke-dasharray .6s cubic-bezier(.2,.8,.2,1)" />
  </g>
  <text x={size / 2} y={size / 2 + size * 0.07} text-anchor="middle" fill="#fff"
    style="font: 700 {Math.round(size * 0.19)}px 'Inter Variable', sans-serif">{label}</text>
</svg>
