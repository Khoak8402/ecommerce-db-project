import type { ReactNode } from 'react'

/**
 * The database stores CDN keys (*_img_key) but the project has no image files, so keys are
 * drawn as illustrations. The artwork comes from demo/mock-ui.
 */
const ART: { match: RegExp; tint: string; art: ReactNode }[] = [
  {
    match: /nova|phone/i,
    tint: '#dbe4f5',
    art: (
      <>
        <rect x="112" y="28" width="76" height="144" rx="14" fill="#0f172a" />
        <rect x="119" y="42" width="62" height="114" rx="7" fill="#5b7fc7" />
        <rect x="137" y="33" width="26" height="5" rx="2.5" fill="#334155" />
        <circle cx="132" cy="56" r="5" fill="#0f172a" />
        <circle cx="132" cy="70" r="5" fill="#0f172a" />
        <rect x="128" y="96" width="44" height="8" rx="4" fill="#fff" opacity=".8" />
        <rect x="128" y="110" width="30" height="6" rx="3" fill="#fff" opacity=".5" />
      </>
    ),
  },
  {
    match: /aerobook|laptop/i,
    tint: '#d9ecec',
    art: (
      <>
        <rect x="64" y="40" width="172" height="106" rx="8" fill="#0f172a" />
        <rect x="74" y="50" width="152" height="86" rx="3" fill="#4f9c9c" />
        <path d="M44 150h212l-14 14H58l-14-14z" fill="#334155" />
        <rect x="126" y="150" width="48" height="4" rx="2" fill="#94a3b8" />
        <circle cx="150" cy="92" r="20" fill="#fff" opacity=".25" />
      </>
    ),
  },
  {
    match: /earbud|pulse|audio/i,
    tint: '#e6e0f4',
    art: (
      <>
        <rect x="92" y="64" width="116" height="90" rx="36" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="3" />
        <path d="M94 100h112" stroke="#cbd5e1" strokeWidth="3" />
        <circle cx="150" cy="118" r="4" fill="#22c55e" />
        <rect x="115" y="46" width="18" height="32" rx="9" fill="#fff" stroke="#94a3b8" strokeWidth="2" />
        <rect x="167" y="46" width="18" height="32" rx="9" fill="#fff" stroke="#94a3b8" strokeWidth="2" />
      </>
    ),
  },
  {
    match: /hood/i,
    tint: '#f3ddd6',
    art: (
      <>
        <path d="M108 52c8-18 76-18 84 0l36 28-20 34-16-10v68H108v-68l-16 10-20-34 36-28z" fill="#1e293b" />
        <path d="M126 50c12 18 36 18 48 0" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
        <rect x="128" y="114" width="44" height="24" rx="5" fill="#0f172a" opacity=".5" />
      </>
    ),
  },
  {
    match: /tee/i,
    tint: '#dfe8dc',
    art: (
      <>
        <path d="M110 46l20 12h40l20-12 36 26-18 32-18-10v72H110V94L92 104 74 72l36-26z" fill="#f8fafc" stroke="#94a3b8" strokeWidth="2.5" />
        <path d="M130 58c6 12 34 12 40 0" fill="none" stroke="#94a3b8" strokeWidth="2.5" />
      </>
    ),
  },
  {
    match: /sneaker|runner|shoe/i,
    tint: '#d8e8f3',
    art: (
      <>
        <path d="M56 124c18-4 42-22 60-44l24 18c18 10 44 10 68 8 24 0 38 12 38 28H56v-10z" fill="#fff" stroke="#334155" strokeWidth="3" />
        <rect x="54" y="134" width="194" height="16" rx="7" fill="#0f172a" />
        <path d="M112 106l42 18" stroke="#d73211" strokeWidth="6" strokeLinecap="round" />
      </>
    ),
  },
  {
    match: /kettle|ktl/i,
    tint: '#ece4d8',
    art: (
      <>
        <path d="M104 72h84l10 86H94l10-86z" fill="#1e293b" />
        <path d="M102 106c-28 0-36-28-46-32M188 86c22 0 26 42 4 46" fill="none" stroke="#1e293b" strokeWidth="9" strokeLinecap="round" />
        <ellipse cx="146" cy="70" rx="40" ry="8" fill="#334155" />
        <circle cx="146" cy="58" r="6" fill="#0f172a" />
      </>
    ),
  },
  {
    match: /cup/i,
    tint: '#f5ead3',
    art: (
      <>
        <rect x="78" y="88" width="56" height="58" rx="10" fill="#fef3c7" stroke="#b45309" strokeWidth="2.5" />
        <path d="M134 102c18 0 18 28 0 28" fill="none" stroke="#b45309" strokeWidth="5" />
        <rect x="160" y="76" width="56" height="70" rx="10" fill="#ffedd5" stroke="#c2410c" strokeWidth="2.5" />
        <path d="M216 94c18 0 18 28 0 28" fill="none" stroke="#c2410c" strokeWidth="5" />
      </>
    ),
  },
]

const PARCEL = {
  tint: '#e2e8f0',
  art: (
    <>
      <path d="M150 48l62 28v54l-62 30-62-30V76l62-28z" fill="#cbd5e1" />
      <path d="M150 104l62-28v54l-62 30v-56z" fill="#94a3b8" />
      <path d="M150 104L88 76l62-28 62 28-62 28z" fill="#e8edf3" />
      <path d="M118 62l62 28v18" fill="none" stroke="#64748b" strokeWidth="4" />
    </>
  ),
}

export function ProductArt({ imgKey, title, className = '' }: { imgKey: string | null; title: string; className?: string }) {
  const { tint, art } = ART.find((a) => a.match.test(imgKey ?? '')) ?? PARCEL
  return (
    <svg viewBox="0 0 300 200" role="img" aria-label={title} className={className} style={{ backgroundColor: tint }}>
      {art}
    </svg>
  )
}
